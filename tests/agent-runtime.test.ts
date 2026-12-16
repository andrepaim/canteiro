import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import { afterEach, expect, it, vi } from "vitest";
import { z } from "zod";
import type { Investigation } from "../src/agent/contracts.ts";
import { provider } from "../src/agent/providers.ts";
import { investigate } from "../src/agent/runtime/pi.ts";
import { registerChatGPT } from "../src/connections/chatgpt.ts";
import { permission, resource } from "../src/connections/plan.ts";
import { settings } from "../src/connections/private.ts";

const call = (name: string, args: unknown = {}, id = randomUUID() as string) => ({
  type: "function_call",
  name,
  call_id: id,
  arguments: JSON.stringify(args),
});
const reply = (...output: unknown[]) => {
  // Exercise incremental parsing, including split JSON and an incomplete delta.
  const body = [
    { type: "response.function_call_arguments.delta", delta: '{"ignored":' },
    {
      type: "response.completed",
      response: { status: "completed", output, usage: { input_tokens: 120, output_tokens: 12 } },
    },
  ]
    .map((event) => `data: ${JSON.stringify(event)}\n\n`)
    .join("");
  const bytes = new TextEncoder().encode(body);
  return new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(bytes.slice(0, 92));
        controller.enqueue(bytes.slice(92));
        controller.close();
      },
    }),
  );
};
const signal = new AbortController().signal;
const usage = () => ({ calls: 0, tools: 0, input: 0, output: 0 });
const finding = { kind: "ambiguous", question: "Qual recibo?" };
const submit = () => call("submitFinding", { finding });
const read = () => ({ handle: "T1", alias: "V1" });
const task = (lookup: () => unknown = read): Investigation => ({
  instructions: "Uma consulta por obra.",
  prompt: "Conferir T1",
  tools: [
    {
      name: "readMovement",
      description: "Movimento",
      parameters: { type: "object", properties: {}, additionalProperties: false },
      execute: lookup,
    },
    {
      name: "submitFinding",
      description: "Concluir",
      parameters: {
        type: "object",
        properties: { finding: { type: "object" } },
        required: ["finding"],
        additionalProperties: false,
      },
      execute: (arg) =>
        z.strictObject({ finding: z.strictObject({ kind: z.literal("ambiguous"), question: z.string() }) }).parse(arg),
    },
  ],
});
const guard = () => {};
const key = "test-key";
const model = "fixture";
const byKey = (fetcher: typeof fetch) => provider(() => ({ key, model, fetcher }));
afterEach(() => vi.unstubAllGlobals());

it("dispatches real Pi tools, correlates only completed calls, and stops after submission", async () => {
  const requests: RequestInit[] = [];
  const source = byKey(async (_, init) => {
    if (!init) throw Error();
    requests.push(init);
    if (requests.length === 1) return reply(call("checkCapability"));
    if (requests.length === 2) {
      const token = JSON.parse(String(init.body)).input.at(-1).output;
      return reply(call("confirmCapability", { token }));
    }
    if (requests.length === 3)
      return reply(
        { type: "reasoning", summary: "secret", encrypted_content: "opaque", id: "rs_1" },
        { ...call("readMovement", {}, "call_1"), id: "fc_1" },
      );
    return reply(submit());
  });
  await source.probe(signal);
  const count = usage();
  const lookup = vi.fn(read);
  await expect(investigate(source, task(lookup), signal, guard, count)).resolves.toEqual(finding);
  expect(count).toEqual({ calls: 2, tools: 2, input: 240, output: 24 });
  expect(lookup).toHaveBeenCalledOnce();
  expect(requests).toHaveLength(4);
  expect(requests[0].body).not.toContain("T1");
  expect(requests[3].body).not.toContain("secret");
  expect(requests[3].body).not.toContain(key);
  expect(JSON.parse(String(requests[3].body))).toMatchObject({
    model,
    stream: true,
    store: false,
    tool_choice: "required",
    input: [
      { role: "user", content: "Conferir T1" },
      { type: "reasoning", encrypted_content: "opaque", id: "rs_1", summary: [] },
      { type: "function_call", id: "fc_1", call_id: "call_1", name: "readMovement", arguments: "{}" },
      { type: "function_call_output", call_id: "call_1", output: JSON.stringify(read()) },
    ],
  });
});

it("rejects a probe that fails to return the tool output", async () => {
  const fetcher = vi.fn(async () => {
    if (fetcher.mock.calls.length === 1) return reply(call("checkCapability"));
    return reply(call("confirmCapability", { token: "forged" }));
  });
  await expect(byKey(fetcher).probe(signal)).rejects.toThrow("ferramentas");
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("cancels an unfinished response stream and refuses any partial tool", async () => {
  const controller = new AbortController();
  const cancel = vi.fn();
  const slow = byKey(
    async () =>
      new Response(
        new ReadableStream({
          pull(stream) {
            stream.enqueue(
              new TextEncoder().encode('data: {"type":"response.function_call_arguments.delta","delta":"x"}\n\n'),
            );
            controller.abort();
          },
          cancel,
        }),
      ),
  );
  const lookup = vi.fn(read);
  await expect(investigate(slow, task(lookup), controller.signal, guard, usage())).rejects.toThrow();
  expect(lookup).not.toHaveBeenCalled();
  expect(cancel).toHaveBeenCalledOnce();
});
it.each([
  ["skipped read", () => reply(submit())],
  ["unknown", () => reply(call("readWorkspace"))],
  ["messages", () => reply({ type: "message", content: [{ type: "output_text", text: "ok" }] })],
  ["refusal", () => new Response('data: {"type":"response.refusal.done"}\n\n')],
  ["partial", () => new Response('data: {"type":"response.function_call_arguments.delta","delta":"x"}\n\n')],
  ["incomplete call", () => reply({ ...submit(), status: "incomplete" })],
  ["duplicate submission", () => reply(submit(), submit())],
  ["mixed submission", () => reply(call("readMovement"), submit())],
  ["invalid arguments", () => reply({ ...submit(), arguments: '{"x":' })],
  ["unknown parameter", () => reply(call("readMovement", { projectId: "other" }))],
  ["forged outcome", () => reply(call("submitFinding", { finding: { kind: "hack" } }))],
  ["too many calls", () => reply(...Array.from({ length: 9 }, () => call("readMovement")))],
  ["rate limit", () => new Response("secret", { status: 429 })],
] as const)("fails closed on %s", async (_, response) => {
  const lookup = vi.fn(read);
  const fetcher = vi.fn(async () => response());
  await expect(investigate(byKey(fetcher), task(lookup), signal, guard, usage())).rejects.toThrow("investigação");
  expect(fetcher).toHaveBeenCalledOnce();
  expect(lookup).not.toHaveBeenCalled();
});
it("bounds provider and tool attempts, tool output and request size", async () => {
  for (const n of [1, 4]) {
    const count = usage();
    const source = byKey(async () => reply(...Array.from({ length: n }, () => call("readMovement"))));
    await expect(investigate(source, task(), signal, guard, count)).rejects.toThrow();
    expect([count.calls, count.tools]).toEqual(n === 1 ? [4, 4] : [2, 8]);
  }
  const large = "X".repeat(33000);
  const fetcher = vi.fn(async () => reply(call("readMovement")));
  const source = byKey(fetcher);
  await expect(investigate(source, { ...task(), prompt: large }, signal, guard, usage())).rejects.toThrow();
  expect(fetcher).not.toHaveBeenCalled();
  await expect(
    investigate(
      source,
      task(() => large),
      signal,
      guard,
      usage(),
    ),
  ).rejects.toThrow();
  expect(fetcher).toHaveBeenCalledOnce();
});

it("rejects scope loss, cancellation during a request, credential rotation and late results", async () => {
  for (const event of ["scope", "abort", "rotate"]) {
    const lookup = vi.fn(read);
    const controller = new AbortController();
    let selected = key;
    let enabled = true;
    const source = provider(() => ({
      model,
      key: selected,
      fetcher: async (_, init) => {
        if (event === "scope") enabled = false;
        if (event === "abort") {
          controller.abort();
          expect(init?.signal?.aborted).toBe(true);
        }
        if (event === "rotate") selected = "changed";
        return reply(call("readMovement"));
      },
    }));
    await expect(
      investigate(
        source,
        task(lookup),
        controller.signal,
        () => {
          if (!enabled) throw Error("paused");
        },
        usage(),
      ),
    ).rejects.toThrow();
    expect(lookup).not.toHaveBeenCalled();
  }
});

async function authenticated() {
  const config = settings(":memory:");
  const app = Fastify();
  const id = randomUUID();
  config.set(
    "chatgpt",
    JSON.stringify({
      active: id,
      accounts: [
        {
          id,
          model,
          client: "client",
          models: [{ slug: model }, { slug: "changed" }],
          tokens: { access: "expired", refresh: "refresh", scope: permission, expires: Date.now() + 300000 },
        },
      ],
    }),
  );
  const connection = registerChatGPT(app, { config, local: true, enabled: () => true, owner: () => "owner" });
  return {
    source: provider(connection.connection),
    logout: () => app.inject({ method: "POST", url: "/api/ai/chatgpt/manage", payload: { action: "logout", id } }),
    change: () =>
      app.inject({ method: "POST", url: "/api/ai/chatgpt/manage", payload: { action: "model", slug: "changed" } }),
    close: async () => {
      await app.close();
      config.close();
    },
  };
}
it.each(["ok", "scope", "logout", "model"])(
  "preserves plan billing and checks identity after refresh (%s)",
  async (event) => {
    const login = await authenticated();
    const bodies: string[] = [];
    const auth: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      if (url.endsWith("/token"))
        return Response.json({
          access_token: "fresh",
          expires_in: 3600,
          scope: event === "scope" ? "openid" : permission,
        });
      if (url.endsWith("/revoke")) return new Response("");
      if (url !== `${resource}/responses`) throw Error();
      auth.push(new Headers(init.headers).get("authorization") ?? "");
      bodies.push(String(init.body));
      if (auth.length === 1) return new Response("", { status: 401 });
      if (auth.length === 2) return reply(call("readMovement", {}, "first"));
      if (event === "logout") await login.logout();
      if (event === "model") await login.change();
      return reply(submit());
    });
    try {
      const count = usage();
      const result = investigate(login.source, task(), signal, guard, count);
      if (event === "ok") await expect(result).resolves.toEqual(finding);
      else await expect(result).rejects.toThrow();
      expect(count.calls).toBe(event === "scope" ? 1 : 3);
      expect(auth).toEqual(event === "scope" ? ["Bearer expired"] : ["Bearer expired", "Bearer fresh", "Bearer fresh"]);
      expect(JSON.parse(bodies[0])).toMatchObject({
        store: false,
        stream: true,
        model,
        tools: [{ name: "readMovement" }, { name: "submitFinding" }],
      });
      if (event === "ok") expect(bodies[2]).toContain("function_call_output");
    } finally {
      await login.close();
    }
  },
);
