import { createHash, randomUUID } from "node:crypto";
import Fastify from "fastify";
import { afterEach, expect, it, vi } from "vitest";
import type { AgentView, Run } from "../src/agent/contracts.ts";
import { selections, snapshot } from "../src/agent/policy.ts";
import { registerAgent } from "../src/agent/routes.ts";
import { scheduledAllowed } from "../src/agent/schedule.ts";
import { initial } from "../src/automation/model.ts";
import type { Workspace } from "../src/domain/types.ts";
import { fromMessage, fromMovement } from "../src/inbox/intake.ts";
import { archive, Refusal } from "../src/server/storage.ts";
import { fixture } from "./fixture.ts";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of cleanups.splice(0)) await close();
  vi.unstubAllEnvs();
});
async function server() {
  vi.stubEnv("CANTEIRO_AGENT", "1");
  vi.stubEnv("CANTEIRO_AGENT_SCHEDULED", "1");
  const { workspace, project: p, now, today } = fixture();
  let time = Date.parse(now);
  const projectId = p.id;
  const chat = "supplier@g.us";
  const thread = createHash("sha256").update(chat).digest("hex");
  p.connections = {
    account: { id: "co", name: "Conta" },
    chats: [{ id: chat, person: "project", name: "Grupo", kind: "group" }],
  };
  p.finance.milestones.push({ id: "owed", name: "Sinal", amount: 260000, due: today });
  const m = fromMessage(p, {
    origin: "WhatsApp",
    ref: "wa:1",
    text: "Paguei o sinal",
    author: p.client,
    context: "Grupo",
    day: today,
    source: { thread, at: now, owner: false },
  });
  const tx = fromMovement(p, "tx", { day: today, amount: 260000, direction: "in", party: p.client, memo: "PIX" });
  p.automation = {
    rules: {
      interval: 60,
      chats: [chat],
      account: "co",
      sync: false,
      voice: false,
      ai: true,
      autoSupplier: "",
      kinds: [],
    },
    queue: [tx, m],
    sources: ["Grupo", "Conta"].map((name) => ({ name, syncedAt: now, rows: 1 })),
    lastRead: now,
    attempted: now,
  };
  const db = archive(":memory:", () => workspace);
  const app = Fastify();
  app.setErrorHandler((e, _, reply) =>
    reply.status(e instanceof Refusal ? e.statusCode : 400).send({ error: String(e) }),
  );
  const session = db.session(time + 900000);
  const calls: string[] = [];
  let model = "fixture";
  const fetcher: typeof fetch = async (_, options) => {
    const input = JSON.parse(String(options?.body));
    const name = input.tools[0].name;
    const result = input.input.find((r: { type: string }) => r.type === "function_call_output");
    const call = (name: string, args: object = {}) => {
      calls.push(name);
      return { type: "function_call", name, call_id: randomUUID(), arguments: JSON.stringify(args) };
    };
    const output =
      name === "checkCapability"
        ? [call(name)]
        : name === "confirmCapability"
          ? [call(name, { token: result.output })]
          : result
            ? [
                call("submitFinding", {
                  finding: { kind: "link", movement: "T1", bill: "B1", reason: "Sinal", evidence: ["T1", "M1"] },
                }),
              ]
            : ["readMovement", "listEligibleBills", "checkExistingPayment", "readMessages"].map((n) => call(n));
    return new Response(
      `data: ${JSON.stringify({ type: "response.completed", response: { status: "completed", output } })}\n\n`,
      { headers: { "content-type": "text/event-stream" } },
    );
  };
  const hooks = registerAgent(app, {
    db,
    demo: false,
    time: () => time,
    today: () => today,
    owner: () => session,
    ai: () => ({ key: "TEST", model, fetcher }),
    providerLabel: () => model,
    options: () => ({ WhatsApp: true, Saldo: true, model: true }),
  });
  cleanups.push(async () => {
    await app.close();
    db.close();
  });
  const view = async () =>
    (await app.inject({ method: "GET", url: `/api/agent?projectId=${projectId}` })).json<AgentView>();
  const post = (url: string, payload: object) =>
    app.inject({ method: "POST", url: `/api/agent/${url}`, payload: { projectId, ...payload } });
  const binding = (await view()).binding;
  const prefs = { enabled: true, tasks: ["payment"], dailyLimit: 2, scheduled: true, consent: true, binding };
  const req = { revision: 0, task: "payment", refs: [tx.ref, m.ref], key: randomUUID(), consent: true, binding };
  function change(fn: (w: Workspace) => void) {
    db.change(
      { actor: "owner", type: "test", now, id: projectId, key: randomUUID(), revision: db.read().revision },
      (w) => {
        fn(w);
        return projectId;
      },
    );
  }
  async function ready() {
    await vi.waitFor(() => expect(db.agent.history(projectId)[0]?.status).toBe("ready"), { timeout: 8000 });
    return (await view()).runs[0];
  }
  return {
    hooks,
    calls,
    db,
    p,
    workspace,
    projectId,
    prefs,
    req,
    post,
    view,
    ready,
    change,
    m,
    tx,
    changeModel: () => {
      model = "other";
    },
    expire: () => {
      time += 86400000 * 15;
    },
  };
}

it("exige consentimento separado, escopo e fontes válidas, e congela a identidade do modelo", async () => {
  const t = await server();
  t.hooks.afterTick();
  expect((await t.post("runs", t.req)).statusCode).toBe(403);
  expect((await t.post("settings", { ...t.prefs, consent: false })).statusCode).toBe(403);
  vi.stubEnv("CANTEIRO_AGENT_SCHEDULED", "0");
  expect((await t.post("settings", t.prefs)).statusCode).toBe(403);
  expect(t.calls).toEqual([]);
  expect((await t.post("settings", { ...t.prefs, scheduled: false })).statusCode).toBe(200);
  expect(t.calls).toEqual(["checkCapability", "confirmCapability"]);
  expect((await t.post("runs", { ...t.req, refs: [t.tx.ref, "wa:private"] })).statusCode).toBe(409);
  expect((await t.post("runs", { ...t.req, task: "delivery" })).statusCode).toBe(403);
  t.changeModel();
  expect((await t.post("runs", t.req)).statusCode).toBe(403);
  expect((await t.view()).settings.enabled).toBe(false);
  expect(t.calls).toHaveLength(2);
});
it("despacha uma vez, conserva a revisão e só importa após a decisão do responsável", async () => {
  const t = await server();
  await t.post("settings", t.prefs);
  expect([...t.hooks.agentExclusions(t.workspace, t.p)]).toEqual(t.req.refs);
  t.hooks.afterTick();
  t.hooks.afterCollect(t.projectId);
  const run = await t.ready();
  expect(run.trigger).toBe("scheduled");
  expect(t.db.read()).toEqual(t.workspace);
  expect(run.finding?.evidence).toEqual(t.req.refs);
  expect(run.usage).toMatchObject({ calls: 2, tools: 5 });
  expect(run.fingerprint).toBe("");
  t.hooks.afterTick();
  expect(t.calls).toHaveLength(7);
  t.change((w) => {
    w.business = "Outra razão social";
  });
  expect((await t.view()).runs[0].revision).toBe(1);
  const route = `runs/${run.id}/import`;
  expect((await t.post(route, { revision: 0 })).statusCode).toBe(409);
  const response = await t.post(route, { revision: 1 });
  expect(response.statusCode).toBe(200);
  expect((await t.post(route, { revision: 1 })).json()).toEqual(response.json());
  const saved = t.db.read();
  expect(saved.revision).toBe(2);
  expect(saved.projects[0].inbox.entries).toMatchObject([
    { preparedBy: "agent", status: "Pendente", id: response.json().entryId },
  ]);
  expect(saved.projects[0].finance.payments).toEqual([]);
  expect((await t.view()).runs[0].status).toBe("imported");
});
it("desativa agendamento para dados antigos, compartilhados, pausados ou integrados sem autorização", async () => {
  const t = await server();
  await t.post("settings", t.prefs);
  const now = Date.parse(t.p.automation?.lastRead ?? "");
  expect(scheduledAllowed(t.workspace, t.p, now)).toBe(true);
  expect(scheduledAllowed(t.workspace, t.p, now + 49 * 3600000)).toBe(false);
  const shared = { ...t.workspace, projects: [t.p, { ...t.p, id: "shared" }] };
  expect(scheduledAllowed(shared, t.p, now)).toBe(false);
  t.change((w) => {
    w.defaults = { ...initial, paused: true };
  });
  t.hooks.afterTick();
  expect(t.db.agent.history(t.projectId)).toHaveLength(0);
  t.change((w) => {
    w.projects[0].connections = undefined;
  });
  t.hooks.afterTick();
  expect((await t.view()).settings.enabled).toBe(false);
  expect(t.calls).toHaveLength(2);
});
it("edita a evidência, corrige a conversa ou expira o registro sem aplicar a sugestão", async () => {
  const t = await server();
  await t.post("settings", { ...t.prefs, scheduled: false });
  const request = (await t.post("runs", t.req)).json<Run>();
  expect((await t.post("runs", t.req)).json().id).toBe(request.id);
  const run = await t.ready();
  if (!t.m.source) throw Error();
  const correction = { ...t.m, ref: "wa:correction", text: "Foi engano", source: { ...t.m.source, reply: t.m.ref } };
  t.change((w) => w.projects[0].automation?.queue?.push(correction));
  expect((await t.post(`runs/${run.id}/import`, { revision: 1 })).statusCode).toBe(409);
  expect((await t.view()).runs[0]).toMatchObject({ status: "stale", refs: [] });
  expect(t.db.read().projects[0].inbox.entries).toEqual([]);
  t.expire();
  t.hooks.afterTick();
  expect(t.db.read().projects[0].finance.payments).toEqual([]);
});
it("só considera as fontes configuradas e os tipos de trabalho permitidos", async () => {
  const t = await server();
  await t.post("settings", { ...t.prefs, tasks: ["progress", "delivery", "followup"] });
  const settings = t.db.agent.settings(t.projectId);
  if (!settings) throw Error();
  const p = structuredClone(t.p);
  if (!p.automation || !p.connections) throw Error();
  const supplier = p.connections.chats[0];
  supplier.kind = "dm";
  supplier.person = "supplier:loja";
  p.automation.queue = [
    { ...t.m, ref: "1", suggestion: { kind: "progress", taskId: "task", progress: 50 } },
    { ...t.m, ref: "2", text: "Entreguei 20 dos 40 sacos. O restante chega sexta." },
    {
      ...t.m,
      ref: "3",
      suggestion: {
        kind: "followup",
        owner: "",
        category: "Providência",
        title: "Consultar",
        detail: "Consultar a previsão",
        due: "",
      },
    },
  ];
  expect(selections(p, settings).map((a) => a.task)).toEqual(settings.tasks);
  supplier.kind = "group";
  expect(selections(p, settings).map((a) => a.task)).toEqual(["progress", "followup"]);
  expect(() => snapshot(t.workspace, t.p, settings, "progress", [t.tx.ref], "2026-04-21")).toThrow();
  expect(() => snapshot(t.workspace, t.p, settings, "progress", [t.m.ref], "2026-06-01")).toThrow();
  expect(() => snapshot(t.workspace, t.p, settings, "progress", [t.m.ref, t.m.ref], "2026-04-21")).toThrow();
});

it("não volta a cobrar uma sugestão ignorada após alterações e não reserva itens que excedem a cota", async () => {
  const t = await server();
  await t.post("settings", t.prefs);
  t.hooks.afterTick();
  const run = await t.ready();
  expect((await t.post(`runs/${run.id}/cancel`, {})).statusCode).toBe(200);
  t.change((w) => {
    w.projects[0].finance.milestones.push({ id: "extra", name: "Outro serviço", amount: 260000, due: t.tx.day });
  });
  t.hooks.afterTick();
  expect(t.db.agent.history(t.projectId)).toHaveLength(1);
  expect(t.calls).toHaveLength(7);
  const w = t.db.read();
  const p = w.projects[0];
  if (!p.automation) throw Error();
  p.automation.queue = ["a", "b"].map((id) =>
    fromMovement(p, id, { day: t.tx.day, party: p.client, amount: 260000, direction: "in", memo: "PIX" }),
  );
  expect([...t.hooks.agentExclusions(w, p)]).toEqual(["saldo:a"]);
});

it("não repete uma investigação concluída após expiração nem valida gravações fora da obra", async () => {
  const t = await server();
  await t.post("settings", t.prefs);
  t.hooks.afterTick();
  const run = await t.ready();
  expect((await t.post(`runs/${run.id}/import`, { revision: 0, projectId: "outro" })).statusCode).toBe(404);
  expect((await t.post(`runs/${run.id}/import`, { revision: 0, actor: "agent" })).statusCode).toBe(400);
  t.hooks.afterTick();
  t.expire();
  t.hooks.afterTick();
  expect(t.db.agent.get(t.projectId, run.id)).toMatchObject({ status: "expired", refs: [] });
  expect(t.calls).toHaveLength(7);
});
