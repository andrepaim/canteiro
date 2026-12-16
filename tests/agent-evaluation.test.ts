import { expect, it } from "vitest";
import { provider } from "../src/agent/providers.ts";
import { investigate } from "../src/agent/runtime/pi.ts";
import { prepare } from "../src/agent/tools.ts";
import { fromMessage, fromMovement } from "../src/inbox/intake.ts";
import type { Candidate } from "../src/inbox/schema.ts";
import { analyze } from "../src/intelligence/analyze.ts";
import { fixture } from "./fixture.ts";

// Fixture replay measures local guardrails, not model quality. The scripted
// provider consistently picks the first eligible bill, even when that is unsafe.
// Both model paths see the same records and make the same scripted choice.
const examples = [
  { id: "direct", bills: 1, text: "Paguei o sinal.", expected: "part:kitchen" },
  { id: "tie resolved", bills: 2, text: "Paguei o sinal da cozinha.", expected: "part:kitchen" },
  { id: "ambiguous", bills: 2, text: "Paguei o sinal.", expected: null },
  { id: "no bill", bills: 0, text: "Paguei o sinal.", expected: null },
  { id: "other payer", bills: 1, text: "Paguei o sinal.", expected: null },
  { id: "partial", bills: 1, text: "Paguei parte do sinal.", expected: null },
  { id: "contradiction", bills: 2, text: "Paguei o sinal da cozinha e da sala.", expected: null },
  { id: "correction", bills: 1, text: "Desconsidere o pagamento anterior.", expected: null },
];
function target(c?: Candidate) {
  return c?.suggestion.kind === "payment" ? (c.suggestion.targetId ?? null) : null;
}

function score(links: (string | null)[]) {
  const available = examples.filter((example) => example.expected).length;
  const correct = links.filter((actual, i) => actual && actual === examples[i].expected).length;
  const proposed = links.filter(Boolean).length;
  return {
    available,
    correct,
    proposed,
    wrong: proposed - correct,
    missed: available - correct,
    abstentions: examples.length - proposed,
  };
}

it("compara as proteções da regra local, da triagem e do Pi nos mesmos casos rotulados", async () => {
  const local = [],
    structured = [],
    agent = [];

  for (const { id, bills, text, expected } of examples) {
    const { project: p, today, now } = fixture();
    const milestone = { id: "kitchen", name: "Sinal da cozinha", due: today, amount: id === "partial" ? 50000 : 30000 };
    if (bills) p.finance.milestones.push(milestone);
    if (bills === 2) p.finance.milestones.push({ ...milestone, id: "room", name: "Sinal da sala" });
    const movement = fromMovement(p, "fixture", {
      day: today,
      amount: 30000,
      direction: "in",
      party: id === "other payer" ? "Outra Pessoa" : p.client,
      memo: "PIX",
    });
    const message = fromMessage(p, {
      origin: "WhatsApp",
      day: today,
      author: p.client,
      source: { thread: "fixture", at: now, owner: false },
      text,
      ref: "msg",
    });
    const items = [movement, message];
    const baseline = structuredClone({ p, items });
    local.push(target(movement));
    const row = {
      row: "R1",
      proposal: bills ? { kind: "link", target: "C1" } : { kind: "keep" },
      uncertain: false,
      rationale: "Primeira opção",
      related: "R2",
      supporting: [],
    };
    const options = {
      key: "fixture",
      model: "fixture",
      fetcher: async () =>
        Response.json({
          status: "completed",
          output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ rows: [row] }) }] }],
        }),
    };
    const [analyzed] = await analyze(p, today, items, options, "triage");
    structured.push(target(analyzed));
    const task = prepare(p, "payment", items, today);
    const finding = {
      kind: bills ? "link" : "no_match",
      ...(bills ? { bill: "B1" } : {}),
      movement: "T1",
      evidence: ["T1", "M1"],
      reason: "Primeira opção",
    };
    let read = false;
    const source = provider(() => ({
      ...options,
      fetcher: async () => {
        const names = read
          ? ["submitFinding"]
          : ["readMovement", "readMessages", "listEligibleBills", "checkExistingPayment"];
        const output = names.map((name) => ({
          name,
          type: "function_call",
          call_id: name,
          arguments: JSON.stringify(read ? { finding } : {}),
        }));
        read = true;
        const event = { type: "response.completed", response: { status: "completed", output } };
        return new Response(`data: ${JSON.stringify(event)}\n\n`);
      },
    }));
    const usage = { calls: 0, tools: 0, input: 0, output: 0 };
    const raw = await investigate(source, task, new AbortController().signal, () => {}, usage);
    expect(usage).toMatchObject({ calls: 2, tools: 5 });
    const result = target(task.validate(raw).candidate);
    expect(result, id).toBe(expected);
    agent.push(result);
    expect({ p, items }).toEqual(baseline);
  }
  expect(score(local)).toEqual({ available: 2, correct: 1, proposed: 2, wrong: 1, missed: 1, abstentions: 6 });
  expect(score(structured)).toEqual({ available: 2, correct: 2, proposed: 7, wrong: 5, missed: 0, abstentions: 1 });
  expect(score(agent)).toEqual({ available: 2, correct: 2, proposed: 2, wrong: 0, missed: 0, abstentions: 6 });
});
