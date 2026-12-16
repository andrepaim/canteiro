import { expect, it } from "vitest";
import { inputLimit, provider } from "../src/agent/providers.ts";
import { fromMessage } from "../src/inbox/intake.ts";
import { type RequestScope, rehydrate } from "../src/operator/computations.ts";
import { operatorTask } from "../src/operator/model.ts";
import { capabilities } from "../src/operator/registry.ts";
import { fixture } from "./fixture.ts";

function setup(): RequestScope {
  const { workspace: w, project: p, today } = fixture(true);
  return {
    p,
    w,
    today,
    refs: [],
    scheduled: false,
    goal: "O que vence até sexta?",
    unified: true,
    purpose: "question",
    binding: "current",
    rules: { "tasks.read": { mode: "read" }, "assistant.due.read": { mode: "read" } },
  };
}
const tools = (s: RequestScope) => {
  const { task, result } = operatorTask(s);
  const tool = (name: string) => task.tools.find((t) => t.name === name);
  const call = (name: string, args: object) => tool(name)?.execute(args);
  const submit = (results: string[]) =>
    call("submitFinding", { finding: { answer: "Paguei R$ 9.999,00.", operations: [], results } });
  return { task, tool, call, result, submit };
};

it("binds computed answers to this run and refuses invented results", () => {
  const s = setup(),
    { call, result, submit } = tools(s);
  const input = { operation: "due", through: "friday" };
  expect(() => submit(["r1"])).toThrow();
  expect(() => call("compute", { ...input, through: "Friday" })).toThrow();
  expect(() => call("compute", { ...input, projectId: s.p.id })).toThrow();
  expect(() => call("compute", { ...input, sections: ["bills"] })).toThrow();
  expect(() => call("compute", { ...input, offset: 100000 })).toThrow();
  expect(call("compute", input)).toMatchObject({ result: "r1", sections: ["tasks"], partial: true });
  expect(() => submit(["r1", "r1"])).toThrow();
  expect(() => submit(["r2"])).toThrow();
  submit(["r1"]);
  expect(result().answer).not.toContain("9.999");
  const recipe = result().recipe;
  if (!recipe) throw Error("No recipe");
  expect(rehydrate(s, recipe)[0]).toMatchObject({ operation: "due", partial: true, asOf: s.today });
  expect(() => rehydrate({ ...s, binding: "changed" }, recipe)).toThrow();
  expect(() => rehydrate({ ...s, today: "2026-04-22" }, recipe)).toThrow();
  const mismatch = tools(s);
  mismatch.call("compute", { operation: "due", through: "today" });
  mismatch.submit(["r1"]);
  expect(mismatch.result().answer).toContain("Não foi possível confirmar");
  expect(mismatch.result().recipe).toBeUndefined();
  const matching = tools(s);
  matching.call("compute", input);
  const answer = "Só foi possível consultar as tarefas.";
  matching.call("submitFinding", { finding: { answer, operations: [], results: ["r1"] } });
  expect(matching.result().answer).toBe(answer);
});

it("keeps question turns read only even with write grants", () => {
  const s = setup();
  s.rules["diary.private"] = { mode: "review" };
  const { task, call } = tools(s);
  expect(JSON.stringify(task)).not.toContain("diary.private");
  for (const key of ["diary.private", "ai.plan", "contract.apply", "contract.accept"])
    expect(() =>
      call("submitFinding", { finding: { answer: "ok", operations: [{ key, data: {}, evidence: [] }] } }),
    ).toThrow();
  expect(JSON.stringify(tools({ ...s, purpose: "action" }).task)).toContain("diary.private");
  expect(tools({ ...s, unified: false }).tool("compute")).toBeUndefined();
  delete s.rules["tasks.read"];
  expect(tools(s).tool("compute")).toBeUndefined();
});

it("requires explicit scheduled source and section grants", () => {
  const s = setup();
  s.scheduled = true;
  s.p.automation = {
    queue: [
      fromMessage(s.p, {
        ref: "message",
        origin: "WhatsApp",
        text: "Confira a entrega",
        day: s.today,
        author: "Equipe",
      }),
    ],
  };
  for (const rule of Object.values(s.rules)) rule.scheduled = true;
  expect(tools(s).tool("compute")).toBeUndefined();
  s.refs = ["message"];
  expect(() => tools(s)).toThrow();
  s.rules["messages.read"] = { mode: "read", scheduled: true };
  const input = { operation: "due", through: "today" };
  const run = tools(s);
  expect(() => run.call("compute", input)).toThrow();
  run.call("consult", { key: "messages.read" });
  expect(run.call("compute", input)).toMatchObject({ result: "r1" });
  delete s.rules["tasks.read"].scheduled;
  expect(tools(s).tool("compute")).toBeUndefined();
  s.rules["tasks.read"].scheduled = true;
  delete s.rules["assistant.due.read"].scheduled;
  expect(tools(s).tool("compute")).toBeUndefined();
});

it("fits the complete tool catalog within the provider budget", async () => {
  const s = setup();
  for (const c of capabilities) {
    if (c.level === "read") s.rules[c.key] = { mode: "read" };
    if (c.level === "review" || c.level === "auto") s.rules[c.key] = { mode: "review" };
  }
  const target = { ...structuredClone(s.p), id: "independent" };
  s.w.projects.push(target);
  s.refs = ["project:" + target.id];
  s.otherRules = new Map([[target.id, s.rules]]);
  const { task, tool } = tools({ ...s, purpose: "action" });
  const schema = JSON.stringify(tool("compute")?.parameters);
  for (const cap of capabilities) if (cap.calculation) expect(schema).toContain('"' + cap.calculation.operation + '"');
  let size = 0;
  const client = provider(() => ({
    model: "fixture",
    key: "fixture",
    fetcher: async (_, init) => {
      size = Buffer.byteLength(String(init?.body));
      const output = [{ type: "function_call", call_id: "run1", name: "consult", arguments: '{"key":"context"}' }];
      return new Response(
        "data: " + JSON.stringify({ type: "response.completed", response: { status: "completed", output } }) + "\n\n",
      );
    },
  }));
  await client.request(
    { instructions: task.instructions, input: [{ role: "user", content: task.prompt }], tools: task.tools },
    new AbortController().signal,
    () => {},
  );
  expect(size).toBeGreaterThan(0);
  expect(size + 3800).toBeLessThan(inputLimit);
});
