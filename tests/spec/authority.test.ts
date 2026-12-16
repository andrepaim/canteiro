import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import { expect, it, vi } from "vitest";
import { applyOwner } from "../../src/domain/workspace.ts";
import { fromMessage } from "../../src/inbox/intake.ts";
import { operatorTask } from "../../src/operator/model.ts";
import { capabilities, permission, type Rules, validateRule } from "../../src/operator/registry.ts";
import { registerOperator } from "../../src/operator/routes.ts";
import type { Draft } from "../../src/operator/types.ts";
import { archive, Refusal } from "../../src/server/storage.ts";
import { fixture } from "../fixture.ts";

// Independent safety boundary. Reclassifying a decision in the registry must
// never silently reclassify what we expect a model to be able to do.
const human = [
  "finance.propose",
  "finance.approve",
  "finance.reject",
  "contract.accept",
  "finance.change.publish",
  "finance.change.decide",
  "site.handover",
  "ai.confirm",
  "ai.reject",
  "portal.share",
  "portal.decide",
  "file.upload",
  "connection.bind",
  "connection.remove",
  "connection.account",
  "automation.rules",
  "automation.reset",
  "operator.settings",
  "automation.defaults",
  "workspace.edit",
];
const internal = ["agent.collect", "agent.expire", "agent.audit"];

it("excludes every human and internal action from Pi even with forged grants", () => {
  const keys = (level: string) => new Set(capabilities.filter((c) => c.level === level).map((c) => c.key));
  expect(keys("human")).toEqual(new Set(human));
  expect(keys("internal")).toEqual(new Set(internal));
  const restricted = [...human, ...internal];
  const { workspace: w, project: p, today } = fixture(true);
  const before = structuredClone(w);
  for (const scheduled of [false, true]) {
    for (const mode of ["read", "auto", "review"] as const) {
      const rules: Rules = {
        "history.read": { mode: "read", scheduled },
        "diary.private": { mode: "review", scheduled },
      };
      for (const key of restricted) {
        const forged = mode === "auto" ? { mode, dailyLimit: 1 } : { mode };
        expect(() => validateRule(key, forged)).toThrow();
        rules[key] = scheduled ? { ...forged, scheduled } : forged;
        expect(permission(key, rules, today, scheduled)).toBe("off");
      }
      const { task, result } = operatorTask({ w, p, today, rules, scheduled, refs: [], goal: "Confira o histórico." });
      const [consult, submit] = task.tools;
      const exposed = JSON.stringify([task.tools.map((t) => t.parameters), JSON.parse(task.prompt)]);
      expect(exposed).toContain('"history.read"');
      expect(exposed).toContain('"diary.private"');
      for (const key of restricted) {
        expect(exposed).not.toContain(JSON.stringify(key));
        expect(() => consult.execute({ key })).toThrow();
        expect(() =>
          submit.execute({ finding: { answer: "ok", operations: [{ key, data: {}, evidence: [] }] } }),
        ).toThrow();
      }
      expect(result).toThrow();
    }
  }
  expect(w).toEqual(before);
});

it("skips only selected queued items without settling an account or retaining a stale triage", () => {
  const ctx = fixture(),
    p = ctx.project;
  const [a, b] = ["A", "B"].map((ref) =>
    fromMessage(p, { origin: "WhatsApp", ref, day: ctx.today, author: "Equipe", text: "Falar com a loja" }),
  );
  p.automation = { queue: [a, b], proposals: [a, b] };
  const original = structuredClone([p.finance, p.inbox]);
  const skip = (refs: string[]) => applyOwner(ctx.workspace, p.id, "automation.skip", { refs }, ctx);
  expect(() => skip([])).toThrow();
  expect(p.automation.queue).toEqual([a, b]);
  skip([a.ref]);
  expect(p.automation.queue).toEqual([b]);
  expect(p.automation.proposals).toBeUndefined();
  skip([a.ref]);
  expect(p.automation.skipped).toEqual([{ day: ctx.today, ref: a.ref }]);
  expect([p.finance, p.inbox]).toEqual(original);
});

it("keeps answers, failed runs, discarded drafts and late cancelled responses out of the workspace", async () => {
  vi.stubEnv("CANTEIRO_AGENT", "1");
  const { workspace, project, today, now } = fixture();
  const time = Date.parse(now);
  const db = archive(":memory:", () => workspace),
    app = Fastify();
  const session = db.session(time + 60000);
  const complete = (operations?: unknown[]) => {
    const finding = { answer: "Confira.", operations };
    const output = [
      operations === undefined
        ? { type: "function_call", name: "consult", call_id: "context", arguments: JSON.stringify({ key: "context" }) }
        : { type: "function_call", name: "submitFinding", call_id: "example", arguments: JSON.stringify({ finding }) },
    ];
    return new Response(
      `data: ${JSON.stringify({ type: "response.completed", response: { status: "completed", output } })}\n\n`,
    );
  };
  const note = { key: "diary.private", data: { day: today, text: "Obra iniciada", published: false }, evidence: [] };
  let deliver!: (response: Response) => void;
  const response = new Promise<Response>((resolve) => {
    deliver = resolve;
  });
  const fetcher = vi
    .fn<() => Promise<Response>>()
    .mockResolvedValueOnce(complete())
    .mockResolvedValueOnce(complete([]))
    .mockResolvedValueOnce(complete())
    .mockResolvedValueOnce(complete([{ ...note, key: "finance.approve" }]))
    .mockResolvedValueOnce(complete())
    .mockResolvedValueOnce(complete([note]))
    .mockResolvedValueOnce(complete())
    .mockImplementationOnce(() => response);
  try {
    app.setErrorHandler((error, _, reply) =>
      reply.code(error instanceof Refusal ? error.statusCode : 400).send({ error: "rejected" }),
    );
    registerOperator(app, {
      db,
      owner: () => session,
      providerLabel: () => "fixture",
      ai: () => ({ key: "fixture", model: "demo", fetcher }),
      options: () => ({ WhatsApp: false, Saldo: false, model: true }),
      time: () => time,
      today: () => today,
      demo: false,
    });
    const post = (path: string, body: object) =>
      app.inject({ method: "POST", url: "/api/agent/" + path, payload: { projectId: project.id, ...body } });
    const get = async (id: string) =>
      (await app.inject(`/api/agent/drafts/${id}?projectId=${project.id}`)).json<Draft>();
    const start = async () => {
      const res = await post("requests", {
        revision: 0,
        version: 1,
        key: randomUUID(),
        goal: "Confira.",
        refs: [],
        consent: true,
      });
      expect(res.statusCode).toBe(200);
      return res.json<Draft>();
    };
    const wait = async (status: Draft["status"]) => {
      const { id } = await start();
      await vi.waitFor(async () => expect((await get(id)).status).toBe(status), { timeout: 6000 });
      return get(id);
    };
    expect((await post("permissions/diary.private", { version: 0, rule: { mode: "review" } })).statusCode).toBe(200);
    expect(await wait("answered")).toMatchObject({ answer: "Confira.", operations: [] });
    expect(await wait("failed")).toMatchObject({ operations: [] });
    const draft = await wait("review");
    const path = "drafts/" + draft.id;
    expect((await post(path + "/discard", { digest: draft.digest })).json()).toMatchObject({
      status: "discarded",
      operations: [],
      goal: "",
    });
    expect((await post(path + "/apply", { digest: draft.digest })).statusCode).toBe(409);
    const pending = await start();
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(8));
    const cancel = await post("drafts/" + pending.id + "/cancel", { digest: pending.digest });
    expect(cancel.json()).toMatchObject({ status: "cancelled", goal: "", refs: [] });
    deliver(complete([note]));
    await app.close();
    expect(
      db.sql.prepare("SELECT json_extract(payload,'$.status') FROM operator_runs WHERE id=?").pluck().get(pending.id),
    ).toBe("cancelled");
    expect(db.read()).toEqual(workspace);
    expect(db.events()).toEqual([]);
  } finally {
    deliver(complete([]));
    await app.close();
    db.close();
    vi.unstubAllEnvs();
  }
});
