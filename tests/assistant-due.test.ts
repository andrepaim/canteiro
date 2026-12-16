import { expect, it } from "vitest";
import { billSchema, paymentSchema } from "../src/finance/contracts.ts";
import { dueComputation } from "../src/operator/dueComputation.ts";
import { lookups } from "../src/operator/lookups.ts";
import type { Rules } from "../src/operator/registry.ts";
import { task } from "../src/planning/rules.ts";
import { fixture } from "./fixture.ts";

function deadlines() {
  const { project: p, workspace: w, now } = fixture();
  const today = "2026-09-02";
  for (const [id, name, end, progress] of [
    ["a1", "Fiação", "2026-08-31", 10],
    ["a2", "Portas", "2026-09-04", 75],
    ["a3", "Pintura", "2026-09-05", 0],
    ["a4", "Limpeza", "2026-09-01", 100],
  ] as const)
    p.planning.tasks.push({ ...task.parse({ name, start: end, end, phaseId: "p1", progress }), id });
  for (const [id, name, amount, paid] of [
    ["b1", "Frete especial", 150000, 25000],
    ["b2", "Conta quitada", 80000, 80000],
  ] as const) {
    const party = "Loja particular";
    p.finance.bills.push({ ...billSchema.parse({ name, party, due: "2026-09-04", amount }), id });
    p.finance.payments.push({
      ...paymentSchema.parse({ party, day: today, targetId: "cost:" + id, amount: paid, direction: "out" }),
      id: "tx" + id,
      sourceId: "",
      created: now,
    });
  }
  const run = (...sections: string[]) => {
    const rules: Rules = Object.fromEntries(sections.map((s) => [s + ".read", { mode: "read" }]));
    const scope = { p, w, today, rules, refs: [], scheduled: false, goal: "O que vence até sexta?" };
    const reads = lookups(scope);
    return dueComputation.run(
      { scope, sections, reads, targets: [], enabled: (key) => reads.keys.includes(key) },
      { through: "friday" },
    );
  };
  return { run, p, w };
}

it("scopes Friday deadlines to the permitted open tasks and outstanding balances", () => {
  const { run, w } = deadlines();
  const before = structuredClone(w);
  const result = run("tasks", "bills");
  expect(result.summary).toMatchObject({ through: "2026-09-04", complete: true });
  expect(result.rows.map((row) => row.facts)).toEqual([
    { section: "tasks", name: "Fiação", due: "2026-08-31", progress: 10 },
    { section: "tasks", name: "Portas", due: "2026-09-04", progress: 75 },
    { section: "bills", name: "Frete especial", due: "2026-09-04", direction: "out", openCentavos: 125000 },
  ]);
  expect(result.rows[2].line).toContain("1.250,00");
  expect(w).toEqual(before);
});

it("keeps hidden accounts and omitted sections out of deadline results", () => {
  const { run, p } = deadlines();
  const bills = run("bills");
  expect(bills.title).toContain("Somente contas");
  expect(JSON.stringify(bills)).not.toContain("Portas");
  const tasks = run("tasks");
  expect(tasks.title).toContain("Somente tarefas");
  expect(tasks.summary).toMatchObject({ complete: false });
  expect(JSON.stringify(tasks)).not.toMatch(/Frete|125000|bills/);
  p.finance.bills = [];
  p.finance.payments = [];
  expect(run("tasks")).toEqual(tasks);
  expect(run("bills").rows).toEqual([]);
  expect(dueComputation.schema.safeParse({ through: "friday", projectId: "x" }).success).toBe(false);
});
