import type Database from "better-sqlite3";
import { Refusal } from "../server/storage.ts";
import type { Rules } from "./registry.ts";
import type { Draft } from "./types.ts";

export type Settings = {
  version: number;
  rules: Rules;
  paused: boolean;
  shadow: boolean;
  dailyLimit: number;
  binding: string;
};
type Row = { payload: string };
const parse = <T>(row: unknown) => (row ? (JSON.parse((row as Row).payload) as T) : undefined);

export function clearOperatorBackup(sql: Database.Database) {
  if (!sql.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='operator_runs'").get()) return;
  sql.exec(`DELETE FROM operator_permissions;
 DELETE FROM operator_runs WHERE json_extract(payload,'$.status')!='applied';
 UPDATE operator_runs SET payload=json_set(json_remove(payload,'$.recipe','$.requestKey'),'$.goal','','$.answer','','$.refs',json('[]'),'$.operations',json('[]'),'$.changes',json('[]'));`);
}

// Use an independent schema in the same database so domain writes and
// operator receipts can commit together without changing legacy run formats.
export function operatorStore(sql: Database.Database) {
  sql
    .transaction(() =>
      sql.exec(`
 CREATE TABLE IF NOT EXISTS operator_permissions (project TEXT PRIMARY KEY,payload TEXT NOT NULL CHECK(json_valid(payload))) STRICT;
 CREATE TABLE IF NOT EXISTS operator_runs (id TEXT PRIMARY KEY,project TEXT NOT NULL,request TEXT NOT NULL UNIQUE,fingerprint TEXT NOT NULL,day TEXT NOT NULL,created INTEGER NOT NULL,payload TEXT NOT NULL CHECK(json_valid(payload))) STRICT;
 CREATE INDEX IF NOT EXISTS operator_project_day ON operator_runs(project,day);
 CREATE TABLE IF NOT EXISTS operator_effects(project TEXT NOT NULL, action TEXT NOT NULL, evidence TEXT NOT NULL,run TEXT NOT NULL,PRIMARY KEY(project,action,evidence)) STRICT;
 CREATE TABLE IF NOT EXISTS operator_usage (project TEXT NOT NULL,day TEXT NOT NULL,action TEXT NOT NULL,count INTEGER NOT NULL,amount INTEGER NOT NULL, PRIMARY KEY(project,day,action)) STRICT;
 CREATE TABLE IF NOT EXISTS operator_activity (project TEXT NOT NULL,created TEXT NOT NULL,key TEXT NOT NULL,reason TEXT NOT NULL) STRICT;
 UPDATE operator_runs SET payload=json_set(payload,'$.status','failed','$.error','Execução interrompida. Tente novamente.') WHERE json_extract(payload,'$.status')='running';
 `),
    )
    .immediate();
  const settings = (project: string): Settings =>
    parse<Settings>(sql.prepare("SELECT payload FROM operator_permissions WHERE project=?").get(project)) ?? {
      rules: {},
      version: 0,
      dailyLimit: 5,
      paused: false,
      shadow: true,
      binding: "",
    };
  const get = (id: string) => parse<Draft>(sql.prepare("SELECT payload FROM operator_runs WHERE id=?").get(id));
  function save(row: Draft) {
    sql
      .prepare("UPDATE operator_runs SET payload=? WHERE id=? AND project=?")
      .run(JSON.stringify(row), row.id, row.projectId);
  }
  function replay(key: string, hash: string) {
    const row = sql.prepare("SELECT payload,fingerprint FROM operator_runs WHERE request=?").get(key) as
      | (Row & { fingerprint: string })
      | undefined;
    if (row && row.fingerprint !== hash) throw new Refusal("Chave usada em outro pedido.", 409);
    return parse<Draft>(row);
  }
  return {
    settings,
    get,
    save,
    replay,
    set(project: string, settings: Settings) {
      sql.prepare("INSERT OR REPLACE INTO operator_permissions VALUES(?,?)").run(project, JSON.stringify(settings));
      sql
        .prepare(
          `UPDATE operator_runs SET payload=json_set(payload,'$.status','stale','$.error','Permissões alteradas. Faça um novo pedido.') WHERE project=? AND json_extract(payload,'$.status') IN ('running','review')`,
        )
        .run(project);
    },
    start(row: Draft, key: string, hash: string, day: string) {
      sql
        .prepare("INSERT INTO operator_runs VALUES(?,?,?,?,?,?,?)")
        .run(row.id, row.projectId, key, hash, day, Date.parse(row.created), JSON.stringify(row));
    },
    list(project: string) {
      return (
        sql
          .prepare("SELECT payload FROM operator_runs WHERE project=? ORDER BY rowid DESC LIMIT 80")
          .all(project) as Row[]
      ).map((row) => JSON.parse(row.payload) as Draft);
    },
    used(project: string, day: string) {
      return sql
        .prepare("SELECT COUNT(*) FROM operator_runs WHERE project=? AND day=?")
        .pluck()
        .get(project, day) as number;
    },
    usage(project: string, day: string, key: string) {
      return (
        (sql
          .prepare("SELECT count,amount FROM operator_usage WHERE project=? AND day=? AND action=?")
          .get(project, day, key) as { count: number; amount: number } | undefined) ?? { count: 0, amount: 0 }
      );
    },
    charge(project: string, day: string, key: string, amount: number) {
      sql
        .prepare(
          "INSERT INTO operator_usage VALUES(?,?,?,1,?) ON CONFLICT(project,day,action) DO UPDATE SET count=count+1,amount=amount+excluded.amount",
        )
        .run(project, day, key, amount);
    },
    seen(project: string, key: string, hash: string) {
      return !!sql
        .prepare("SELECT 1 FROM operator_effects WHERE project=? AND action=? AND evidence=?")
        .get(project, key, hash);
    },
    record(project: string, key: string, hash: string, run: string) {
      sql.prepare("INSERT INTO operator_effects VALUES(?,?,?,?)").run(project, key, hash, run);
    },
    log(project: string, created: string, key: string, reason: string) {
      sql.prepare("INSERT INTO operator_activity VALUES(?,?,?,?)").run(project, created, key, reason);
    },
    history(project: string) {
      return sql
        .prepare("SELECT created,key,reason FROM operator_activity WHERE project=? ORDER BY rowid DESC LIMIT 80")
        .all(project) as { created: string; key: string; reason: string }[];
    },
    cleanup(before: number, now: number) {
      sql
        .prepare(
          "UPDATE operator_runs SET payload=json_set(payload,'$.status','stale','$.error','Prévia expirada. Faça um novo pedido.') WHERE created<=? AND json_extract(payload,'$.status')='review'",
        )
        .run(now - 86400000);
      const cutoff = new Date(now - 90 * 86400000).toISOString();
      sql.prepare("DELETE FROM operator_activity WHERE created<?").run(cutoff);
      sql.prepare("DELETE FROM operator_usage WHERE day<?").run(cutoff.slice(0, 10));
      sql
        .prepare(
          "DELETE FROM operator_runs WHERE created<? AND json_extract(payload,'$.status') NOT IN ('running','applied')",
        )
        .run(before);
      sql
        .prepare(
          `UPDATE operator_runs SET payload=json_set(json_remove(payload,'$.recipe','$.requestKey'),'$.goal','','$.answer','','$.refs',json('[]'),'$.operations',json('[]'),'$.changes',json('[]')) WHERE created<? AND json_extract(payload,'$.status')='applied' AND json_extract(payload,'$.goal')!=''`,
        )
        .run(before);
    },
  };
}
export type Store = ReturnType<typeof operatorStore>;
