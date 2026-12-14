import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { bind, people, whatsappAuthor } from "../src/connections/model.ts";
import { portal } from "../src/domain/portal.ts";
import { applyOwner } from "../src/domain/workspace.ts";
import { directory } from "../src/intelligence/live.ts";
import { buildApp } from "../src/server/app.ts";
import { fixture } from "./fixture.ts";

afterEach(() => vi.unstubAllEnvs());
const headers = { origin: "http://localhost", host: "localhost" };
const password = "senha-para-testes";
async function login(app: Awaited<ReturnType<typeof buildApp>>) {
  const auth = await app.inject({ method: "POST", url: "/api/login", headers, payload: { password } });
  return { ...headers, cookie: String(auth.headers["set-cookie"]).split(";")[0] };
}
it("keeps credentials across restarts, outside workspace state, events and project backups", async () => {
  const data = mkdtempSync(join(tmpdir(), "canteiro-private-"));
  const file = join(data, "canteiro.sqlite");
  const opts = { file, demo: false, password };
  const secret = "fixture-secret-911";
  let app = await buildApp(opts);
  try {
    for (const url of ["/api/ai/settings", "/api/ai/saldo/status", "/api/ai/whatsapp/status"])
      expect((await app.inject(url)).statusCode).toBe(401);
    const auth = await login(app);
    const save = async (url: string, payload: object) => {
      const result = await app.inject({ method: "POST", url, headers: auth, payload });
      expect(result.statusCode).toBe(200);
      expect(result.body).not.toContain(secret);
    };
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/ai/settings",
          headers: auth,
          payload: { action: "credentials", model: "test-model", key: secret },
        })
      ).statusCode,
    ).toBe(400);
    await save("/api/ai/settings", { action: "toggle", service: "Saldo", enabled: true });
    await save("/api/ai/saldo/credentials", { clientId: "fixture", clientSecret: secret, itemIds: ["fake-item"] });
    await app.close();
    app = await buildApp(opts);
    const logged = await login(app);
    const settings = await app.inject({ url: "/api/ai/settings", headers: logged });
    expect(settings.json()).toMatchObject({ saved: false, Saldo: true });
    expect(settings.body).not.toContain(secret);
    expect((await app.inject({ url: "/api/workspace", headers: logged })).body).not.toContain(secret);
    const backup = execFileSync(process.execPath, ["src/server/backup.ts"], {
      env: { CANTEIRO_DATA: data },
      encoding: "utf8",
    }).trim();
    expect(readFileSync(backup).includes(secret)).toBe(false);
    expect(readFileSync(backup).includes("fake-item")).toBe(false);
  } finally {
    await app.close();
    rmSync(data, { recursive: true, force: true });
  }
});
it("keeps demo services off even if the server has credentials", async () => {
  for (const k of ["WACLI", "SALDO", "OPENAI_KEY", "OPENAI_MODEL"]) vi.stubEnv("CANTEIRO_" + k, "1");
  const app = await buildApp({ file: ":memory:", demo: true, password });
  try {
    const headers = await login(app);
    expect((await app.inject({ url: "/api/ai/settings", headers })).json()).toMatchObject({
      demo: true,
      WhatsApp: false,
      Saldo: false,
      model: false,
      modelName: "",
      configured: false,
    });
    for (const path of ["settings", "chatgpt/start", "wa/start", "directory", "saldo/sync", "analyze"]) {
      const r = await app.inject({
        method: "POST",
        url: "/api/ai/" + path,
        headers,
        payload: { confirm: true, mode: "qr" },
      });
      expect(r.statusCode).toBeGreaterThanOrEqual(400);
    }
  } finally {
    await app.close();
  }
});
it("maps exact senders in this job only and clears the client's link on replacement", () => {
  const ctx = fixture(true),
    p = ctx.project;
  const group = { kind: "group", name: "Obra privada", id: "equipe@g.us" };
  expect(() => bind(p, "connection.bind", { ...group, person: "client" })).toThrow(/grupo/);
  expect(() => bind(p, "connection.bind", { ...group, id: "id", kind: "dm", person: "worker:unknown" })).toThrow(
    /pessoa/,
  );
  bind(p, "connection.bind", { ...group, person: "project" });
  const roster = people(p);
  expect(roster.some((a) => a.id.startsWith("supplier:"))).toBe(true);
  expect(roster.some((a) => a.id.startsWith("worker:"))).toBe(true);
  for (const person of roster) {
    const id = person.id + "@lid";
    bind(p, "connection.bind", { id, kind: "contact", name: "Ana", person: person.id });
    const result = whatsappAuthor(p, group.id, id, "Ana", false);
    expect(result.author).toBe(person.name);
    expect(result.source).toContain(person.role);
    expect(whatsappAuthor(p, group.id, id, "Você", true).author).toBe("Você");
    expect(whatsappAuthor(fixture().project, group.id, id, "Ana", false).author).toBe("Ana");
  }
  expect(whatsappAuthor(p, group.id, "unknown", "Ana", false).author).toBe("Ana");
  bind(p, "connection.account", { id: "acc", name: "Conta privada" });
  expect(JSON.stringify(portal(p, "Empresa"))).not.toMatch(/privada|@lid|@g.us/);
  applyOwner(ctx.workspace, p.id, "project.edit", { ...p, client: "Nova cliente" }, ctx);
  expect(whatsappAuthor(p, group.id, "client@lid", "Ana", false).author).toBe("Ana");
  expect(p.connections?.chats).toHaveLength(roster.length);
});
it("filters groups before pagination and looks up formatted numbers without guessing from names", async () => {
  const date = "2026-11-05T10:00:00Z";
  const data = Array.from({ length: 105 }, (_, i) => ({
    jid: "5511" + i + "@s.whatsapp.net",
    kind: "dm",
    name: "Ana",
    last_message_ts: date,
  }));
  data.push({ jid: "equipe@g.us", kind: "group", name: "Equipe", last_message_ts: date });
  const run = async (args: readonly string[]) => ({
    ok: true as const,
    value: {
      exitCode: 0,
      stderr: "",
      stdout: JSON.stringify({
        success: true,
        data: args.includes("doctor")
          ? { authenticated: true, session_revoked: false, store: { messages: 106, chats: 106, last_sync_at: date } }
          : args.includes("contacts")
            ? []
            : data,
      }),
    },
  });
  expect((await directory(run, "", "Grupos")).items.map((c) => c.name)).toEqual(["Equipe"]);
  expect((await directory(run, "+55 (11) 104", "Contatos")).items.map((c) => c.id)).toEqual(["5511104@s.whatsapp.net"]);
  expect((await directory(run, "Ana")).more).toBe(true);
});
