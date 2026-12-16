import { createHash, randomBytes } from "node:crypto";
import Database from "better-sqlite3";
import { agentRepository } from "../agent/repository.ts";
import type { Workspace } from "../domain/types.ts";
export class Refusal extends Error {
  statusCode: number;
  constructor(reason: string, status = 400) {
    super(reason);
    this.statusCode = status;
  }
}
type Action = {
  key: string;
  type: string;
  id: string;
  revision: number;
  actor: "owner" | "client" | "agent" | "system";
  now: string;
};
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const secret = () => randomBytes(32).toString("base64url");
export function archive(file: string, create: () => Workspace, options: { preserveSessions?: boolean } = {}) {
  const db = new Database(file, { timeout: 4000 });
  db.pragma("journal_mode=WAL");
  db.pragma("synchronous=FULL");
  db.exec(`
 CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY CHECK(id=1), content TEXT NOT NULL CHECK(json_valid(content))) STRICT;
 CREATE TABLE IF NOT EXISTS events (rev INTEGER PRIMARY KEY, request TEXT NOT NULL UNIQUE, actor TEXT NOT NULL, kind TEXT NOT NULL, project TEXT NOT NULL, created TEXT NOT NULL) STRICT;
 CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, project TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, bytes BLOB NOT NULL) STRICT;
 CREATE TABLE IF NOT EXISTS links (hash TEXT PRIMARY KEY, project TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL) STRICT;
 CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, expires INTEGER NOT NULL) STRICT;
 `);
  if (!options.preserveSessions) db.exec("DELETE FROM sessions");
  const read = () =>
    JSON.parse(db.prepare("SELECT content FROM workspace WHERE id=1").pluck().get() as string) as Workspace;
  if (!db.prepare("SELECT 1 FROM workspace").get())
    db.prepare("INSERT OR IGNORE INTO workspace VALUES (1,?)").run(JSON.stringify(create()));
  const agent = agentRepository(db, read, Refusal);
  const change = db.transaction((a: Action, fn: (w: Workspace) => string) => {
    const existing = db.prepare("SELECT project, actor, kind FROM events WHERE request=?").get(a.key) as
      | { project: string; actor: string; kind: string }
      | undefined;
    if (existing) {
      if (existing.actor !== a.actor || existing.kind !== a.type || (a.id && existing.project !== a.id))
        throw new Refusal("O pedido já foi utilizado.", 409);
      return existing.project;
    }
    const state = read();
    if (state.revision !== a.revision)
      throw new Refusal("A obra mudou. Confira os dados atualizados e tente novamente.", 409);
    const project = fn(state);
    state.revision++;
    db.prepare("UPDATE workspace SET content=? WHERE id=1").run(JSON.stringify(state));
    db.prepare("INSERT INTO events VALUES (?,?,?,?,?,?)").run(state.revision, a.key, a.actor, a.type, project, a.now);
    return project;
  });
  return {
    sql: db,
    read,
    agent,
    change: change.immediate,
    events: () => db.prepare("SELECT rev,actor,kind,project,created FROM events ORDER BY rev DESC LIMIT 200").all(),
    put: (project: string, id: string, name: string, mime: string, bytes: Buffer) =>
      db.prepare("INSERT INTO files VALUES (?,?,?,?,?)").run(id, project, name, mime, bytes),
    file: (project: string, id: string) =>
      db.prepare("SELECT name,mime,bytes FROM files WHERE project=? AND id=?").get(project, id) as
        | { name: string; mime: string; bytes: Buffer }
        | undefined,
    issue: (project: string, expires: number) => {
      const token = secret();
      db.prepare(
        "INSERT INTO links VALUES(?,?,?) ON CONFLICT(project) DO UPDATE SET hash=excluded.hash,expires=excluded.expires",
      ).run(hash(token), project, expires);
      return token;
    },
    links: (now: number) => db.prepare("SELECT project,expires FROM links WHERE expires>?").all(now),
    revoke: (project: string) => db.prepare("DELETE FROM links WHERE project=?").run(project),
    resolve: (token: string, now: number) =>
      db.prepare("SELECT project FROM links WHERE hash=? AND expires>?").pluck().get(hash(token), now) as
        | string
        | undefined,
    session: (expires: number) => {
      const token = secret();
      db.prepare("INSERT INTO sessions VALUES(?,?)").run(hash(token), expires);
      return token;
    },
    valid: (token: string, now: number) =>
      !!db.prepare("SELECT 1 FROM sessions WHERE hash=? AND expires>?").get(hash(token), now),
    logout: (token: string) => db.prepare("DELETE FROM sessions WHERE hash=?").run(hash(token)),
    close: () => db.close(),
  };
}
export type Archive = ReturnType<typeof archive>;
