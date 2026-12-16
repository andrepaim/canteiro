// Private Playwright fixture. Use only references obtained through Pi lookups.
let turn = 0;
globalThis.fetch = async (url, options) => {
  if (
    String(url) !== "https://api.openai.com/v1/responses" ||
    typeof options?.body !== "string" ||
    new Headers(options.headers).get("authorization") !== "Bearer fixture-only"
  )
    throw Error("Unexpected endpoint");
  const body = JSON.parse(options.body);
  const formats = JSON.parse(body.input[0].content).formatos;
  if (
    !body.stream ||
    body.store !== false ||
    body.model !== "fixture-model" ||
    Object.keys(formats).join() !== "reconcile.in" ||
    /bank-abc|conta-obra|client@example.test/.test(options.body)
  )
    throw Error("Unexpected permissions or source disclosure");
  const respond = (name: string, args: object) => {
    const output = [{ type: "function_call", name, arguments: JSON.stringify(args), call_id: `settlement_${++turn}` }];
    return new Response(
      `data: ${JSON.stringify({ type: "response.completed", response: { status: "completed", output } })}\n\n`,
      { headers: { "Content-Type": "text/event-stream" } },
    );
  };
  const results = body.input.filter((item: { type: string }) => item.type === "function_call_output");
  if (!results.length) return respond("consult", { key: "saldo.read" });
  if (results.length === 1) return respond("consult", { key: "bills.read" });
  const bank = JSON.parse(results[0].output).items[0];
  const account = JSON.parse(results[1].output).items.find(
    (a: { open: number; direction: string }) => a.open === bank.amount && a.direction === bank.direction,
  );
  if (!account || bank.amount !== 15000 || bank.direction !== "in") throw Error("Expected matching account");
  return respond("submitFinding", {
    finding: {
      answer: "Confira a entrada selecionada.",
      operations: [
        {
          key: "reconcile.in",
          data: { id: bank.id, parts: [{ targetId: account.id, amount: bank.amount }] },
          evidence: [bank.ref],
        },
      ],
    },
  });
};

export {};
