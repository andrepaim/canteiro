import { chmodSync } from "node:fs";
import Database from "better-sqlite3";

// Secrets belong to this installation. Project exports and backups never include this file.
export function settings(file: string) {
  const db = new Database(file === ":memory:" ? file : file + ".connections.sqlite");
  if (file !== ":memory:" && process.platform !== "win32") chmodSync(db.name, 0o600);
  db.pragma("secure_delete=ON");
  db.exec("CREATE TABLE IF NOT EXISTS preferences (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT");
  const get = (key: string) =>
    db.prepare("SELECT value FROM preferences WHERE key=?").pluck().get(key) as string | undefined;
  function set(key: string, value: string) {
    if (!value) db.prepare("DELETE FROM preferences WHERE key=?").run(key);
    else db.prepare("INSERT OR REPLACE INTO preferences VALUES(?,?)").run(key, value);
  }
  return { get, set, close: () => db.close() };
}
