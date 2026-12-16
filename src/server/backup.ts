import { randomUUID } from "node:crypto";
import { mkdirSync, renameSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";
import { clearAgentBackup } from "../agent/repository.ts";
import { clearContractBackup } from "../operator/contractStorage.ts";
import { clearOperatorBackup } from "../operator/store.ts";

process.umask(0o077);
const data = resolve(process.env.CANTEIRO_DATA ?? join(homedir(), ".canteiro"));
const folder = resolve(process.argv[2] ?? join(data, "backups"));
mkdirSync(folder, { recursive: true, mode: 0o700 });
const key = new Date().toISOString().replaceAll(":", "-") + "-" + randomUUID();
const file = join(folder, "canteiro-" + key + ".sqlite");
const pending = file + ".partial";
const source = new Database(join(data, "canteiro.sqlite"), { readonly: true, fileMustExist: true });
try {
  await source.backup(pending);
  const copy = new Database(pending, { fileMustExist: true });
  try {
    copy.pragma("journal_mode=DELETE");
    copy.pragma("secure_delete=ON");
    copy.exec("DELETE FROM sessions; DELETE FROM links;");
    clearAgentBackup(copy);
    clearOperatorBackup(copy);
    clearContractBackup(copy);
    if (
      copy.pragma("integrity_check", { simple: true }) !== "ok" ||
      !copy.prepare("SELECT id FROM workspace WHERE id=1").get()
    )
      throw Error("Cópia inválida.");
  } finally {
    copy.close();
  }
  renameSync(pending, file);
  console.log(file);
} finally {
  source.close();
  rmSync(pending, { force: true });
}
