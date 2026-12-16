import { createHash } from "node:crypto";
import type Database from "better-sqlite3";
import { Refusal } from "../server/storage.ts";
import type { ContractDraft } from "./contractTypes.ts";

export function hash(value: unknown) {
  return createHash("sha256")
    .update(Buffer.isBuffer(value) ? value : JSON.stringify(value))
    .digest("hex");
}

export function clearContractBackup(db: Database.Database) {
  if (db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='contract_imports'").get())
    db.exec("DELETE FROM contract_imports WHERE applied=0");
}

export function conflict(): never {
  throw new Refusal("Os dados mudaram. Atualize a obra e confira a prévia novamente.", 409);
}
export function contracts(db: Database.Database, time: () => number) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS contract_imports (
    id TEXT PRIMARY KEY, project TEXT NOT NULL, hash TEXT NOT NULL, staged INTEGER NOT NULL,
    expires INTEGER NOT NULL, applied INTEGER NOT NULL, version INTEGER NOT NULL,
    content TEXT NOT NULL CHECK(json_valid(content)), bytes BLOB
  ) STRICT;
  CREATE INDEX IF NOT EXISTS import_sources ON contract_imports(project,hash);
  CREATE TABLE IF NOT EXISTS contract_actions (
    key TEXT PRIMARY KEY, id TEXT NOT NULL, digest TEXT NOT NULL
  ) STRICT;
  `);
  function clean() {
    db.prepare("DELETE FROM contract_imports WHERE applied=0 AND expires<=?").run(time());
  }
  function get(id: string, version?: number): ContractDraft {
    clean();
    const row = db.prepare("SELECT content FROM contract_imports WHERE id=?").pluck().get(id);
    if (typeof row !== "string") throw new Refusal("Importação ausente ou expirada.", 404);
    const draft: ContractDraft = JSON.parse(row);
    if (version !== undefined && draft.version !== version) conflict();
    return draft;
  }
  function duplicate(project: string, digest: string) {
    clean();
    const id = db
      .prepare(
        `SELECT id FROM contract_imports WHERE ${project ? "project=?" : "staged=1 AND ?=''"} AND hash=? ORDER BY rowid DESC LIMIT 1`,
      )
      .pluck()
      .get(project, digest);
    return typeof id === "string" ? get(id) : undefined;
  }
  function insert(draft: ContractDraft, bytes?: Buffer) {
    db.prepare("INSERT INTO contract_imports VALUES (?,?,?,?,?,0,1,?,?)").run(
      draft.id,
      draft.projectId,
      draft.hash,
      Number(!draft.projectId),
      draft.expires,
      JSON.stringify(draft),
      bytes ?? null,
    );
  }
  function update(draft: ContractDraft) {
    const version = draft.version++;
    if (
      !db
        .prepare(
          "UPDATE contract_imports SET content=?,version=?,project=?,applied=?,bytes=CASE WHEN ?=1 THEN NULL ELSE bytes END WHERE id=? AND version=?",
        )
        .run(
          JSON.stringify(draft),
          draft.version,
          draft.projectId,
          Number(!!draft.receipt),
          Number(!!draft.receipt),
          draft.id,
          version,
        ).changes
    )
      conflict();
    return draft;
  }
  return {
    get,
    duplicate,
    insert,
    update,
    list(project: string) {
      clean();
      const rows = db
        .prepare("SELECT content FROM contract_imports WHERE project=? ORDER BY rowid DESC")
        .pluck()
        .all(project) as string[];
      return rows.map((r) => JSON.parse(r) as ContractDraft);
    },
    staged(id: string) {
      return db.prepare("SELECT bytes FROM contract_imports WHERE id=?").pluck().get(id) as Buffer | undefined;
    },
    discard(id: string, version: number) {
      if (!db.prepare("DELETE FROM contract_imports WHERE id=? AND version=? AND applied=0").run(id, version).changes)
        conflict();
    },
    replay(key: string, digest: string) {
      const entry = db.prepare("SELECT id,digest FROM contract_actions WHERE key=?").get(key) as
        | { id: string; digest: string }
        | undefined;
      if (!entry) return;
      if (entry.digest !== digest) conflict();
      return get(entry.id);
    },
    record(key: string, id: string, digest: string) {
      db.prepare("INSERT INTO contract_actions VALUES(?,?,?)").run(key, id, digest);
    },
  };
}
