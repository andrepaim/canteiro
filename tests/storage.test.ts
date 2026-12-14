import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { archive } from "../src/server/storage.ts";

const start = { revision: 0, projects: [], opening: 0, business: "Teste" };
const action = { key: "a", type: "test", id: "", revision: 0, actor: "owner" as const, now: "2026-03-01T00:00:00Z" };
it("persists a single confirmed revision, rejects a stale edit and rolls back an exception", () => {
  const root = mkdtempSync(join(tmpdir(), "canteiro-db-"));
  try {
    const file = join(root, "site.db");
    const db = archive(file, () => start);
    expect(
      db.change(action, (w) => {
        w.business = "Prumo";
        return "x";
      }),
    ).toBe("x");
    expect(
      db.change(action, () => {
        throw Error("twice");
      }),
    ).toBe("x");
    expect(() => db.change({ ...action, key: "b" }, () => "")).toThrow(/mudou/);
    expect(() =>
      db.change({ ...action, key: "b", revision: 1 }, (w) => {
        w.business = "oops";
        throw Error("stop");
      }),
    ).toThrow("stop");
    db.close();
    const second = archive(file, () => start);
    expect(second.read()).toEqual({ ...start, revision: 1, business: "Prumo" });
    expect(second.events()).toHaveLength(1);
    second.close();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
it("isolates files, expiring links, revocations and sessions", () => {
  const db = archive(":memory:", () => start);
  const token = db.issue("demo", 10);
  expect(db.resolve(token, 9)).toBe("demo");
  expect(db.resolve(token, 10)).toBeUndefined();
  expect(db.resolve(token + "x", 1)).toBeUndefined();
  db.revoke("demo");
  expect(db.resolve(token, 9)).toBeUndefined();
  db.put("p", "f", "test", "text/plain", Buffer.from("ok"));
  expect(db.file("other", "f")).toBeUndefined();
  expect(db.file("p", "f")?.bytes.toString()).toBe("ok");
  const sid = db.session(10);
  expect(db.valid(sid, 9)).toBe(true);
  expect(db.valid(sid, 10)).toBe(false);
  db.logout(sid);
  expect(db.valid(sid, 1)).toBe(false);
  db.close();
});

it("backs up a live WAL database with documents and history and drops access credentials from the copy", () => {
  const root = mkdtempSync(join(tmpdir(), "canteiro-snapshot-"));
  try {
    const db = archive(join(root, "canteiro.sqlite"), () => start);
    const token = db.issue("x", 100),
      session = db.session(100);
    db.change(action, (w) => {
      w.business = "Saved";
      db.put("x", "f", "fixture", "text/plain", Buffer.from("doc"));
      return "x";
    });
    const copy = execFileSync(process.execPath, ["src/server/backup.ts"], {
      env: { CANTEIRO_DATA: root },
      encoding: "utf8",
    }).trim();
    expect(db.resolve(token, 1)).toBe("x");
    expect(db.valid(session, 1)).toBe(true);
    db.close();
    const restored = archive(copy, () => start);
    expect(restored.read()).toEqual({ ...start, business: "Saved", revision: 1 });
    expect(restored.events()).toHaveLength(1);
    expect(restored.file("x", "f")?.bytes.toString()).toBe("doc");
    expect(restored.resolve(token, 1)).toBeUndefined();
    expect(restored.valid(session, 1)).toBe(false);
    restored.close();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
