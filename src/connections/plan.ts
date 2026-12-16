import { createParser } from "eventsource-parser";
import { createLocalJWKSet, jwtVerify } from "jose";
import { z } from "zod";
import { Refusal } from "../server/storage.ts";

export const issuer = "https://auth.openai.com";
export const resource = "https://api.openai.com/v1";
export const permission = "chatgpt.tokens.use.direct";
export const reauthorize = "Entre novamente com o ChatGPT para autorizar o uso do plano.";
const unavailable = "Não foi possível consultar o ChatGPT. Confira a conexão e tente novamente.";
const secret = z.string().min(1).max(64000);
const bearer = z.object({
  access_token: secret,
  refresh_token: secret.optional(),
  expires_in: z.number().int().positive(),
  token_type: z
    .string()
    .regex(/^Bearer$/i)
    .optional(),
  scope: z.string().optional(),
});
const grant = bearer.extend({ id_token: secret, scope: z.string().default("") });
export type Tokens = { access: string; refresh?: string; id: string; expires: number; scope: string };
export type Registration = {
  id: string;
  client: string;
  subject: string;
  email?: string;
  tokens?: Tokens;
  models: { slug: string; label: string }[];
  model: string;
};
export function allowed(tokens?: Tokens) {
  return !!tokens?.scope.split(/\s+/).includes(permission);
}
export async function safe<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof Refusal) throw error;
    throw new Refusal(unavailable);
  }
}
export class InvalidGrant extends Refusal {}
async function token(fields: Record<string, string>) {
  const response = await fetch(issuer + "/api/accounts/oauth/token", {
    method: "POST",
    body: new URLSearchParams({ ...fields, resource }),
    redirect: "error",
    signal: AbortSignal.timeout(18000),
  });
  const data = await response.json();
  if (!response.ok) {
    if (response.status >= 400 && response.status < 500 && data?.error === "invalid_grant")
      throw new InvalidGrant(reauthorize);
    throw new Refusal("A OpenAI não autorizou a conexão. Confira sua conta e tente novamente.");
  }
  return data;
}
export async function exchange(
  client: string,
  code: string,
  attempt: { verifier: string; redirect: string; nonce: string },
) {
  const data = grant.parse(
    await token({
      grant_type: "authorization_code",
      client_id: client,
      code,
      code_verifier: attempt.verifier,
      redirect_uri: attempt.redirect,
    }),
  );
  const jwks = await fetch(issuer + "/.well-known/jwks.json", {
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  });
  if (!jwks.ok) throw new Refusal(unavailable);
  const keys = createLocalJWKSet(await jwks.json());
  const claims = await jwtVerify(data.id_token, keys, {
    algorithms: ["RS256"],
    issuer,
    audience: client,
    requiredClaims: ["exp", "sub", "nonce"],
  }).catch(() => {
    throw new Refusal("Não foi possível validar a identidade da conta ChatGPT.");
  });
  const { sub, nonce, email } = claims.payload;
  if (!sub || nonce !== attempt.nonce) throw new Refusal("O retorno não corresponde à conta solicitada.");
  const tokens: Tokens = {
    id: data.id_token,
    access: data.access_token,
    refresh: data.refresh_token,
    expires: Date.now() + data.expires_in * 1000,
    scope: data.scope,
  };
  return { subject: sub, email: typeof email === "string" ? email.slice(0, 254) : undefined, tokens };
}
export async function renew(client: string, old: Tokens) {
  if (!old.refresh) throw new InvalidGrant(reauthorize);
  const data = bearer.parse(
    await token({ grant_type: "refresh_token", client_id: client, refresh_token: old.refresh }),
  );
  return {
    id: old.id,
    access: data.access_token,
    refresh: data.refresh_token ?? old.refresh,
    expires: Date.now() + data.expires_in * 1000,
    scope: data.scope ?? old.scope,
  };
}
export async function revoke(client: string, refresh?: string) {
  if (!refresh) return true;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(issuer + "/api/accounts/oauth/revoke", {
        method: "POST",
        redirect: "error",
        body: new URLSearchParams({ token: refresh, token_type_hint: "refresh_token", client_id: client }),
        signal: AbortSignal.timeout(6000),
      });
      await r.body?.cancel();
      if (r.status < 500) return r.status === 200;
    } catch {
      /* A network error can be transient. */
    }
    if (!attempt) await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return false;
}
export async function catalog(response: Response) {
  const data = z
    .object({
      models: z.array(
        z.object({
          slug: z.string().min(1).max(160),
          display_name: z.string().nullish(),
          visibility: z.string().optional(),
        }),
      ),
    })
    .parse(await response.json());
  return data.models
    .filter((m) => m.visibility === "list")
    .map((m) => ({ slug: m.slug, label: m.display_name?.trim() || m.slug }));
}
function failure(code: unknown) {
  if (
    typeof code === "string" &&
    [
      "subscription_sharing_usage_limit_exceeded",
      "subscription_sharing_usage_unavailable",
      "insufficient_quota",
    ].includes(code)
  )
    return new Refusal("Limite do plano ChatGPT atingido. Confira o uso do plano e os créditos.");
  return new Refusal("O ChatGPT não concluiu a resposta. Confira o modelo ou tente novamente.");
}
export async function requestPlan(access: string, body?: string, signal?: AbortSignal) {
  const streaming = body !== undefined;
  const timeout = AbortSignal.timeout(streaming ? 180000 : 18000);
  const response = await fetch(resource + (streaming ? "/responses" : "/models"), {
    method: streaming ? "POST" : "GET",
    redirect: "error",
    signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
    headers: {
      Authorization: "Bearer " + access,
      ...(streaming ? { "Content-Type": "application/json", Accept: "text/event-stream" } : {}),
    },
    body,
  });
  if (response.status === 401) {
    await response.body?.cancel();
    return null;
  }
  if (response.status === 403) throw new Refusal("A conta ChatGPT não tem permissão para esta operação.");
  if (!response.ok) {
    const details = await response.json().catch(() => null);
    if (response.status === 429 && !details?.error?.code)
      throw new Refusal("Muitas solicitações ao ChatGPT. Aguarde e tente novamente.");
    throw failure(details?.error?.code);
  }
  return response;
}
// Only completed output is passed to the same domain validators used by local previews.
export async function completed(response: Response, signal?: AbortSignal) {
  const reader = response.body?.getReader();
  if (!reader) throw failure(null);
  const decoder = new TextDecoder();
  let deltas = "";
  let result: unknown,
    bytes = 0;
  const parser = createParser({
    maxBufferSize: 4 * 1024 * 1024,
    onError: () => {
      throw failure(null);
    },
    onEvent: ({ data }) => {
      if (data === "[DONE]") return;
      const event = JSON.parse(data);
      if (["response.failed", "response.incomplete", "error"].includes(event.type))
        throw failure(event.response?.error?.code ?? event.error?.code ?? event.code);
      if (event.type === "response.refusal.delta" || event.type === "response.refusal.done")
        throw new Refusal("O ChatGPT recusou a solicitação. Confira o conteúdo selecionado.");
      if (event.type === "response.output_text.delta") {
        if (typeof event.delta !== "string" || result || deltas.length + event.delta.length > 512000)
          throw failure(null);
        deltas += event.delta;
      }
      if (event.type === "response.completed") {
        if (event.response?.status !== "completed" || result) throw failure(null);
        // Some streams carry only deltas plus a terminal status. Never use a partial answer.
        const output = event.response.output;
        if (output?.some((o: { content?: { type: string }[] }) => o.content?.some((c) => c.type === "refusal")))
          throw failure(null);
        result =
          deltas && !output?.some((o: { type: string }) => o.type === "message")
            ? { status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: deltas }] }] }
            : event.response;
      }
    },
  });
  const cancel = () => {
    void reader.cancel().catch(() => {});
  };
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    signal?.throwIfAborted();
    while (!result) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.length;
      if (bytes > 12 * 1024 * 1024) throw failure(null);
      parser.feed(decoder.decode(chunk.value, { stream: true }));
    }
  } finally {
    signal?.removeEventListener("abort", cancel);
    await reader.cancel().catch(() => {});
  }
  if (!result) throw failure(null);
  return result;
}
