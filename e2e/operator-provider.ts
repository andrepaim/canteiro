// Fixture-only Pi responses for the private server. Network access is never delegated.
let serial = 0;
globalThis.fetch = async (url, options) => {
  if (
    String(url) !== "https://api.openai.com/v1/responses" ||
    typeof options?.body !== "string" ||
    new Headers(options.headers).get("authorization") !== "Bearer fixture-only"
  )
    throw Error("Unexpected provider");
  const body = JSON.parse(options.body);
  if (
    body.store !== false ||
    !body.stream ||
    body.model !== "fixture-model" ||
    options.body.includes("client@example.test")
  )
    throw Error("Invalid scope");
  const respond = (name: string, args: object) => {
    const output = [{ type: "function_call", name, arguments: JSON.stringify(args), call_id: `call_${++serial}` }];
    return new Response(
      `data: ${JSON.stringify({ type: "response.completed", response: { status: "completed", output } })}\n\n`,
      { headers: { "Content-Type": "text/event-stream" } },
    );
  };
  const result = body.input.find((item: { type: string }) => item.type === "function_call_output");
  const prompt = JSON.parse(body.input[0].content);
  if (!result)
    return respond("consult", {
      key: prompt.formatos["contract.draft"] ? "documents.read" : prompt.selected ? "messages.read" : "context",
    });
  const data = JSON.parse(result.output);
  const message = data.items?.[0];
  if (message?.mime === "application/pdf") {
    if (options.body.includes("Demolição") || options.body.includes("Instalações")) throw Error("PDF text disclosed");
    return respond("submitFinding", {
      finding: {
        answer: "Confira as etapas antes de aplicar.",
        operations: [
          {
            key: message.draft ? "contract.apply" : "contract.draft",
            data: { fileId: message.id },
            evidence: [message.ref],
          },
        ],
      },
    });
  }
  return respond("submitFinding", {
    finding: {
      answer: "Confira o texto do diário.",
      operations: [
        {
          key: "diary.private",
          data: { day: message?.day ?? data.today, text: message?.text ?? "Pintura iniciada", published: false },
          evidence: message ? [message.ref] : [],
        },
      ],
    },
  });
};
