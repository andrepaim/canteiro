import { createHash, randomUUID } from "node:crypto";
import Fastify from "fastify";
import { afterEach, expect, it, vi } from "vitest";
import { blankRules } from "../src/automation/model.ts";
import { applyOwner } from "../src/domain/workspace.ts";
import { fromMessage } from "../src/inbox/intake.ts";
import { registerOperator } from "../src/operator/routes.ts";
import { clearOperatorBackup } from "../src/operator/store.ts";
import type { Draft, OperatorView } from "../src/operator/types.ts";
import { archive, Refusal } from "../src/server/storage.ts";
import { fixture } from "./fixture.ts";

const dispose: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const f of dispose.splice(0)) await f();
  vi.unstubAllEnvs();
});
async function setup() {
  vi.stubEnv("CANTEIRO_AGENT", "1");
  vi.stubEnv("CANTEIRO_AGENT_SCHEDULED", "1");
  const { workspace, project: p, today, now } = fixture();
  const text = "Pintura do quarto concluída";
  const chat = "test";
  const source = fromMessage(p, {
    origin: "WhatsApp",
    ref: "wa:01",
    day: today,
    author: "Equipe",
    text,
    source: { owner: true, at: now, thread: createHash("sha256").update(chat).digest("hex") },
  });
  p.connections = { chats: [{ id: chat, name: "Equipe", kind: "group", person: "project" }] };
  p.automation = {
    rules: { ...blankRules(workspace), ai: true, interval: 60, chats: [chat] },
    queue: [source],
    lastRead: now,
    attempted: now,
    sources: [{ name: "Equipe", syncedAt: now, rows: 1 }],
  };
  const db = archive(":memory:", () => workspace);
  const time = Date.parse(now);
  const session = db.session(time + 500000);
  const app = Fastify();
  app.setErrorHandler((error, _, reply) =>
    reply.status(error instanceof Refusal ? error.statusCode : 400).send({ error: String(error) }),
  );
  dispose.push(async () => {
    await app.close();
    db.close();
  });
  let serial = 0;
  const provider = {
    model: "demo",
    key: "mock",
    fetcher: vi.fn(async (_: unknown, init?: RequestInit) => {
      const input = JSON.parse(String(init?.body)).input;
      const answer = input.at(-1).output;
      const data = answer ? JSON.parse(answer).items[0] : null;
      const output = [
        {
          type: "function_call",
          name: answer ? "submitFinding" : "consult",
          call_id: "c" + ++serial,
          arguments: JSON.stringify(
            answer
              ? {
                  finding: {
                    answer: "Confira o diário.",
                    operations: [
                      {
                        key: "diary.private",
                        data: { day: today, text: data.text, published: false },
                        evidence: [data.ref],
                      },
                    ],
                  },
                }
              : { key: "messages.read" },
          ),
        },
      ];
      return new Response(
        `data: ${JSON.stringify({ type: "response.completed", response: { status: "completed", output } })}\n\n`,
      );
    }),
  };
  const jobs = registerOperator(app, {
    db,
    ai: () => provider,
    options: () => ({ WhatsApp: true, Saldo: false, model: true }),
    owner: () => session,
    time: () => time,
    today: () => today,
    demo: false,
    providerLabel: () => "Fixture",
  });
  const post = (path: string, body: object = {}) =>
    app.inject({ method: "POST", url: "/api/agent/" + path, payload: { projectId: p.id, ...body } });
  const view = async () => (await app.inject("/api/agent/permissions?projectId=" + p.id)).json<OperatorView>();
  const rule = { mode: "auto", scheduled: true, maxQuantity: 5, dailyLimit: 1 };
  expect(
    (await post("permissions/messages.read", { version: 0, rule: { mode: "read", scheduled: true } })).statusCode,
  ).toBe(200);
  expect((await post("permissions/diary.private", { version: 1, rule })).statusCode).toBe(200);
  const req = {
    version: 2,
    revision: 0,
    consent: true,
    refs: [source.ref],
    key: randomUUID(),
    goal: "Registre no diário",
  };
  const wait = async () => {
    await vi.waitFor(async () => expect((await view()).drafts[0]?.status).not.toBe("running"));
    return (await view()).drafts[0];
  };
  const ask = async () => {
    const r = await post("requests", req);
    expect(r.statusCode).toBe(200);
    return wait();
  };
  const apply = (r: Draft) => post("drafts/" + r.id + "/apply", { digest: r.digest });
  return { db, view, post, provider, jobs, wait, ask, apply, req, rule, text, p };
}

it("runs scheduled evidence in shadow mode, replays approval and records one transaction", async () => {
  const { db, view, jobs, wait, apply, text, provider, p } = await setup();
  expect(jobs.selections(db.read(), p)).toMatchObject([{ ref: "wa:01", used: false }]);
  jobs.tick(undefined, () => new Set(["wa:01"]));
  expect((await view()).used).toBe(0);
  jobs.tick();
  const draft = await wait();
  expect(draft).toMatchObject({ status: "review", scheduled: true, decisions: [{ decision: "auto" }] });
  expect(db.read().revision).toBe(0);
  expect((await apply(draft)).json()).toMatchObject({ status: "applied", automatic: false, revision: 1 });
  expect((await apply(draft)).json()).toMatchObject({ status: "applied", revision: 1 });
  jobs.tick();
  expect((await view()).used).toBe(1);
  expect(provider.fetcher).toHaveBeenCalledTimes(2);
  expect(db.read().projects[0].site.notes).toMatchObject([{ text, published: false }]);
  expect(db.events()).toMatchObject([{ actor: "owner", project: p.id }]);
  clearOperatorBackup(db.sql);
  expect((await view()).rules).toEqual({});
  expect((await view()).drafts[0]).toMatchObject({ goal: "", refs: [], operations: [], results: [expect.any(String)] });
});

it("automates a verified private note only once, matching the equivalent owner command", async () => {
  const { db, post, view, provider, jobs, wait, text, p } = await setup();
  const manual = db.read();
  expect((await post("permissions", { version: 2, dailyLimit: 5, shadow: false, paused: false })).statusCode).toBe(200);
  jobs.tick();
  expect(await wait()).toMatchObject({ status: "applied", automatic: true });
  jobs.tick();
  const notes = db.read().projects[0].site.notes;
  expect(notes).toHaveLength(1);
  applyOwner(
    manual,
    p.id,
    "site.note",
    { day: "2026-04-21", text, published: false },
    { id: () => notes[0].id, now: "2026-04-21T12:00:00Z", today: "2026-04-21" },
  );
  expect(notes).toEqual(manual.projects[0].site.notes);
  expect(db.events()).toMatchObject([{ actor: "agent" }]);
  expect((await view()).used).toBe(1);
  expect(provider.fetcher).toHaveBeenCalledTimes(2);
});

it("binds the selected source and approval to the original key, revision and policy", async () => {
  const { db, post, view, ask, apply, req } = await setup();
  const row = await ask();
  expect(row.status).toBe("review");
  expect((await post("requests", req)).json()).toMatchObject({ id: row.id });
  expect((await post("requests", { ...req, goal: "Outro pedido" })).statusCode).toBe(409);
  expect((await post("permissions/diary.private", { version: 1, rule: { mode: "off" } })).statusCode).toBe(409);
  expect((await post("permissions/finance.approve", { version: 2, rule: { mode: "review" } })).statusCode).toBe(400);
  expect((await post("permissions/diary.private", { version: 2, rule: { mode: "off" } })).statusCode).toBe(200);
  expect((await view()).drafts[0].status).toBe("stale");
  expect((await apply(row)).statusCode).toBe(409);
  expect(db.read().revision).toBe(0);
});

it("rolls back evidence, usage and domain changes on a receipt failure and permits a safe retry", async () => {
  const { db, ask, apply, post } = await setup();
  const row = await ask();
  const id = "drafts/" + row.id;
  expect((await post(id + "/apply", { digest: "tampered" })).statusCode).toBe(409);
  db.sql.exec(
    `CREATE TRIGGER break_receipt BEFORE UPDATE ON operator_runs WHEN json_extract(NEW.payload,'$.status')='applied' BEGIN SELECT RAISE(ABORT,'fault'); END;`,
  );
  expect((await apply(row)).statusCode).toBeGreaterThanOrEqual(400);
  expect(db.read().projects[0].site.notes).toEqual([]);
  expect(db.events()).toEqual([]);
  for (const table of ["operator_usage", "operator_effects"])
    expect(
      db.sql
        .prepare("SELECT COUNT(*) FROM " + table)
        .pluck()
        .get(),
    ).toBe(0);
  db.sql.exec("DROP TRIGGER break_receipt");
  expect((await apply(row)).statusCode).toBe(200);
});

it("rejects a changed link at apply and preserves concurrent owner edits", async () => {
  const { db, ask, apply, p } = await setup();
  const row = await ask();
  db.issue(p.id, Date.parse(row.created) + 60000);
  expect((await apply(row)).statusCode).toBe(409);
  db.revoke(p.id);
  db.change({ key: "owner", revision: 0, id: p.id, actor: "owner", type: "workspace.edit", now: row.created }, (w) => {
    w.opening = 123;
    return p.id;
  });
  expect((await apply(row)).statusCode).toBe(409);
  expect(db.read()).toMatchObject({ opening: 123, revision: 1 });
});

it("simulates without charging, stops after account change and cannot restore old grants by reconnecting", async () => {
  const { db, post, view, provider, text, rule } = await setup();
  const sample = { key: "diary.private", data: { day: "2026-04-21", text, published: false }, evidence: ["wa:01"] };
  expect((await post("simulate", { operation: sample, rule })).json()).toMatchObject({ decision: "auto" });
  expect(provider.fetcher).not.toHaveBeenCalled();
  expect(db.read().revision).toBe(0);
  expect((await view()).used).toBe(0);
  provider.model = "other";
  expect((await view()).rules).toEqual({});
  provider.model = "demo";
  expect((await view()).rules).toEqual({});
});

it("keeps edits tied to the original actions and selected evidence", async () => {
  const { ask, post, db } = await setup();
  const row = await ask();
  const edit = (operations: Draft["operations"]) =>
    post("drafts/" + row.id + "/edit", { digest: row.digest, operations });
  const op = row.operations[0];
  expect((await edit([op, op])).statusCode).toBe(403);
  expect((await edit([{ ...op, evidence: [] }])).statusCode).toBe(403);
  expect((await edit([{ ...op, key: "site.publish" }])).statusCode).toBe(403);
  const updated = await edit([{ ...op, data: { ...op.data, text: "Conferir a pintura" } }]);
  expect(updated.json()).toMatchObject({ status: "review", decisions: [{ decision: "review" }] });
  expect((await edit([op])).statusCode).toBe(409);
  expect(db.read().revision).toBe(0);
});
