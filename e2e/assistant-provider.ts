// Scripted Responses endpoint for isolated Playwright servers. Always exercise
// the real Pi adapter, never relay the synthetic requests to an external service.
import { appendFileSync } from "node:fs";
import { join } from "node:path";

let serial = 0;
globalThis.fetch = async (url, options) => {
  if (
    String(url) !== "https://api.openai.com/v1/responses" ||
    new Headers(options?.headers).get("authorization") !== "Bearer fixture-only" ||
    typeof options?.body !== "string"
  )
    throw Error("Unexpected request");
  const raw = options.body;
  const body = JSON.parse(raw);
  const mode = process.env.FIXTURE_SCENARIO;
  const log = (event: string) => appendFileSync(join(String(process.env.CANTEIRO_DATA), "calls"), `${event}\n`);
  if (body.store !== false || body.model !== "fixture-model" || /client@example.test|Segredo do vizinho/.test(raw))
    throw Error("Invalid scope");
  if (body.text?.format?.name === "canteiro_consulta") {
    log("cited");
    const { sources } = JSON.parse(body.input[0].content[0].text);
    if (
      mode !== "conventional" ||
      sources.length !== 1 ||
      !sources[0].text.includes("Chapisco") ||
      raw.includes("Guindaste")
    )
      throw Error("Invalid source selection");
    const text = JSON.stringify({ claims: [{ claim: "Chapisco em andamento", refs: [1] }], gap: "" });
    return Response.json({
      status: "completed",
      output: [{ type: "message", content: [{ type: "output_text", text }] }],
    });
  }
  const reply = (name: string, args: object) => {
    const output = [{ type: "function_call", name, arguments: JSON.stringify(args), call_id: `call_${++serial}` }];
    return new Response(
      `data: ${JSON.stringify({ type: "response.completed", response: { status: "completed", output } })}\n\n`,
      { headers: { "Content-Type": "text/event-stream" } },
    );
  };
  const prompt = JSON.parse(body.input[0].content);
  const results = body.input.filter((item: { type: string }) => item.type === "function_call_output");
  if (mode === "compare") {
    if (!results.length) {
      if (raw.includes("Guindaste") || raw.includes("125000")) throw Error("Unexpected previous answer");
      log("due");
      return reply("compute", { operation: "due", through: "friday" });
    }
    if (results.length === 1) {
      log("cashForecast");
      return reply("compute", { operation: "cashForecast" });
    }
    log("finding");
    return reply("submitFinding", {
      finding: {
        answer: "O aluguel do guindaste já está incluído nas saídas previstas.",
        results: ["r1", "r2"],
        operations: [],
      },
    });
  }
  if (mode === "editors") {
    const operation = prompt.goal.split(" ")[0];
    if (operation === "delayPreview") {
      if (!results.length) return reply("consult", { key: "tasks.read" });
      if (results.length === 1) {
        const task = JSON.parse(results[0].output).items[0];
        const end = new Date(Date.parse(prompt.today) + 2 * 86400000).toISOString().slice(0, 10);
        return reply("compute", { operation, taskId: task.id, end });
      }
    }
    if (!results.length) return reply("compute", { operation });
  }
  if (mode === "scheduled" && !results.length) {
    log("source");
    return reply("consult", { key: "messages.read" });
  }
  if (mode === "scheduled" && raw.includes("Guindaste")) throw Error("Unauthorized bill");
  if (!results.length || (mode === "scheduled" && results.length === 1)) {
    if (mode === "scheduled" && !raw.includes("Elétrica ficou em 70%")) throw Error("Missing source");
    log("compute");
    if (!body.stream || !body.tools.some((tool: { name: string }) => tool.name === "compute"))
      throw Error("Computation missing");
    if (mode === "offline") return new Response("", { status: 503 });
    return reply("compute", mode === "plan" ? { operation: "draftPlan" } : { operation: "due", through: "friday" });
  }
  const calculation = JSON.parse(results.at(-1).output);
  if (mode === "due") {
    // Only the second request is allowed to read the open bill. The submitted
    // question never contains the local answer, even when resumed.
    log(raw.includes("Guindaste") || raw.includes("125000") ? "with-bill" : "without-bill");
  } else log("finding");
  return reply("submitFinding", {
    finding: {
      answer: "Confira a simulação.",
      results: [calculation.result],
      operations:
        mode === "forged" || mode === "action"
          ? [
              {
                key: "diary.private",
                data: { day: prompt.today, text: "Inspeção agendada", published: false },
                evidence: [],
              },
            ]
          : [],
    },
  });
};
