import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, expect, it } from "vitest";
import type { Finding, Settings, Start } from "../src/agent/contracts.ts";
import { fromMovement } from "../src/inbox/intake.ts";
import { type Archive, archive } from "../src/server/storage.ts";
import { fixture } from "./fixture.ts";

const time = Date.parse("2026-04-22T02:59:00Z"); // 23:59 in São Paulo
const project = "obra-A";
const grant: Settings = {
  enabled: true,
  scheduled: true,
  tasks: ["payment", "followup"],
  dailyLimit: 4,
  scope: "links",
  model: "fixture",
  identity: "owner",
};
const request: Start = {
  project,
  model: grant.model,
  revision: 0,
  trigger: "manual",
  task: "payment",
  refs: ["saldo:abc"],
  fingerprint: "context",
  key: "request1",
  expires: time + 3600000,
};
const usage = { calls: 2, tools: 4, input: 100, output: 10 };
const action = {
  key: "workspace",
  type: "project.edit",
  id: project,
  actor: "owner" as const,
  now: new Date(time).toISOString(),
  revision: 0,
};
const ambiguous = { reason: "Confira o vínculo.", evidence: request.refs };

function workspace() {
  const ctx = fixture();
  ctx.project.id = project;
  const c = fromMovement(ctx.project, "abc", {
    amount: 40000,
    party: "Empresa privada",
    memo: "Memo privado",
    day: ctx.today,
    direction: "out",
  });
  ctx.project.automation = { queue: [c] };
  ctx.workspace.projects.push({ ...structuredClone(ctx.project), id: "obra-B" });
  return ctx.workspace;
}
function proposal(): Finding {
  const c = workspace().projects[0].automation?.queue?.[0];
  if (c?.suggestion.kind !== "payment") throw Error();
  return {
    reason: "Verifique a saída.",
    evidence: request.refs,
    candidate: { ...c, suggestion: { ...c.suggestion, targetId: "bill" } },
  };
}
const roots: string[] = [];
const open = new Set<Archive>();
afterEach(() => {
  for (const db of open) db.close();
  open.clear();
  for (const root of roots) rmSync(root, { recursive: true, force: true });
  roots.length = 0;
});
function directory() {
  const dir = mkdtempSync(join(tmpdir(), "canteiro-agent-"));
  roots.push(dir);
  return dir;
}
function start(file = ":memory:") {
  const db = archive(file, workspace);
  open.add(db);
  return db;
}
function close(db: Archive) {
  db.close();
  open.delete(db);
}
function running(db: Archive) {
  db.agent.configure(project, grant, time);
  const { run } = db.agent.start(request, time);
  expect(db.agent.claim(project, run.id, time)?.status).toBe("running");
  return run.id;
}

it("migrates a pre-agent workspace once without installing grants, changing revisions or losing data", () => {
  const file = join(directory(), "canteiro.sqlite");
  const old = new Database(file);
  old.exec("CREATE TABLE workspace(id INTEGER PRIMARY KEY,content TEXT NOT NULL) STRICT");
  old.prepare("INSERT INTO workspace VALUES (1,?)").run(JSON.stringify(workspace()));
  old.close();
  const db = start(file);
  expect(db.read()).toEqual(workspace());
  expect(db.agent.settings(project)).toBeUndefined();
  expect(() => db.agent.start(request, time)).toThrow(/Autorize/);
  db.agent.configure(project, grant, time);
  close(db);
  const reopened = start(file);
  expect(reopened.agent.settings(project)).toEqual(grant);
  expect(reopened.read()).toEqual(workspace());
  expect(reopened.events()).toEqual([]);
});

it("enforces project grants, one queued/running job per project and one server-wide claim", () => {
  const { agent } = start();
  agent.configure(project, { ...grant, scheduled: false }, time);
  expect(() => agent.start({ ...request, trigger: "scheduled" }, time)).toThrow(/Autorize/);
  expect(() => agent.start({ ...request, model: "other" }, time)).toThrow(/Autorize/);
  expect(() => agent.start({ ...request, task: "delivery" }, time)).toThrow(/Autorize/);
  const first = agent.start(request, time);
  expect(first.fresh).toBe(true);
  expect(agent.start(request, time)).toEqual({ ...first, fresh: false });
  expect(() => agent.start({ ...request, fingerprint: "different" }, time)).toThrow(/desatualizada/);
  expect(() => agent.start({ ...request, fingerprint: "different", key: "new" }, time)).toThrow(/andamento/);
  const secondProject = "obra-B";
  agent.configure(secondProject, grant, time);
  expect(() => agent.start({ ...request, project: secondProject }, time)).toThrow();
  const second = agent.start({ ...request, project: secondProject, key: "request2", trigger: "scheduled" }, time).run;
  expect(agent.get(secondProject, first.run.id)).toBeUndefined();
  expect(agent.next()).toEqual(first.run);
  expect(agent.claim(project, first.run.id, time)?.status).toBe("running");
  expect(agent.claim(secondProject, second.id, time)).toBeUndefined();
  expect(agent.next()).toEqual(second);
  agent.stop(project, first.run.id, "cancelled", time);
  expect(agent.claim(secondProject, second.id, time)?.status).toBe("running");
  expect(agent.stop(project, second.id, "cancelled", time)).toBeUndefined();
});

it("counts starts including failures, excludes duplicates and resets the quota at the local midnight", () => {
  const { agent } = start();
  agent.configure(project, { ...grant, dailyLimit: 1 }, time);
  const { run } = agent.start(request, time);
  agent.stop(project, run.id, "failed", time, usage);
  expect(agent.start(request, time).fresh).toBe(false);
  expect(agent.start({ ...request, trigger: "scheduled", key: "schedule" }, time).fresh).toBe(false);
  expect(agent.used(project, time)).toBe(1);
  expect(() => agent.start({ ...request, key: "manual2" }, time + 59999)).toThrow(/Limite diário/);
  expect(agent.used(project, time + 60000)).toBe(0);
  expect(agent.start({ ...request, key: "manual2" }, time + 60000).fresh).toBe(true);
});

it("rejects unknown evidence, deduplicates completed results, expires drafts and ignores late results", () => {
  const db = start(),
    { agent } = db;
  const id = running(db);
  expect(() => agent.finish(project, id, { ...ambiguous, evidence: ["alien"] }, time)).toThrow();
  const result = agent.finish(project, id, ambiguous, time, usage);
  expect(result).toMatchObject({ finding: ambiguous, status: "needs_review", usage });
  expect(agent.start({ ...request, key: "repeat" }, time)).toEqual({ run: result, fresh: false });
  expect(agent.list(project)).toHaveLength(1);
  expect(agent.finish(project, id, proposal(), time)).toBeUndefined();
  expect(() => agent.refresh(project, id, request.fingerprint, 0, request.expires)).toThrow();
  agent.cleanup(request.expires);
  expect(agent.list(project)).toEqual([]);
  expect(agent.history(project)[0]).toMatchObject({ id, status: "expired", refs: [] });
  expect(agent.get(project, id)?.finding).toBeUndefined();
  agent.cleanup(request.expires + 91 * 86400000);
  expect(agent.get(project, id)).toBeUndefined();
});

it("drops unimported findings on revocation and invalidates in-flight work on policy changes", () => {
  const db = start(),
    { agent } = db;
  const id = running(db);
  agent.finish(project, id, proposal(), time);
  const other = agent.start({ ...request, key: "k", fingerprint: "updated" }, time).run;
  agent.claim(project, other.id, time);
  agent.configure(project, { ...grant, dailyLimit: 2 }, time);
  expect(agent.finish(project, other.id, proposal(), time)).toBeUndefined();
  expect(agent.list(project)).toEqual([]);
  expect(agent.get(project, id)?.finding).toBeUndefined();
  expect(agent.get(project, other.id)?.status).toEqual("cancelled");
  agent.invalidate(project, time);
  expect(agent.settings(project)).toBeUndefined();
  expect(agent.used(project, time)).toBe(2);
});

it("marks abandoned leases interrupted after restart without retrying an uncertain provider completion", () => {
  const file = join(directory(), "canteiro.sqlite");
  const db = start(file);
  const id = running(db);
  close(db);
  const reopened = start(file);
  reopened.agent.cleanup(time + 60000);
  expect(reopened.agent.prior(project, request.fingerprint)).toMatchObject({ id, status: "failed" });
  expect(reopened.agent.next()).toBeUndefined();
  expect(reopened.agent.finish(project, id, proposal(), time + 60001)).toBeUndefined();
  expect(reopened.agent.start({ ...request, trigger: "scheduled", key: "s" }, time + 60001).fresh).toBe(false);
  expect(reopened.agent.start({ ...request, key: "retry" }, time + 60001).fresh).toBe(true);
});

it("checks revisions at claim and completion without overwriting intervening edits", () => {
  const db = start();
  const id = running(db);
  db.change(action, (w) => {
    w.business = "Nova";
    return project;
  });
  expect(db.agent.finish(project, id, proposal(), time)?.status).toBe("stale");
  expect(db.read().business).toBe("Nova");
  expect(() => db.agent.start({ ...request, key: "replay" }, time)).toThrow();
  const second = db.agent.start({ ...request, key: "retry", revision: 1 }, time).run;
  db.change({ ...action, key: "other", revision: 1 }, () => project);
  expect(db.agent.claim(project, second.id, time)).toBeUndefined();
  expect(db.agent.get(project, second.id)?.status).toBe("stale");
});

it("refreshes only a matching snapshot and imports atomically with the workspace and stable event key", () => {
  const db = start(),
    { agent } = db;
  const id = running(db);
  const ready = agent.finish(project, id, proposal(), time);
  expect(ready?.finding?.candidate?.suggestion).toEqual(proposal().candidate?.suggestion);
  expect(db.read().revision).toBe(0);
  db.change(action, () => project);
  const commit = { ...action, key: `agent:${id}`, revision: 1, type: "agent.import" };
  expect(() => agent.imported(project, id, "entry", time)).toThrow();
  expect(() =>
    db.change(commit, () => {
      agent.imported(project, id, "entry", time);
      return project;
    }),
  ).toThrow();
  expect(() => agent.refresh(project, id, "changed", 1, time)).toThrow();
  expect(() => agent.refresh(project, id, request.fingerprint, 2, time)).toThrow();
  expect(agent.refresh(project, id, request.fingerprint, 1, time).revision).toBe(1);
  expect(() =>
    db.change(commit, () => {
      agent.imported(project, id, "entry", time);
      throw Error("rollback");
    }),
  ).toThrow("rollback");
  expect(agent.get(project, id)?.status).toBe("ready");
  db.change(commit, () => {
    agent.imported(project, id, "entry", time);
    return project;
  });
  expect(
    db.change(commit, () => {
      throw Error("repeated");
    }),
  ).toBe(project);
  expect(db.read().revision).toBe(2);
  expect(agent.get(project, id)).toMatchObject({ entryId: "entry", status: "imported", refs: [] });
  expect(agent.stop(project, id, "cancelled", time)).toBeUndefined();
});

it("keeps scoped references private, records actors, and clears grants, temporary findings and active runs on backup", () => {
  const root = directory(),
    file = join(root, "canteiro.sqlite");
  const db = start(file);
  const imported = running(db);
  db.agent.finish(project, imported, proposal(), time);
  db.change({ ...action, key: `agent:${imported}`, type: "agent.import" }, () => {
    db.agent.imported(project, imported, "inbox-123", time);
    return project;
  });
  const seed = { ...request, trigger: "scheduled" as const, revision: 1 };
  const draft = db.agent.start({ ...seed, key: "another", fingerprint: "f2" }, time).run.id;
  db.agent.claim(project, draft, time);
  db.agent.finish(project, draft, proposal(), time);
  const executing = db.agent.start({ ...seed, key: "last", fingerprint: "f3" }, time).run.id;
  db.agent.claim(project, executing, time);
  const source = new Database(file, { readonly: true });
  try {
    const stored = source.prepare("SELECT finding FROM agent_findings WHERE run=?").pluck().get(draft);
    expect(stored).toContain("bill");
    expect(stored).not.toContain("Empresa privada");
    expect(stored).not.toContain("Memo privado");
    expect(source.prepare("SELECT actor,status FROM agent_activity WHERE run=? ORDER BY rowid").all(draft)).toEqual([
      { actor: "system", status: "queued" },
      { actor: "agent", status: "running" },
      { actor: "agent", status: "ready" },
    ]);
  } finally {
    source.close();
  }
  const copy = execFileSync(process.execPath, ["src/server/backup.ts"], {
    encoding: "utf8",
    env: { CANTEIRO_DATA: root },
  }).trim();
  const restored = start(copy);
  expect(restored.agent.settings(project)).toBeUndefined();
  expect(restored.agent.get(project, executing)).toBeUndefined();
  expect(restored.agent.get(project, draft)).toBeUndefined();
  expect(restored.agent.get(project, imported)).toMatchObject({ status: "imported", entryId: "inbox-123", refs: [] });
  expect(restored.read()).toEqual(db.read());
  expect(restored.events()).toEqual(db.events());
  expect(db.agent.get(project, executing)?.status).toBe("running");
  expect(db.agent.get(project, draft)?.finding).toMatchObject({ reason: proposal().reason });
  expect(db.agent.settings(project)).toEqual(grant);
});

it("rebuilds a follow-up from the original message and clears it on dismissal", () => {
  const root = directory(),
    file = join(root, "canteiro.sqlite");
  const db = start(file);
  const followup = {
    kind: "followup" as const,
    title: "Confirmar",
    category: "Providência" as const,
    owner: "",
    due: "",
    detail: "Texto privado da mensagem",
  };
  const c = {
    origin: "WhatsApp" as const,
    day: "2026-04-21",
    ref: "ref-v1",
    author: "Loja",
    text: followup.detail,
    suggestion: followup,
  };
  db.change(action, (w) => {
    w.projects[0].automation = { queue: [c] };
    return project;
  });
  db.agent.configure(project, grant, time);
  const refs = [c.ref];
  const { id } = db.agent.start({ ...request, revision: 1, task: "followup", refs }, time).run;
  db.agent.claim(project, id, time);
  const result = db.agent.finish(project, id, { candidate: c, evidence: refs, reason: "Confirmar prazo." }, time);
  expect(result?.finding?.candidate).toMatchObject(c);
  const source = new Database(file, { readonly: true });
  try {
    expect(source.prepare("SELECT finding FROM agent_findings WHERE run=?").pluck().get(id)).not.toContain(c.text);
    db.agent.stop(project, id, "cancelled", time);
    expect(source.prepare("SELECT 1 FROM agent_findings WHERE run=?").get(id)).toBeUndefined();
  } finally {
    source.close();
  }
});

it("reuses an existing scheduled finding on a repeated owner request and counts work crossing midnight", () => {
  const { agent } = start();
  agent.configure(project, { ...grant, dailyLimit: 1 }, time);
  const scheduled = agent.start({ ...request, trigger: "scheduled", key: "automatic" }, time);
  expect(agent.hasPrior(project, request.fingerprint)).toBe(true);
  expect(agent.hasPrior("obra-B", request.fingerprint)).toBe(false);
  expect(agent.claim(project, scheduled.run.id, time + 60000)?.status).toBe("running");
  agent.finish(project, scheduled.run.id, ambiguous, time + 60001);
  const manual = agent.start(request, time + 60002);
  expect(manual).toMatchObject({ fresh: false, run: { id: scheduled.run.id, status: "needs_review" } });
  expect(agent.start(request, time + 60003)).toEqual(manual);
  expect(agent.used(project, time + 60000)).toBe(1);
  expect(() => agent.start({ ...request, fingerprint: "another", key: "more" }, time + 60005)).toThrow("Limite");
});
