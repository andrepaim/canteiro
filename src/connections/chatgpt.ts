import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { Refusal } from "../server/storage.ts";
import {
  allowed,
  catalog,
  completed,
  exchange,
  InvalidGrant,
  issuer,
  permission,
  type Registration,
  reauthorize,
  renew,
  requestPlan,
  resource,
  revoke,
  safe,
  type Tokens,
} from "./plan.ts";
import type { settings } from "./private.ts";

const random = () => randomBytes(32).toString("base64url");
const hash = (s: string) => createHash("sha256").update(s).digest("base64url");
const expired = "Conexão encerrada ou expirada. Inicie o login novamente.";
const changed = "A conta mudou. Atualize a página e tente novamente.";
const dynamic = "dynamic_agent_client";
const prefix = "/api/ai/chatgpt/";
const ticket = z.strictObject({ id: z.string().uuid() });
type Attempt = {
  id: string;
  owner: string;
  state: string;
  nonce: string;
  verifier: string;
  redirect: string;
  until: number;
  previous?: Registration;
  code?: string;
  client?: string;
  denied?: boolean;
  working?: boolean;
};
type Saved = { host: string; accounts: Registration[]; active?: string; welcomed?: boolean };
type Deps = {
  config: ReturnType<typeof settings>;
  owner: (req: FastifyRequest) => string;
  enabled: () => boolean;
  local: boolean;
};
export function registerChatGPT(app: FastifyInstance, { config, owner, enabled, local }: Deps) {
  const saved: Saved = JSON.parse(config.get("chatgpt") ?? "null") ?? {
    host: "urn:uuid:" + randomUUID(),
    accounts: [],
  };
  const persist = () => config.set("chatgpt", JSON.stringify(saved));
  const current = () => saved.accounts.find((a) => a.id === saved.active);
  let pending: Attempt | undefined;
  const refreshing = new Map<string, Promise<Tokens>>();
  const signingOut = new Set<string>();
  function check() {
    if (!enabled()) throw new Refusal("Ative a OpenAI em Integrações.", 403);
  }
  function active() {
    check();
    const a = current();
    if (!a?.tokens || signingOut.has(a.id)) throw new Refusal(reauthorize);
    return a;
  }
  function ensure(a: Registration) {
    if (active() !== a) throw new Refusal(changed);
  }
  const canUse = () =>
    !!(enabled() && current()?.model && allowed(current()?.tokens) && !signingOut.has(saved.active ?? ""));
  const view = () => ({
    local,
    active: saved.active,
    accounts: saved.accounts.map((a, i) => ({
      id: a.id,
      label: (a.email || "Conta ChatGPT") + " · " + (i + 1),
      connected: !!a.tokens,
      plan: allowed(a.tokens),
    })),
    model: current()?.model ?? "",
    models: current()?.models ?? [],
    welcome: !saved.welcomed && allowed(current()?.tokens),
  });
  async function refresh(a: Registration, old: Tokens) {
    const task = refreshing.get(a.id);
    if (task) return task;
    if (a.tokens !== old) throw new Refusal(changed);
    const next = renew(a.client, old)
      .then((tokens) => {
        if (a.tokens !== old || !saved.accounts.includes(a)) throw new Refusal(changed);
        a.tokens = tokens;
        persist();
        return tokens;
      })
      .catch((error) => {
        if (error instanceof InvalidGrant && a.tokens === old) {
          a.tokens = undefined;
          persist();
        }
        throw error;
      })
      .finally(() => refreshing.delete(a.id));
    refreshing.set(a.id, next);
    return next;
  }
  async function authorized(a: Registration, body?: string, request?: { signal: AbortSignal; check: () => void }) {
    let tokens = a.tokens;
    if (!tokens || !allowed(tokens)) throw new Refusal(reauthorize);
    if (tokens.expires <= Date.now() + 30000) tokens = await refresh(a, tokens);
    for (let i = 0; i < 2; i++) {
      ensure(a);
      if (!allowed(tokens)) throw new Refusal(reauthorize);
      request?.signal.throwIfAborted();
      request?.check();
      const response = await requestPlan(tokens.access, body, request?.signal);
      ensure(a);
      if (response) return response;
      if (!i) tokens = a.tokens !== tokens && a.tokens ? a.tokens : await refresh(a, tokens);
    }
    throw new Refusal(reauthorize);
  }
  async function loadModels(a: Registration) {
    const models = await catalog(await authorized(a));
    ensure(a);
    a.models = models;
    if (!models.some((m) => m.slug === a.model)) a.model = models[0]?.slug ?? "";
    persist();
    if (!a.model) throw new Refusal("Nenhum modelo disponível. Confira as permissões da sua conta ChatGPT.");
  }
  function connection() {
    const account = active();
    if (!canUse()) throw new Refusal(reauthorize);
    const selected = account.model;
    return {
      model: selected,
      accountId: account.id,
      // This server-only transport never grants the runtime access to OAuth credentials.
      toolPlan: (body: string, signal: AbortSignal, countAttempt: () => void) =>
        safe(async () => {
          const verify = () => {
            signal.throwIfAborted();
            ensure(account);
            if (!canUse() || account.model !== selected) throw new Refusal(changed);
          };
          verify();
          const { instructions, input, tools, max_output_tokens } = JSON.parse(body);
          const response = await authorized(
            account,
            JSON.stringify({
              model: selected,
              instructions,
              input,
              tools,
              max_output_tokens,
              store: false,
              stream: true,
              tool_choice: "required",
              include: ["reasoning.encrypted_content"],
            }),
            {
              signal,
              check: () => {
                verify();
                countAttempt();
              },
            },
          );
          const result = await completed(response, signal);
          verify();
          return result;
        }),
      plan: (body: string, signal?: AbortSignal) =>
        safe(async () => {
          const verify = () => {
            signal?.throwIfAborted();
            ensure(account);
            if (signal && (!canUse() || account.model !== selected)) throw new Refusal(changed);
          };
          verify();
          const { model, instructions, input, text, max_output_tokens } = JSON.parse(body);
          const response = await authorized(
            account,
            JSON.stringify({
              model,
              instructions,
              input,
              text,
              max_output_tokens: signal ? max_output_tokens : undefined,
              store: false,
              stream: true,
            }),
            signal ? { signal, check: verify } : undefined,
          );
          const result = await completed(response, signal);
          verify();
          return result;
        }),
    };
  }
  function attempt(req: FastifyRequest, id: string) {
    check();
    if (!pending || pending.id !== id || pending.owner !== hash(owner(req)) || Date.now() >= pending.until)
      throw new Refusal(expired);
    return pending;
  }
  function clean() {
    pending = undefined;
  }
  const timer = setInterval(() => {
    if (pending && pending.until <= Date.now()) clean();
  }, 15000);
  timer.unref();
  app.addHook("onClose", async () => {
    clearInterval(timer);
    clean();
  });
  app.post(prefix + "start", async (req) => {
    check();
    const address = app.server.address();
    if (!local || !address || typeof address === "string" || address.address !== "127.0.0.1")
      throw new Refusal("Inicie o Canteiro em modo local e abra o navegador no computador do servidor.");
    const { account } = z.strictObject({ account: z.string().uuid().optional() }).parse(req.body);
    const previous = saved.accounts.find((a) => a.id === account);
    if (account && (!previous || signingOut.has(account))) throw new Refusal(changed);
    if (pending && pending.owner !== hash(owner(req)) && pending.until > Date.now())
      throw new Refusal("Já existe um login em andamento.");
    persist();
    pending = {
      id: randomUUID(),
      owner: hash(owner(req)),
      state: random(),
      nonce: random(),
      verifier: random(),
      redirect: "http://127.0.0.1:" + address.port + "/auth/callback",
      until: Date.now() + 600000,
      previous,
    };
    return { id: pending.id, url: prefix + "open/" + pending.id };
  });
  app.get(prefix + "open/:id", async (req, reply) => {
    const a = attempt(req, ticket.parse(req.params).id);
    if (a.code || a.denied) throw new Refusal(expired);
    const url = new URL(issuer + "/api/accounts/authorize");
    url.search = new URLSearchParams({
      client_id: a.previous?.client ?? dynamic,
      ...(!a.previous ? { agent_name_hint: "Canteiro" } : {}),
      ext_agent_host_id: saved.host,
      response_type: "code",
      redirect_uri: a.redirect,
      scope: "openid profile email offline_access resource.invoke " + permission,
      resource,
      state: a.state,
      nonce: a.nonce,
      code_challenge_method: "S256",
      code_challenge: hash(a.verifier),
      ...(a.previous?.tokens ? { id_token_hint: a.previous.tokens.id } : {}),
      ...(a.previous?.tokens && !allowed(a.previous.tokens) ? { prompt: "consent" } : {}),
    }).toString();
    return reply.redirect(url.href);
  });
  // Cross-site OAuth redirects do not carry the strict owner cookie. Only the initiating
  // owner can redeem a validated callback, via the separate same-origin POST below.
  app.get("/auth/callback", async (req, reply) => {
    const a = pending;
    if (
      req.method !== "GET" ||
      !enabled() ||
      !a ||
      a.code ||
      a.denied ||
      a.until <= Date.now() ||
      req.headers.host !== new URL(a.redirect).host
    )
      throw new Refusal(expired);
    const params = new URL(req.url, a.redirect).searchParams;
    if (params.size !== new Set(params.keys()).size || params.get("state") !== a.state) throw new Refusal(expired);
    const client = params.get("client_id") ?? a.previous?.client;
    const code = params.get("code");
    if (
      params.has("error") ||
      !code ||
      !client ||
      client === dynamic ||
      client.length > 512 ||
      (a.previous && client !== a.previous.client)
    )
      a.denied = true;
    else {
      a.code = code;
      a.client = client;
    }
    return reply.redirect("/auth/finished", 303);
  });
  app.get("/auth/finished", async (_, reply) =>
    reply
      .type("text/html; charset=utf-8")
      .send(
        '<!doctype html><html lang="pt-BR"><meta name="viewport" content="width=device-width"><title>Canteiro</title><main style="margin:12vh auto;max-width:30rem;font:18px system-ui;padding:20px"><h1>Canteiro</h1><p>Volte à aba de Integrações para conferir o resultado do login. Você já pode fechar esta aba.</p></main></html>',
      ),
  );
  app.post(prefix + "cancel", async (req) => {
    attempt(req, ticket.parse(req.body).id);
    clean();
    return { ok: true };
  });
  app.post(prefix + "status", async (req) =>
    safe(async () => {
      const a = attempt(req, ticket.parse(req.body).id);
      if (a.denied) {
        clean();
        throw new Refusal("Login cancelado ou autorização recusada. Tente novamente.");
      }
      if (!a.code || !a.client || a.working) return { done: false };
      a.working = true;
      try {
        const identity = await exchange(a.client, a.code, a);
        const prior = saved.accounts.find((r) => r.client === a.client);
        if (prior && prior.subject !== identity.subject)
          throw new Refusal("Use a conta ChatGPT vinculada anteriormente.");
        if (a !== pending || a.until <= Date.now() || !enabled() || prior !== a.previous) throw new Refusal(expired);
        const account: Registration = {
          ...identity,
          client: a.client,
          id: prior?.id ?? randomUUID(),
          model: prior?.model ?? "",
          models: [],
        };
        if (prior) saved.accounts[saved.accounts.indexOf(prior)] = account;
        else saved.accounts.push(account);
        saved.active = account.id;
        persist();
        if (allowed(account.tokens)) await loadModels(account);
        return { done: true };
      } finally {
        if (a === pending) clean();
      }
    }),
  );
  app.post(prefix + "manage", async (req) =>
    safe(async () => {
      check();
      const action = z
        .discriminatedUnion("action", [
          z.strictObject({ action: z.literal("welcome") }),
          z.strictObject({ action: z.literal("models") }),
          z.strictObject({ action: z.literal("select"), id: z.string().uuid() }),
          z.strictObject({ action: z.literal("model"), slug: z.string() }),
          z.strictObject({ action: z.literal("logout"), id: z.string().uuid() }),
        ])
        .parse(req.body);
      if (action.action === "welcome") {
        saved.welcomed = true;
        persist();
        return { ok: true };
      }
      if (action.action === "select" || action.action === "logout") {
        const a = saved.accounts.find((a) => a.id === action.id);
        if (!a?.tokens || signingOut.has(a.id)) throw new Refusal(reauthorize);
        clean();
        if (action.action === "logout") {
          signingOut.add(a.id);
          try {
            await refreshing.get(a.id)?.catch(() => {});
            const revoked = await revoke(a.client, a.tokens.refresh);
            a.tokens = undefined;
            a.models = [];
            a.model = "";
            persist();
            return { revoked };
          } finally {
            signingOut.delete(a.id);
          }
        }
        saved.active = a.id;
        persist();
        if (allowed(a.tokens)) await loadModels(a);
      } else if (action.action === "models") await loadModels(active());
      else {
        const a = active();
        if (!a.models.some((m) => m.slug === action.slug)) throw new Refusal("Selecione um modelo desta conta.");
        a.model = action.slug;
        persist();
      }
      return { ok: true };
    }),
  );
  return { view, connection, canUse, clean, registered: () => saved.accounts.length > 0 };
}
export type PlanView = ReturnType<ReturnType<typeof registerChatGPT>["view"]>;
