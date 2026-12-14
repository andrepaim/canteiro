import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, expect, it, vi } from "vitest";
import { completed, issuer, permission, resource } from "../src/connections/plan.ts";
import { buildApp } from "../src/server/app.ts";
import { fixture } from "./fixture.ts";

const pair = await generateKeyPair("RS256");
const key = await exportJWK(pair.publicKey);
const stream = (...events: unknown[]) =>
  new Response(events.map((e) => "data: " + JSON.stringify(e) + "\r\n\r\n").join(""));
const delta = { type: "response.output_text.delta", delta: '{"answer":"Sim."}' };
const done = { type: "response.completed", response: { status: "completed" } };
const password = "private-test-password";
const prefix = "/api/ai/chatgpt/";
const client = "oaiapp_test";
const hidden = "sensitive-fixture";
const errors = { invalid_grant: "invalid_grant", limited: "subscription_sharing_usage_limit_exceeded" };
const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  for (const close of closers.splice(0)) await close();
});
async function connectTest() {
  const dir = mkdtempSync(join(tmpdir(), "canteiro-login-"));
  const file = join(dir, "test.sqlite");
  let nonce = "",
    challenge = "",
    subject = "user",
    scope = permission,
    idClient = client;
  let refresh = "rotate",
    exchanges = 0,
    refreshes = 0,
    models = 0,
    requests = 0,
    revoked = "";
  const authLog: string[] = [];
  const fetcher = vi.fn(async (url: string, params: RequestInit) => {
    const fields = params.body as URLSearchParams;
    if (url === issuer + "/.well-known/jwks.json") return Response.json({ keys: [{ ...key, kid: "key" }] });
    if (url === issuer + "/api/accounts/oauth/revoke") {
      revoked = String(fields.get("token"));
      return new Response("");
    }
    if (url === issuer + "/api/accounts/oauth/token") {
      if (fields.get("resource") !== resource) throw Error("resource");
      if (fields.get("grant_type") === "refresh_token") {
        refreshes++;
        if (refresh === "invalid") return Response.json({ error: errors.invalid_grant }, { status: 400 });
        await new Promise((resolve) => setTimeout(resolve, 15));
        return Response.json({
          access_token: hidden + "-fresh",
          refresh_token: hidden + "-rotated",
          expires_in: 3600,
          ...(refresh === "narrow" ? { scope: "openid" } : {}),
        });
      }
      exchanges++;
      if (
        createHash("sha256")
          .update(String(fields.get("code_verifier")))
          .digest("base64url") !== challenge
      )
        throw Error("invalid challenge");
      const id_token = await new SignJWT({ nonce, email: "demo@example.test" })
        .setProtectedHeader({ alg: "RS256", kid: "key" })
        .setIssuer(issuer)
        .setAudience(idClient)
        .setSubject(subject)
        .setExpirationTime("5m")
        .sign(pair.privateKey);
      return Response.json({
        id_token,
        access_token: hidden,
        refresh_token: hidden + "-refresh",
        expires_in: 3600,
        scope,
      });
    }
    const auth = new Headers(params.headers).get("authorization") ?? "";
    authLog.push(auth);
    if (url === resource + "/models") {
      models++;
      return Response.json({
        models: [
          { slug: "model-a", visibility: "list" },
          { slug: "model-b", visibility: "list" },
          { slug: "private", visibility: "hidden" },
        ],
      });
    }
    if (url === resource + "/responses") {
      requests++;
      if (auth === "Bearer " + hidden) return new Response("", { status: 401 });
      if (auth !== "Bearer " + hidden + "-fresh") throw Error("unexpected credential");
      return stream(delta, done);
    }
    throw Error("unhandled endpoint");
  });
  vi.stubGlobal("fetch", fetcher);
  vi.stubEnv("CANTEIRO_OPENAI_KEY", "legacy-key");
  vi.stubEnv("CANTEIRO_OPENAI_MODEL", "legacy-model");
  async function server() {
    const app = await buildApp({ demo: false, file, password });
    const origin = await app.listen({ host: "127.0.0.1", port: 0 });
    const headers = { host: new URL(origin).host, origin };
    async function session() {
      const login = await app.inject({ url: "/api/login", method: "POST", headers, payload: { password } });
      return { ...headers, cookie: String(login.headers["set-cookie"]).split(";")[0] };
    }
    const owner = await session();
    const read = async () => (await app.inject({ url: "/api/ai/settings", headers: owner })).json();
    const post = (path: string, payload: object, auth = owner) =>
      app.inject({ url: path.startsWith("/") ? path : prefix + path, method: "POST", headers: auth, payload });
    async function start(account?: string) {
      const { id, url } = (await post("start", { account })).json();
      const redirect = await app.inject({ url, headers: owner });
      const query = new URL(String(redirect.headers.location)).searchParams;
      expect(query.get("redirect_uri")).toBe(origin + "/auth/callback");
      expect(query.get("code_challenge_method")).toBe("S256");
      nonce = String(query.get("nonce"));
      challenge = String(query.get("code_challenge"));
      const callback = (extra = "&code=abc&client_id=" + client, state = query.get("state")) =>
        app.inject({ headers: { host: headers.host }, url: "/auth/callback?state=" + state + extra });
      return { query, id, callback, finish: () => post("status", { id }) };
    }
    return { app, read, start, post, session, headers };
  }
  let instance = await server();
  closers.push(async () => {
    await instance.app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return {
    ...instance,
    restart: async () => {
      await instance.app.close();
      instance = await server();
      return instance;
    },
    stats: () => ({ exchanges, models, requests, refreshes, revoked, authLog }),
    scope: (v: string) => {
      scope = v;
    },
    refresh: (v: string) => {
      refresh = v;
    },
    wrongNonce: () => {
      nonce = "wrong";
    },
    identity: (v: string) => {
      subject = v;
    },
    audience: (v: string) => {
      idClient = v;
    },
  };
}
it("binds each login to one owner, validates state and never exchanges cancelled, duplicate or replayed callbacks", async () => {
  const s = await connectTest();
  const flow = await s.start();
  expect(flow.query.get("client_id")).toBe("dynamic_agent_client");
  expect((await s.post("status", { id: flow.id }, await s.session())).statusCode).toBe(400);
  expect((await flow.callback(undefined, "wrong")).statusCode).toBe(400);
  expect((await flow.callback("&code=a&code=b")).statusCode).toBe(400);
  await s.post("cancel", { id: flow.id });
  expect((await flow.callback()).statusCode).toBe(400);
  const second = await s.start();
  expect((await second.callback("&error=access_denied")).statusCode).toBe(303);
  expect((await second.finish()).statusCode).toBe(400);
  expect(s.stats().exchanges).toBe(0);
});
it("validates signed identity and refuses a changed subject on subsequent login", async () => {
  const s = await connectTest();
  const flow = await s.start();
  await flow.callback();
  s.wrongNonce();
  expect((await flow.finish()).statusCode).toBe(400);
  const fresh = await s.start();
  await fresh.callback();
  expect((await fresh.finish()).statusCode).toBe(200);
  expect((await fresh.callback()).statusCode).toBe(400);
  const settings = await s.read();
  expect(JSON.stringify(settings)).not.toContain(hidden);
  expect(settings.chatgpt.models.map((m: { slug: string }) => m.slug)).toEqual(["model-a", "model-b"]);
  const reconnect = await s.start(settings.chatgpt.active);
  expect(reconnect.query.get("client_id")).toBe(client);
  expect(reconnect.query.has("agent_name_hint")).toBe(false);
  s.identity("another");
  await reconnect.callback("&code=returning");
  expect((await reconnect.finish()).statusCode).toBe(400);
  expect(await s.read()).toEqual(settings);
});
it("requires the granted plan scope and never silently charges a legacy API key", async () => {
  const s = await connectTest();
  s.scope("openid email");
  const login = await s.start();
  await login.callback();
  expect((await login.finish()).statusCode).toBe(200);
  expect(s.stats().models).toBe(0);
  expect(await s.read()).toMatchObject({ usingPlan: false, model: false, configured: false });
  expect((await s.post("/api/ai/model", {})).statusCode).toBe(400);
  const retry = await s.start((await s.read()).chatgpt.active);
  expect(retry.query.get("prompt")).toBe("consent");
  await retry.callback("&code=abc&client_id=other");
  expect((await retry.finish()).statusCode).toBe(400);
  expect(s.stats().exchanges).toBe(1);
});
async function connected() {
  const s = await connectTest();
  const attempt = await s.start();
  await attempt.callback();
  expect((await attempt.finish()).statusCode).toBe(200);
  const created = await s.post("/api/command", {
    projectId: "",
    key: randomUUID(),
    revision: 0,
    type: "project.new",
    data: fixture().project,
  });
  const ask = () =>
    s.post("/api/ai/model", { projectId: created.json().selected, mode: "ask", text: "Tudo bem?", consent: true });
  return { s, attempt, ask };
}
it("serializes concurrent refreshes, persists model and host, revokes the rotated token, and retains only the registration", async () => {
  const { s, ask, attempt } = await connected();
  const id = (await s.read()).chatgpt.active;
  expect((await s.post("manage", { action: "model", slug: "private" })).statusCode).toBe(400);
  await s.post("manage", { action: "model", slug: "model-b" });
  const result = await Promise.all([ask(), ask()]);
  for (const r of result) expect(r.json()).toEqual({ answer: "Sim." });
  expect(s.stats().refreshes).toBe(1);
  const restarted = await s.restart();
  expect((await restarted.read()).chatgpt.model).toBe("model-b");
  expect((await restarted.post("manage", { action: "logout", id })).json()).toEqual({ revoked: true });
  expect(s.stats().revoked).toBe(hidden + "-rotated");
  expect((await restarted.read()).model).toBe(false);
  const login = await restarted.start(id);
  expect(login.query.get("ext_agent_host_id")).toBe(attempt.query.get("ext_agent_host_id"));
  expect(login.query.has("id_token_hint")).toBe(false);
  expect(login.query.get("client_id")).toBe(client);
});
it.each(["invalid", "narrow"])("blocks plan use on %s refresh and does not change billing", async (mode) => {
  const { s, ask } = await connected();
  s.refresh(mode);
  expect((await ask()).statusCode).toBe(400);
  expect((await ask()).statusCode).toBe(400);
  expect(s.stats().requests).toBe(1);
  expect((await s.read()).model).toBe(false);
});
it("isolates two identically named registrations", async () => {
  const { s } = await connected();
  const id = (await s.read()).chatgpt.active;
  const two = await s.start();
  s.audience("other");
  await two.callback("&code=code&client_id=other");
  await two.finish();
  const next = (await s.read()).chatgpt;
  expect(next.accounts).toHaveLength(2);
  expect(next.active).not.toBe(id);
  await s.post("manage", { action: "select", id });
  expect((await s.read()).chatgpt.active).toBe(id);
});
it("rejects incomplete, refused and quota-limited streams, even after text", async () => {
  await expect(completed(stream(delta))).rejects.toThrow();
  await expect(completed(stream(delta, { type: "response.refusal.done" }, done))).rejects.toThrow(/recusou/);
  await expect(
    completed(stream(delta, { type: "response.failed", response: { error: { code: errors.limited } } })),
  ).rejects.toThrow(/Limite/);
});
