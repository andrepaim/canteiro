// Loaded only in the private Playwright server. Never delegate to the network.
import { appendFileSync } from "node:fs";
import { join } from "node:path";

let serial = 0;
const record = (event: string) => appendFileSync(join(String(process.env.CANTEIRO_DATA), "calls"), `${event}\n`);
const call = (name: string, args: unknown = {}) => ({
  type: "function_call",
  name,
  arguments: JSON.stringify(args),
  call_id: `call_${++serial}`,
});

globalThis.fetch = async (url, options) => {
  if (
    String(url) !== "https://api.openai.com/v1/responses" ||
    new Headers(options?.headers).get("authorization") !== "Bearer fixture-only" ||
    typeof options?.body !== "string" ||
    /bank-abc|obra@g.us|conta-obra|client@example.test|mensagem privada/.test(options.body)
  )
    throw Error("Unexpected request or unredacted identifiers");

  const body = JSON.parse(options.body);
  if (!body.stream || body.store !== false || body.model !== "fixture-model") throw Error("Unexpected model options");
  const mode = process.env.FIXTURE_SCENARIO;
  const payment = mode === "payment" || mode === "suspend";
  const reads =
    mode === "delivery"
      ? ["readMessages", "listOrders"]
      : mode === "progress"
        ? ["readMessages", "listTasks"]
        : payment
          ? ["readMovement", "readMessages", "listEligibleBills", "checkExistingPayment"]
          : ["readMessages"];
  function respond(...output: ReturnType<typeof call>[]) {
    const event = { type: "response.completed", response: { status: "completed", output } };
    return new Response(`data: ${JSON.stringify(event)}\n\n`, {
      headers: { "Content-Type": "text/event-stream" },
    });
  }

  if (body.tools.length === 1 && body.tools[0].name === "checkCapability") {
    record("probe");
    return respond(call("checkCapability"));
  }
  const results = body.input.filter((m: { type: string }) => m.type === "function_call_output");
  if (body.tools.length === 1 && body.tools[0].name === "confirmCapability")
    return respond(call("confirmCapability", { token: results[0].output }));
  if (!results.length) {
    record("read");
    if (mode === "suspend") {
      const signal = options.signal;
      if (!signal) throw Error("No signal");
      await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
      record("aborted");
      signal.throwIfAborted();
    }
    return respond(...reads.map((name) => call(name)));
  }
  if (results.length !== reads.length || (payment && !options.body.includes("B1")) || !options.body.includes("M1"))
    throw Error("Missing Pi tool results");
  record("finding");
  if (!payment) {
    const data =
      mode === "progress"
        ? { kind: "progress", task: "A1", progress: 70 }
        : mode === "delivery"
          ? { kind: "delivery", order: "O1", quantity: 20 }
          : { kind: "followup", title: "Cotar bancada de granito" };
    return respond(call("submitFinding", { finding: { ...data, reason: "Evidência da visita.", evidence: ["M1"] } }));
  }
  return respond(
    call("submitFinding", {
      finding: {
        kind: "link",
        movement: "T1",
        bill: "B1",
        evidence: ["T1", "M1"],
        reason: "Valor e contraparte conferem.",
      },
    }),
  );
};
