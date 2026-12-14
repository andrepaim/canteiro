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
