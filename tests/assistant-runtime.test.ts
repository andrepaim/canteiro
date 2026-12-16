import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import { afterEach, expect, it, vi } from "vitest";
import { registerOperator } from "../src/operator/routes.ts";
import { clearOperatorBackup } from "../src/operator/store.ts";
import type { Draft, OperatorView } from "../src/operator/types.ts";
import { archive, Refusal } from "../src/server/storage.ts";
import { fixture } from "./fixture.ts";

const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of cleanup.splice(0)) await close();
  vi.unstubAllEnvs();
});
async function setup(block?: Promise<void>) {
  vi.stubEnv("CANTEIRO_AGENT", "1");
  vi.stubEnv("CANTEIRO_UNIFIED_ASSISTANT", "1");
  const { workspace, project, today, now } = fixture(true);
  const second = { ...structuredClone(project), id: "other", name: "Segunda obra privada" };
  workspace.projects.push(second);
  const db = archive(":memory:", () => workspace);
  let time = Date.parse(now);
  const owner = db.session(time + 86400000 * 3);
  let count = 0;
  const fetcher = vi.fn(async (_: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    const first = body.input.length === 1;
    if (first && block) await block;
    const args = first
      ? { operation: "due", through: "friday" }
      : { finding: { answer: "Valor confirmado R$ 100.000,00", operations: [], results: ["r1"] } };
    const output = [
      {
        type: "function_call",
        call_id: "f" + ++count,
        name: first ? "compute" : "submitFinding",
        arguments: JSON.stringify(args),
      },
    ];
    return new Response(
      "data: " + JSON.stringify({ type: "response.completed", response: { status: "completed", output } }) + "\n\n",
    );
  });
  function build() {
    const app = Fastify();
    app.setErrorHandler((error, _, reply) =>
      reply.status(error instanceof Refusal ? error.statusCode : 400).send({ error: String(error) }),
    );
    registerOperator(app, {
      db,
      ai: () => ({ model: "demo", key: "mock", fetcher }),
      options: () => ({ WhatsApp: false, Saldo: false, model: true }),
      owner: () => owner,
      time: () => time,
      today: () => (time < Date.parse(now) + 86400000 ? today : "2026-04-22"),
      demo: false,
      providerLabel: () => "Fixture",
    });
    return app;
  }
  let app = build();
  cleanup.push(async () => {
    await app.close();
    db.close();
  });
  const restart = async () => {
    await app.close();
    app = build();
    await app.ready();
  };
  const post = (path: string, data: object) =>
    app.inject({ method: "POST", url: "/api/agent/" + path, payload: { projectId: project.id, ...data } });
  const view = async () => (await app.inject("/api/agent/permissions?projectId=" + project.id)).json<OperatorView>();
  const get = (id: string, pid = project.id) => app.inject("/api/agent/drafts/" + id + "?projectId=" + pid);
  const grant = (key: string, version: number, mode = "read") =>
    post("permissions/" + key, { version, rule: { mode } });
  const ask = {
    goal: "O que vence até sexta?",
    purpose: "question",
    version: 2,
    key: randomUUID(),
    consent: true,
    revision: 0,
    refs: [],
  };
  expect((await grant("tasks.read", 0)).statusCode).toBe(200);
  expect((await grant("assistant.due.read", 1)).statusCode).toBe(200);
  const submit = async () => {
    const response = await post("requests", ask);
    expect(response.statusCode).toBe(200);
    return response.json<Draft>();
  };
  const complete = async () => {
    const { id } = await submit();
    await vi.waitFor(async () => expect((await get(id)).json<Draft>().status).toBe("answered"));
    return (await get(id)).json<Draft>();
  };
  return {
    db,
    view,
    submit,
    complete,
    get,
    grant,
    post,
    ask,
    second,
    restart,
    fetcher,
    advance: () => {
      time += 86400000;
    },
  };
}

it("revalidates deadlines on reload and hides results after revocation", async () => {
  const s = await setup();
  const row = await s.complete();
  expect(row).toMatchObject({
    purpose: "question",
    requestKey: s.ask.key,
    cards: [{ operation: "due", partial: true, asOf: "2026-04-21" }],
  });
  expect(row.answer).not.toContain("100.000");
  expect(row.recipe).toBeUndefined();
  expect((await s.get(row.id, s.second.id)).statusCode).toBe(404);
  expect((await s.post("requests", { ...s.ask, goal: "Trocar conteúdo" })).statusCode).toBe(409);
  await s.restart();
  expect((await s.view()).drafts[0].cards).toEqual(row.cards);
  expect((await s.submit()).id).toBe(row.id);
  expect(s.fetcher).toHaveBeenCalledTimes(2);
  expect((await s.grant("tasks.read", 2, "off")).statusCode).toBe(200);
  const hidden = (await s.get(row.id)).json<Draft>();
  expect(hidden.staleCards).toBe(true);
  expect(hidden.cards).toBeUndefined();
  expect((await s.submit()).cards).toBeUndefined();
  expect(s.db.read().revision).toBe(0);
  expect(s.fetcher).toHaveBeenCalledTimes(2);
});

it("stops revoked calculations without retry or mutation", async () => {
  let release!: () => void;
  const pending = {
    promise: new Promise<void>((resolve) => {
      release = resolve;
    }),
    resolve: () => release(),
  };
  const s = await setup(pending.promise);
  const before = s.db.read();
  try {
    await s.submit();
    await vi.waitFor(() => expect(s.fetcher).toHaveBeenCalledTimes(1));
    expect((await s.grant("assistant.due.read", 2, "off")).statusCode).toBe(200);
  } finally {
    pending.resolve();
  }
  await s.restart();
  expect((await s.view()).drafts[0]).toMatchObject({ status: "stale", answer: "", operations: [] });
  expect(s.fetcher).toHaveBeenCalledTimes(1);
  expect(s.db.read()).toEqual(before);
});

it("disables tools on rollback and protects other projects", async () => {
  const s = await setup();
  const row = await s.complete();
  expect((await s.post("requests", { ...s.ask, key: randomUUID(), refs: ["project:" + s.second.id] })).statusCode).toBe(
    403,
  );
  vi.stubEnv("CANTEIRO_UNIFIED_ASSISTANT", "0");
  await s.restart();
  const rolled = await s.view();
  expect(rolled.unified).toBe(false);
  expect(rolled.rules).toEqual({ "tasks.read": { mode: "read" } });
  expect(rolled.drafts[0].cards).toBeUndefined();
  expect((await s.grant("assistant.due.read", rolled.version)).statusCode).toBe(403);
  vi.stubEnv("CANTEIRO_UNIFIED_ASSISTANT", "1");
  await s.restart();
  expect((await s.get(row.id)).json<Draft>().staleCards).toBe(true);
  expect(s.fetcher).toHaveBeenCalledTimes(2);
  clearOperatorBackup(s.db.sql);
  expect((await s.view()).drafts).toEqual([]);
  expect((await s.view()).rules).toEqual({});
});

it("does not relabel a previous business day's result as current", async () => {
  const s = await setup();
  const { id } = await s.complete();
  s.advance();
  expect((await s.get(id)).json<Draft>().staleCards).toBe(true);
  expect(s.fetcher).toHaveBeenCalledTimes(2);
});
