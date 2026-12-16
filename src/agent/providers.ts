import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { registerChatGPT } from "../connections/chatgpt.ts";
import { completed, resource } from "../connections/plan.ts";
import type { Options } from "../intelligence/openai.ts";
import type { ReadTool } from "./contracts.ts";

type Plan = ReturnType<ReturnType<typeof registerChatGPT>["connection"]>;
type Request = {
  instructions: string;
  input: object[];
  tools: Pick<ReadTool, "name" | "description" | "parameters">[];
};
const unavailable = "Não foi possível validar o uso de ferramentas com a conta e o modelo selecionados.";
// Bound UTF-8 bytes before sending, independently of the provider's tokenizer.
export const inputLimit = 32768;
export const outputLimit = 2048;
const itemId = z.string().regex(/^[a-zA-Z0-9_-]{1,160}$/);
const responseSchema = z.object({
  status: z.literal("completed"),
  output: z
    .array(
      z.discriminatedUnion("type", [
        z.object({
          type: z.literal("reasoning"),
          id: itemId.optional(),
          encrypted_content: z.string().max(inputLimit).nullish(),
        }),
        z.object({
          type: z.literal("function_call"),
          status: z.literal("completed").optional(),
          id: itemId.optional(),
          call_id: itemId,
          name: z.string().min(1).max(64),
          arguments: z.string().min(2).max(8192),
        }),
      ]),
    )
    .min(1)
    .max(16),
  usage: z
    .object({
      input_tokens: z.int().min(0).max(inputLimit),
      output_tokens: z.int().min(0).max(outputLimit),
    })
    .optional(),
});

function account(value: Options) {
  if ("key" in value) return value;
  if (
    !("accountId" in value) ||
    typeof value.accountId !== "string" ||
    !("toolPlan" in value) ||
    typeof value.toolPlan !== "function"
  )
    throw Error(unavailable);
  return value as Plan;
}
function fingerprint(o: ReturnType<typeof account>) {
  return createHash("sha256")
    .update(JSON.stringify(["key" in o ? ["api", o.key] : ["plan", o.accountId], o.model]))
    .digest("hex");
}

// Bind approval to a specific model and account. Re-read on every attempt, including
// after token refresh. Never persist credentials in an investigation or pass them to Pi.
export function provider(ai: () => Options) {
  const initial = account(ai());
  const identity = fingerprint(initial);
  const model = initial.model;
  const current = () => {
    const active = account(ai());
    if (fingerprint(active) !== identity) throw Error(unavailable);
    return active;
  };
  async function request(task: Request, signal: AbortSignal, countAttempt: () => void) {
    signal.throwIfAborted();
    const selected = current();
    const body = JSON.stringify({
      model,
      instructions: task.instructions,
      input: task.input,
      tools: task.tools.map(({ name, description, parameters }) => ({
        type: "function",
        name,
        description,
        parameters,
        strict: false,
      })),
      tool_choice: "required",
      include: ["reasoning.encrypted_content"],
      max_output_tokens: outputLimit,
      store: false,
      stream: true,
    });
    if (Buffer.byteLength(body) > inputLimit) throw Error("Contexto muito grande. Selecione menos itens.");
    let result: unknown;
    if ("toolPlan" in selected) {
      result = await selected.toolPlan(body, signal, countAttempt);
    } else {
      countAttempt();
      const response = await selected.fetcher(`${resource}/responses`, {
        method: "POST",
        body,
        signal,
        redirect: "error",
        headers: {
          Authorization: `Bearer ${selected.key}`,
          "Content-Type": "application/json",
          Accept: "text/event-stream",
        },
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw Error(unavailable);
      }
      result = await completed(response, signal);
    }
    signal.throwIfAborted();
    current();
    const parsed = responseSchema.safeParse(result);
    if (!parsed.success) throw Error(unavailable);
    const calls = parsed.data.output.filter((item) => item.type === "function_call");
    if (!calls.length || calls.some((c) => !task.tools.some((t) => t.name === c.name))) throw Error(unavailable);
    // Stateless Responses requests need the original call IDs and opaque continuation.
    // The allowlist drops summaries and plaintext reasoning before replay.
    const replay: object[] = [];
    for (const item of parsed.data.output) {
      if (item.type === "function_call") replay.push(item);
      else if (item.encrypted_content) replay.push({ ...item, summary: [] });
    }
    return { calls, usage: parsed.data.usage, replay };
  }
  async function probe(signal: AbortSignal) {
    // No project data. The second turn must return a fresh result from the first.
    const stop = AbortSignal.any([signal, AbortSignal.timeout(30000)]);
    const instructions =
      "Chame checkCapability uma vez com um objeto vazio. Quando receber o resultado, devolva o valor exato em confirmCapability.";
    const input: object[] = [{ role: "user", content: "Verificar suporte a ferramentas." }];
    const verify = async (name: string, schema: z.ZodType) => {
      const tools = [
        {
          name,
          description: "Verifique o suporte a ferramentas.",
          parameters: z.toJSONSchema(schema, { target: "draft-7" }),
        },
      ];
      const { calls, replay } = await request({ instructions, input, tools }, stop, () => {});
      if (calls.length !== 1 || !schema.safeParse(JSON.parse(calls[0].arguments)).success) throw Error(unavailable);
      input.push(...replay);
      return calls[0];
    };
    const first = await verify("checkCapability", z.strictObject({}));
    const token = randomUUID();
    input.push({ type: "function_call_output", call_id: first.call_id, output: token });
    const second = await verify("confirmCapability", z.strictObject({ token: z.string() }));
    if (first.call_id === second.call_id || JSON.parse(second.arguments).token !== token) throw Error(unavailable);
  }
  return { identity, model, probe, request };
}
