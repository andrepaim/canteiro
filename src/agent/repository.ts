import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import { z } from "zod";
import { dayIn, jobTimeZone } from "../../vendor/work-ledger/src/core/days.ts";
import type { Workspace } from "../domain/types.ts";
import type { Candidate } from "../inbox/schema.ts";
import { type Finding, type Run, type Settings, type Start, tasks, type Usage } from "./contracts.ts";

const day = (time: number) => dayIn(new Date(time).toISOString(), jobTimeZone);
const metricLifetime = 90 * 86400000;
const leaseLength = 60_000;

// These tables are deliberately outside the revisioned workspace. A run should
// neither invalidate a contractor edit nor appear in the client projection.
function migrate(db: Database.Database) {
  db.transaction(() => {
    const version = db.pragma("user_version", { simple: true });
    if (version === 1) return;
    if (version !== 0) throw Error("Versão de banco incompatível. Atualize o Canteiro.");
    db.exec(`
      CREATE TABLE agent_settings (
        project TEXT PRIMARY KEY, settings TEXT NOT NULL CHECK(json_valid(settings))
      ) STRICT;
      CREATE TABLE agent_runs (
        id TEXT PRIMARY KEY, project TEXT NOT NULL, task TEXT NOT NULL, model TEXT NOT NULL,
        trigger TEXT NOT NULL CHECK(trigger IN ('manual','scheduled')),
        revision INTEGER NOT NULL, fingerprint TEXT NOT NULL, attempt INTEGER NOT NULL, policy INTEGER NOT NULL, prompt INTEGER NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('queued','running','ready','needs_review','cancelled','failed','expired','stale','imported')),
        created INTEGER NOT NULL, updated INTEGER NOT NULL, expires INTEGER NOT NULL, day TEXT NOT NULL,
        lease INTEGER, usage TEXT CHECK(usage IS NULL OR json_valid(usage)), entryId TEXT,
        CHECK ((status='running')=(lease IS NOT NULL))
      ) STRICT;
      CREATE UNIQUE INDEX agent_project_active ON agent_runs(project) WHERE status IN ('queued','running');
      CREATE UNIQUE INDEX agent_one_running ON agent_runs(status) WHERE status='running';
      CREATE INDEX agent_budget ON agent_runs(project,day);
      CREATE INDEX agent_identity ON agent_runs(project,fingerprint);
      CREATE TABLE agent_requests (
        request TEXT PRIMARY KEY, run TEXT NOT NULL REFERENCES agent_runs(id) ON DELETE CASCADE
      ) STRICT;
      CREATE INDEX agent_request_run ON agent_requests(run);
      CREATE TABLE agent_findings (
        run TEXT PRIMARY KEY REFERENCES agent_runs(id) ON DELETE CASCADE,
        refs TEXT NOT NULL CHECK(json_valid(refs)), finding TEXT CHECK(finding IS NULL OR json_valid(finding))
      ) STRICT;
      CREATE TABLE agent_activity (
        run TEXT NOT NULL, actor TEXT NOT NULL, status TEXT NOT NULL, created INTEGER NOT NULL
      ) STRICT;
      PRAGMA user_version=1;
    `);
  }).immediate();
}

// Older installations can be backed up before running the migration. Never
// restore grants, drafts or leases. Retain links to successfully imported items.
export function clearAgentBackup(copy: Database.Database) {
  if (!copy.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='agent_runs'").get()) return;
  copy.exec(`
    DELETE FROM agent_settings;
    DELETE FROM agent_requests;
    DELETE FROM agent_findings;
    DELETE FROM agent_activity;
    DELETE FROM agent_runs WHERE status!='imported';
  `);
}

const grants = z.strictObject({
  enabled: z.boolean(),
  scheduled: z.boolean(),
  tasks: z.array(z.enum(tasks)).max(tasks.length),
  dailyLimit: z.int().min(1).max(50),
  identity: z.string(),
  model: z.string(),
  scope: z.string(),
});

type Stop = "failed" | "cancelled" | "expired" | "stale";
type Row = Omit<Run, "refs" | "finding" | "entryId" | "usage"> & {
  refs: string | null;
  finding: string | null;
  entryId: string | null;
  usage: string | null;
};
type StoredFinding = Omit<Finding, "candidate"> & {
  candidate?: Pick<Candidate, "ref" | "supporting"> & {
    suggestion: Exclude<Candidate["suggestion"], { kind: "payment" }> | { kind: "payment"; targetId: string };
  };
};

const select = `
  SELECT r.id,r.project,r.revision,r.fingerprint,r.trigger,r.task,r.model,r.expires,r.status,
    r.created,r.updated,r.entryId,r.usage,f.refs,f.finding,
    (SELECT request FROM agent_requests WHERE run=r.id ORDER BY rowid LIMIT 1) AS key
  FROM agent_runs r LEFT JOIN agent_findings f ON f.run=r.id`;
const active = "('queued','running','ready','needs_review')";

export function agentRepository(
  db: Database.Database,
  read: () => Workspace,
  Refusal: new (message: string, code: number) => Error,
) {
  migrate(db);
  const conflict = () => new Refusal("Investigação indisponível ou desatualizada. Confira os dados da obra.", 409);
  const loadSettings = db.prepare("SELECT settings FROM agent_settings WHERE project=?").pluck();
  const settings = (project: string): Settings | undefined => {
    const raw = loadSettings.get(project) as string | undefined;
    return raw ? grants.parse(JSON.parse(raw)) : undefined;
  };
  const current = db.prepare("SELECT json_extract(content,'$.revision') FROM workspace WHERE id=1").pluck();
  const count = db.prepare("SELECT COUNT(*) FROM agent_runs WHERE project=? AND day=?").pluck();
  const used = (project: string, now: number) => Number(count.get(project, day(now)));

  // Reconstruct private source fields from the queue. Only a target ID is
  // needed for payment suggestions. The bank record remains authoritative.
  function decode(row: Row, workspace = read): Run {
    const { refs, finding, entryId, usage, ...run } = row;
    const record: Run = { ...run, key: run.key ?? "", refs: refs ? JSON.parse(refs) : [] };
    if (entryId) record.entryId = entryId;
    if (usage) record.usage = JSON.parse(usage);
    if (finding) {
      const { reason, evidence, candidate }: StoredFinding = JSON.parse(finding);
      record.finding = { reason, evidence };
      if (candidate) {
        const queue = workspace().projects.find((p) => p.id === run.project)?.automation?.queue;
        const original = queue?.find((c) => c.ref === candidate.ref);
        if (original) {
          const { suggestion, supporting } = candidate;
          if (suggestion.kind === "payment") {
            if (original.suggestion.kind === "payment")
              record.finding.candidate = {
                ...original,
                suggestion: { ...original.suggestion, targetId: suggestion.targetId },
                context: reason,
              };
          } else {
            if (suggestion.kind === "followup") suggestion.detail = original.text.slice(0, 1000);
            record.finding.candidate = { ...original, suggestion, supporting, context: reason };
          }
        }
      }
    }
    return record;
  }
  const lookup = db.prepare<[string, string], Row>(`${select} WHERE r.project=? AND r.id=?`);
  const get = (project: string, id: string) => {
    const row = lookup.get(project, id);
    return row && decode(row);
  };
  const previous = db.prepare<[string, string], Row>(
    `${select} WHERE r.project=? AND r.fingerprint=? ORDER BY r.rowid DESC LIMIT 1`,
  );
  const prior = (project: string, fingerprint: string) => {
    const row = previous.get(project, fingerprint);
    return row && decode(row);
  };
  const seen = db.prepare("SELECT 1 FROM agent_runs WHERE project=? AND fingerprint=? LIMIT 1");
  const hasPrior = (project: string, fingerprint: string) => !!seen.get(project, fingerprint);
  const pending = db.prepare<[string], Row>(
    `${select} WHERE r.project=? AND r.status IN ${active} ORDER BY r.rowid DESC`,
  );
  const recent = db.prepare<[string], Row>(`${select} WHERE r.project=? ORDER BY r.rowid DESC LIMIT 20`);
  function decodeAll(rows: Row[]) {
    let w: Workspace | undefined;
    return rows.map((r) => decode(r, () => (w ??= read())));
  }
  const list = (project: string) => decodeAll(pending.all(project));
  const history = (project: string) => decodeAll(recent.all(project));
  const queued = db.prepare<[], Row>(`${select} WHERE r.status='queued' ORDER BY r.rowid LIMIT 1`);
  const next = () => {
    const row = queued.get();
    return row && decode(row);
  };

  const activity = db.prepare("INSERT INTO agent_activity(run,actor,status,created) VALUES (?,?,?,?)");
  const dropFinding = db.prepare("DELETE FROM agent_findings WHERE run=?");
  const update = db.prepare(
    "UPDATE agent_runs SET status=?, updated=?,lease=NULL,usage=coalesce(?,usage),entryId=? WHERE id=?",
  );
  function transition(
    id: string,
    status: Run["status"],
    now: number,
    actor: "owner" | "agent" | "system",
    usage?: Usage,
    entryId?: string,
  ) {
    update.run(status, now, usage ? JSON.stringify(usage) : null, entryId ?? null, id);
    if (status !== "ready" && status !== "needs_review") dropFinding.run(id);
    activity.run(id, actor, status, now);
  }
  const expiring = db.prepare<[number, number], { id: string; expires: number }>(
    `SELECT id,expires FROM agent_runs WHERE status IN ${active} AND (expires<=? OR lease<=?)`,
  );
  const cleanup = db.transaction((now: number) => {
    for (const row of expiring.all(now, now)) {
      transition(row.id, row.expires <= now ? "expired" : "failed", now, "system");
    }
    // Keep imported IDs for provenance. Purge usage and transient audit metadata
    // after 90 days, even if a project has been paused.
    const before = now - metricLifetime;
    db.prepare("DELETE FROM agent_activity WHERE created<?").run(before);
    db.prepare(`DELETE FROM agent_runs WHERE status NOT IN ${active} AND status!='imported' AND updated<?`).run(before);
    db.prepare("UPDATE agent_runs SET usage=NULL WHERE status='imported' AND updated<? AND usage IS NOT NULL").run(
      before,
    );
  }).immediate;

  const invalidate = db.transaction((project: string, now: number) => {
    db.prepare("DELETE FROM agent_settings WHERE project=?").run(project);
    for (const row of pending.all(project)) transition(row.id, "cancelled", now, "system");
  }).immediate;
  const configure = db.transaction((project: string, input: Settings, now: number) => {
    const grant = grants.parse(input);
    if (JSON.stringify(settings(project)) === JSON.stringify(grant)) return;
    invalidate(project, now);
    if (grant.enabled) db.prepare("INSERT INTO agent_settings VALUES(?,?)").run(project, JSON.stringify(grant));
  }).immediate;
  const recordRequest = db.prepare("INSERT INTO agent_requests(request,run) VALUES(?,?)");
  const byRequest = db.prepare<[string], Row>(`${select} WHERE r.id=(SELECT run FROM agent_requests WHERE request=?)`);
  const evidenceQuery = db
    .prepare("SELECT status FROM agent_runs WHERE id=(SELECT run FROM agent_requests WHERE request=?)")
    .pluck();
  const evidenceStatus = (key: string) => evidenceQuery.get(key) as Run["status"] | undefined;
  const start = db.transaction((input: Start, now: number, evidenceKey?: string) => {
    const { key, project, revision, task, fingerprint, trigger, model, expires, refs } = input;
    cleanup(now);
    const grant = settings(project);
    if (
      !grant?.enabled ||
      grant.model !== model ||
      !grant.tasks.includes(task) ||
      (trigger === "scheduled" && !grant.scheduled)
    )
      throw new Refusal("Autorize a investigação nas integrações da obra.", 403);
    const known = byRequest.get(key);
    if (known) {
      if (known.project !== project || known.fingerprint !== fingerprint || known.task !== task) throw conflict();
      return { run: decode(known), fresh: false };
    }
    const last = prior(project, fingerprint);
    if (
      last &&
      (trigger === "scheduled" || ["queued", "running", "ready", "needs_review", "imported"].includes(last.status))
    ) {
      recordRequest.run(key, last.id);
      return { run: last, fresh: false };
    }
    if (revision !== current.get() || expires <= now) throw conflict();
    if (db.prepare("SELECT 1 FROM agent_runs WHERE project=? AND status IN ('queued','running')").get(project))
      throw new Refusal("Já existe uma investigação em andamento nesta obra.", 409);
    if (used(project, now) >= grant.dailyLimit) throw new Refusal("Limite diário de investigações atingido.", 429);
    const id = randomUUID();
    db.prepare(`INSERT INTO agent_runs(id,project,task,model,trigger,revision,fingerprint,attempt,policy,prompt,status,created,updated,expires,day)
      VALUES(?,?,?,?,?,?,?,(SELECT count(*)+1 FROM agent_runs WHERE project=? AND fingerprint=?),1,1,'queued',?,?,?,?)`).run(
      id,
      project,
      task,
      model,
      trigger,
      revision,
      fingerprint,
      project,
      fingerprint,
      now,
      now,
      expires,
      day(now),
    );
    recordRequest.run(key, id);
    if (evidenceKey) db.prepare("INSERT OR REPLACE INTO agent_requests(request,run) VALUES(?,?)").run(evidenceKey, id);
    db.prepare("INSERT INTO agent_findings(run,refs) VALUES(?,?)").run(id, JSON.stringify(refs));
    activity.run(id, trigger === "manual" ? "owner" : "system", "queued", now);
    const run = get(project, id);
    if (!run) throw conflict();
    return { run, fresh: true };
  }).immediate;

  const claim = db.transaction((project: string, id: string, now: number) => {
    cleanup(now);
    const run = get(project, id);
    if (run?.status !== "queued") return undefined;
    if (run.revision !== current.get()) {
      transition(id, "stale", now, "system");
      return undefined;
    }
    if (db.prepare("SELECT 1 FROM agent_runs WHERE status='running'").get()) return undefined;
    // A queued investigation can cross midnight while another project runs.
    // Charge the new day when the worker actually starts in that case.
    const today = day(now);
    if (today !== day(run.created) && used(project, now) >= (settings(project)?.dailyLimit ?? 0)) {
      transition(id, "failed", now, "system");
      return undefined;
    }
    db.prepare("UPDATE agent_runs SET status='running',day=?,lease=?,updated=? WHERE id=?").run(
      today,
      now + leaseLength,
      now,
      id,
    );
    activity.run(id, "agent", "running", now);
    return get(project, id);
  }).immediate;

  const stop = db.transaction((project: string, id: string, status: Stop, now: number, usage?: Usage) => {
    const run = get(project, id);
    if (!run || !["queued", "running", "ready", "needs_review"].includes(run.status)) return undefined;
    if (status === "failed" && (run.status === "ready" || run.status === "needs_review")) return undefined;
    transition(id, status, now, status === "cancelled" ? "owner" : "agent", usage);
    return get(project, id);
  }).immediate;

  const finish = db.transaction((project: string, id: string, finding: Finding, now: number, usage?: Usage) => {
    cleanup(now);
    const run = get(project, id);
    if (run?.status !== "running") return undefined;
    if (run.revision !== current.get()) return stop(project, id, "stale", now, usage);
    const { reason, evidence, candidate } = finding;
    if (evidence.some((ref) => !run.refs.includes(ref)) || (candidate && !run.refs.includes(candidate.ref)))
      throw conflict();
    const stored: StoredFinding = { reason, evidence };
    if (candidate) {
      const { ref, suggestion, supporting } = candidate;
      if (supporting?.some((source) => !run.refs.includes(source)) || suggestion.kind !== run.task) throw conflict();
      if (suggestion.kind === "payment") {
        if (!suggestion.targetId) throw conflict();
        stored.candidate = { ref, suggestion: { kind: "payment", targetId: suggestion.targetId } };
      } else
        stored.candidate = {
          ref,
          suggestion: suggestion.kind === "followup" ? { ...suggestion, detail: "" } : suggestion,
          supporting,
        };
    }
    db.prepare("UPDATE agent_findings SET finding=? WHERE run=?").run(JSON.stringify(stored), id);
    transition(id, candidate ? "ready" : "needs_review", now, "agent", usage);
    return get(project, id);
  }).immediate;

  // The caller recomputes the scoped fingerprint from the new snapshot.
  // Unrelated workspace edits may then be acknowledged without a paid rerun.
  const refresh = db.transaction((project: string, id: string, fingerprint: string, revision: number, now: number) => {
    const run = get(project, id);
    if (
      !run ||
      !["ready", "needs_review"].includes(run.status) ||
      run.expires <= now ||
      run.fingerprint !== fingerprint ||
      revision !== current.get() ||
      revision < run.revision
    )
      throw conflict();
    if (revision !== run.revision) {
      db.prepare("UPDATE agent_runs SET revision=?,updated=? WHERE id=?").run(revision, now, id);
      activity.run(id, "owner", "refreshed", now);
      return { ...run, revision, updated: now };
    }
    return run;
  }).immediate;

  // Call only inside archive.change's synchronous transaction. If workspace
  // validation, serialization or the event insert fails, this rolls back too.
  function imported(project: string, id: string, entryId: string, now: number) {
    if (!db.inTransaction) throw conflict();
    const run = get(project, id);
    if (!entryId || !run || run.status !== "ready" || run.expires <= now || run.revision !== current.get())
      throw conflict();
    transition(id, "imported", now, "owner", undefined, entryId);
  }
  return {
    settings,
    configure,
    invalidate,
    get,
    list,
    history,
    prior,
    hasPrior,
    evidenceStatus,
    used,
    next,
    start,
    claim,
    finish,
    stop,
    imported,
    refresh,
    cleanup,
  };
}
