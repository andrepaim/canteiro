import { expect, it } from "vitest";
import { blankRules, initial } from "../../src/automation/model.ts";
import { portal } from "../../src/domain/portal.ts";
import { applyOwner } from "../../src/domain/workspace.ts";
import { scope } from "../../src/finance/contracts.ts";
import { executeBatch } from "../../src/operator/execute.ts";
import { operatorStore } from "../../src/operator/store.ts";
import { buildApp } from "../../src/server/app.ts";
import { archive } from "../../src/server/storage.ts";
import { fixture } from "../fixture.ts";

it("requires proof on owner decisions and preserves agreed terms through a refused change", () => {
  const ctx = fixture();
  const { workspace, project: p } = ctx;
  const save = (command: string, data: object) => applyOwner(workspace, p.id, "finance." + command, data, ctx);
  save("line.add", { name: "Pintura", mode: "fixed", quantity: 1, unit: "serviço", unitCost: 8300, unitPrice: 10000 });
  p.draftProposal = { terms: "Inspeção", due: p.end };
  save("propose", p.draftProposal);
  expect(p.draftProposal).toBeUndefined();
  expect(() => save("approve", { version: 1, evidence: "  " })).toThrow();
  expect(p.finance.proposals[0].status).toBe("Aguardando");
  save("reject", { version: 1, evidence: "Falta novo prazo" });
  save("propose", { terms: "Pagamento único", due: p.end });
  expect(() => save("approve", { version: 1, evidence: "Versão antiga" })).toThrow();
  save("approve", { version: 2, evidence: "Autorizado" });
  expect(p.finance.proposals).toMatchObject([
    { version: 1, status: "Recusada", decision: { who: "owner", proof: "Falta novo prazo" } },
    { version: 2, status: "Aprovada", decision: { who: "owner", proof: "Autorizado" } },
  ]);
  const originalEnd = p.end;
  save("change.add", { title: "Espelho", price: 5000, cost: 2000, days: 2 });
  const change = p.finance.changes[0];
  save("change.publish", change);
  expect(() => save("change.decide", { ...change, approved: false, evidence: "" })).toThrow();
  expect(change.status).toBe("Aguardando");
  save("change.decide", { ...change, approved: false, evidence: "Dispensado" });
  expect(() => save("change.decide", { ...change, approved: true, evidence: "Muito tarde" })).toThrow();
  expect(scope(p)).toMatchObject({ price: 10000, cost: 8300, days: 0 });
  expect(p.end).toBe(originalEnd);
  expect(p.finance.payments).toEqual([]);
});

it("keeps installation defaults separate from linked project rules and resets only collection progress", () => {
  const ctx = fixture();
  const { workspace, project: p } = ctx;
  const save = (type: string, data: unknown) => applyOwner(workspace, p.id, type, data, ctx);
  const defaults = { ...initial, retention: 30, interval: 60, paused: true };
  save("automation.defaults", defaults);
  expect(() => save("automation.defaults", { ...defaults, retention: 91 })).toThrow();
  expect(workspace.defaults).toEqual(defaults);
  save("connection.bind", { id: "team@g.us", kind: "group", name: "Equipe", person: "project" });
  save("connection.account", { id: "saldo-one", name: "Empresa" });
  const rules = { ...blankRules(workspace), account: "saldo-one", chats: ["team@g.us"] };
  save("automation.rules", rules);
  save("automation.defaults", initial);
  expect(p.automation?.rules).toEqual({ ...rules, interval: 60 });
  p.automation = {
    ...p.automation,
    through: ctx.now,
    lastRead: ctx.now,
    attempted: ctx.now,
    lastError: "Atraso",
    queue: [],
  };
  save("automation.reset", {});
  expect(p.automation).toEqual({ rules, lastRead: ctx.now, queue: [] });
  save("connection.remove", { id: "team@g.us" });
  expect(() => save("automation.rules", rules)).toThrow();
  save("connection.account", null);
  expect(() => save("automation.rules", { ...rules, chats: [] })).toThrow();
  expect(p.connections).toEqual({ chats: [] });
  expect(p.finance.payments).toHaveLength(0);
});

it("denies link-only access to every owner endpoint and expires link and session independently", async () => {
  const routes: { method: string; url: string }[] = [];
  let time = Date.parse("2026-04-21T12:00:00Z");
  const app = await buildApp({
    file: ":memory:",
    password: "fixture-only",
    demo: true,
    clock: () => time,
    onRoute(method, url) {
      routes.push({ method, url });
    },
  });
  try {
    const headers = { host: "localhost", origin: "http://localhost" };
    const login = await app.inject({
      method: "POST",
      url: "/api/login",
      headers,
      payload: { password: "fixture-only" },
    });
    const owner = { ...headers, cookie: String(login.headers["set-cookie"]).split(";")[0] };
    const session = async () => (await app.inject({ url: "/api/session", headers: owner })).json().logged;
    expect(await session()).toBe(true);
    const workspace = (await app.inject({ url: "/api/workspace", headers: owner })).json().workspace;
    const share = await app.inject({
      method: "POST",
      url: "/api/share",
      headers: owner,
      payload: { id: workspace.projects[0].id, days: 1, revision: workspace.revision },
    });
    const guest = { ...headers, "x-canteiro-access": share.json().token };
    const report = () => app.inject({ url: "/api/client/report", headers: guest });
    expect((await report()).statusCode).toBe(200);
    const allowed = new Set([
      "GET /api/session",
      "POST /api/login",
      "GET /api/client/report",
      "GET /api/client/files/:id",
      "POST /api/client/decision",
      "GET /auth/callback",
      "GET /auth/finished",
    ]);
    const privateRoutes = routes.filter((r) => !allowed.has(r.method + " " + r.url));
    expect(privateRoutes).toContainEqual({ method: "POST", url: "/api/share" });
    for (const { method, url } of privateRoutes) {
      const response = await app.inject({
        method: method as "GET" | "POST" | "PUT" | "PATCH",
        url: url.replace(/:\w+/g, "fixture"),
        headers: guest,
      });
      expect(response.statusCode, method + " " + url).toBe(401);
    }
    time += 12 * 3600000;
    expect(await session()).toBe(false);
    expect((await report()).statusCode).toBe(200);
    time += 12 * 3600000;
    expect((await report()).statusCode).toBe(403);
  } finally {
    await app.close();
  }
});

it("operator proposal terms stay private and require a reviewed grant", () => {
  const ctx = fixture();
  const db = archive(":memory:", () => ctx.workspace);
  try {
    const store = operatorStore(db.sql);
    const w = db.read();
    const p = w.projects[0];
    const deps = {
      db,
      time: () => Date.parse(ctx.now),
      today: () => ctx.today,
      demo: false,
      ai: () => {
        throw Error("No provider expected");
      },
      providerLabel: () => "",
      options: () => ({ WhatsApp: false, Saldo: false, model: false }),
    };
    const key = "proposal.draft";
    const data = { terms: "private terms", due: p.end };
    const batch = {
      projectId: p.id,
      id: "fixture",
      version: 1,
      revision: w.revision,
      scheduled: false,
      refs: [],
      operations: [{ key, data, evidence: [] }],
    };
    const before = portal(p, w.business);
    expect(() => executeBatch(deps, store, {}, w, batch, [{}], false)).toThrow();
    expect(p.draftProposal).toBeUndefined();
    const preview = executeBatch(deps, store, { [key]: { mode: "review" } }, w, batch, [{}], false);
    expect(preview.decisions).toMatchObject([{ decision: "review" }]);
    expect(p.draftProposal).toEqual(data);
    expect(p.finance.proposals).toEqual([]);
    expect(portal(p, w.business)).toEqual(before);
    expect(db.read()).toEqual(ctx.workspace);
  } finally {
    db.close();
  }
});
