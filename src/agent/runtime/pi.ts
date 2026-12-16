import { Agent, type AgentTool, type StreamFn } from "@earendil-works/pi-agent-core";
import {
  type AssistantMessage,
  createAssistantMessageEventStream,
  type Message,
  type Model,
  type ToolCall,
} from "@earendil-works/pi-ai";
import { resource } from "../../connections/plan.ts";
import type { Investigation, Usage } from "../contracts.ts";
import { inputLimit, outputLimit, type provider } from "../providers.ts";

const invalid = "A investigação não pôde ser validada. Confira os registros manualmente.";
const rates = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
const maxRequests = 4;
const maxTools = 8;

// Only send the original task and paired tool calls/results. Never serialize Pi state,
// diagnostics, hidden reasoning or a failed tool's exception back to the provider.
function input(prompt: string, messages: Message[], turns: Map<string, object[]>) {
  const records: object[] = [{ role: "user", content: prompt }];
  for (const message of messages) {
    if (message.role === "assistant") {
      const first = message.content[0];
      const replay = first?.type === "toolCall" && turns.get(first.id);
      if (!replay) throw Error(invalid);
      records.push(...replay);
    }
    if (message.role === "toolResult") {
      const [value] = message.content;
      if (message.isError || value?.type !== "text") throw Error(invalid);
      records.push({ type: "function_call_output", call_id: message.toolCallId, output: value.text });
    }
  }
  return records;
}

export async function investigate(
  source: ReturnType<typeof provider>,
  task: Investigation,
  signal: AbortSignal,
  guard: () => void,
  usage: Usage,
): Promise<unknown> {
  const stop = AbortSignal.any([signal, AbortSignal.timeout(60000)]);
  function check() {
    stop.throwIfAborted();
    guard();
  }
  function countAttempt() {
    check();
    if (usage.calls >= maxRequests) throw Error(invalid);
    usage.calls++;
  }
  check();
  const model: Model<"openai-responses"> = {
    id: source.model,
    name: source.model,
    api: "openai-responses",
    provider: "openai",
    baseUrl: resource,
    input: ["text"],
    reasoning: false,
    cost: rates,
    contextWindow: inputLimit + outputLimit,
    maxTokens: outputLimit,
  };
  // Pi may coerce arguments while validating its JSON Schema. Keep the original
  // values so the domain tools can parse them again with their strict schemas.
  const raw = new Map<string, ToolCall>();
  const turns = new Map<string, object[]>();
  let finding: unknown;
  let failed = false;
  const tools: AgentTool[] = task.tools.map((t) => ({
    name: t.name,
    label: t.name,
    description: t.description,
    parameters: t.parameters,
    async execute(id) {
      check();
      const call = raw.get(id);
      if (call?.name !== t.name) throw Error(invalid);
      const output = await t.execute(call.arguments);
      check();
      if (t.name === "submitFinding") {
        finding = call.arguments.finding;
        return { content: [{ type: "text", text: "ok" }], details: null, terminate: true };
      }
      const text = JSON.stringify(output);
      if (!text || Buffer.byteLength(text) > inputLimit) throw Error(invalid);
      return { content: [{ type: "text", text }], details: null };
    },
  }));
  // Bridge Canteiro's own authenticated Responses transport into Pi. Only a complete
  // provider response becomes an assistant turn. Deltas never execute tools.
  const streamFn: StreamFn = async (_, context) => {
    const stream = createAssistantMessageEventStream();
    const message: AssistantMessage = {
      role: "assistant",
      api: model.api,
      provider: model.provider,
      model: model.id,
      timestamp: Date.now(),
      content: [],
      stopReason: "toolUse",
      usage: { ...rates, totalTokens: 0, cost: { ...rates, total: 0 } },
    };
    try {
      const {
        calls,
        usage: tokens,
        replay,
      } = await source.request(
        {
          instructions: task.instructions,
          input: input(task.prompt, context.messages, turns),
          tools: task.tools,
        },
        stop,
        countAttempt,
      );
      if (tokens) {
        message.usage.input = tokens.input_tokens;
        message.usage.output = tokens.output_tokens;
        message.usage.totalTokens = tokens.input_tokens + tokens.output_tokens;
        usage.input += tokens.input_tokens;
        usage.output += tokens.output_tokens;
      }
      check();
      if (
        calls.length + usage.tools > maxTools ||
        ((calls.length > 1 || !usage.tools) && calls.some((c) => c.name === "submitFinding"))
      )
        throw Error(invalid);
      const parsed: ToolCall[] = [];
      for (const c of calls) {
        const args = JSON.parse(c.arguments);
        if (raw.has(c.call_id) || !args || typeof args !== "object" || Array.isArray(args)) throw Error(invalid);
        const call: ToolCall = { type: "toolCall", id: c.call_id, name: c.name, arguments: args };
        raw.set(call.id, call);
        parsed.push(call);
      }
      turns.set(calls[0].call_id, replay);
      message.content = parsed;
      stream.push({ type: "done", reason: "toolUse", message });
    } catch {
      failed = true;
      const reason = stop.aborted ? "aborted" : "error";
      stream.push({ type: "error", reason, error: { ...message, stopReason: reason, errorMessage: invalid } });
    }
    return stream;
  };
  const agent = new Agent({
    initialState: { systemPrompt: task.instructions, model, tools },
    toolExecution: "sequential",
    streamFn,
    prepareRequest: check,
    transformContext: async (messages) => messages.filter((m) => m.role !== "toolResult" || !m.isError),
    beforeToolCall: async ({ toolCall }) => {
      check();
      if (failed || finding !== undefined || raw.get(toolCall.id)?.name !== toolCall.name)
        return { block: true, terminate: true, reason: invalid };
      return undefined;
    },
    finishTurn: ({ toolResults }) => {
      if (
        failed ||
        finding !== undefined ||
        !toolResults.length ||
        usage.calls >= maxRequests ||
        usage.tools >= maxTools
      )
        return { action: "end" };
      return undefined;
    },
  });
  const unsubscribe = agent.subscribe((event) => {
    if (event.type === "tool_execution_start") usage.tools++;
    if (event.type === "tool_execution_end" && event.isError) failed = true;
  });
  const cancel = () => agent.abort();
  stop.addEventListener("abort", cancel, { once: true });
  try {
    await agent.prompt(task.prompt);
    check();
    if (failed || !finding || agent.state.errorMessage) throw Error(invalid);
    return finding;
  } finally {
    stop.removeEventListener("abort", cancel);
    unsubscribe();
  }
}
