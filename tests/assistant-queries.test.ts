import { expect, it } from "vitest";
import { fromMessage, fromMovement } from "../src/inbox/intake.ts";
import { computations, type RequestScope } from "../src/operator/computations.ts";
import { lookups } from "../src/operator/lookups.ts";
import { fixture } from "./fixture.ts";

function selection(operation: string, ...reads: string[]) {
  const { workspace: w, project: p, today } = fixture(true);
  const scope: RequestScope = {
    w,
    p,
    today,
    refs: [],
    scheduled: false,
    goal: "Conferir registros",
    purpose: "question",
    unified: true,
    rules: Object.fromEntries(
      ["assistant." + operation, ...reads].map((section) => [section + ".read", { mode: "read" }]),
    ),
  };
  const run = (args: Record<string, unknown> = {}) => {
    const session = computations(scope, lookups(scope));
    const result = session.compute({ operation, ...args });
    const [card] = session.resolve([result.result]);
    return { result, card };
  };
  return { scope, p, w, today, run };
}

it("ranks only selected sources and rejects unauthorized searches", () => {
  const { scope, p, today, run } = selection("searchRecords", "messages", "saldo", "documents");
  const message = fromMessage(p, {
    origin: "WhatsApp",
    ref: "source-1",
    day: today,
    author: "Carla",
    text: "Conferir balcão com Carla.",
  });
  const movement = fromMovement(p, "bank-id", {
    day: today,
    direction: "out",
    amount: 120000,
    party: "Somente banco",
    memo: "Senha secreta",
  });
  p.automation = { queue: [message, movement] };
  p.files.push({ id: "file-1", name: "Balcão.pdf", size: 3, day: today, mime: "application/pdf" });
  scope.refs = [message.ref, movement.ref, "file-1"];
  const input = { query: "Balcão Saída" };
  const before = run(input);
  expect(before.result.total).toBe(3);
  expect(before.result.items).toMatchObject([{ ref: "S1" }, { ref: "S2" }, { ref: "S3" }]);
  expect(before.card.pages?.toSorted()).toEqual(["documents", "finance", "inbox"]);
  const reads = lookups(scope);
  computations(scope, reads).compute({ operation: "searchRecords", ...input });
  for (const ref of ["S1", "S2", "S3", "R1", "R2", "R3"]) expect(() => reads.resolve(ref, "source")).toThrow();
  reads.page("messages.read", 0);
  expect(reads.resolve("R1", "source")).toBe(message.ref);
  expect(before.card.lines.join(" ")).toMatch(/Conferir balcão/);
  expect(before.card.lines.join(" ")).toContain("1.200,00");
  expect(JSON.stringify(before)).not.toMatch(/Carla|Senha secreta|Somente banco|bank-id|file-1|source-1/);
  p.automation.queue?.unshift({ ...message, ref: "source-2", text: "Balcão saída oculto" });
  p.files.unshift({ ...p.files[0], id: "file-2", name: "balcão saída oculto.pdf" });
  p.site.notes[0].text = "Balcão saída oculto";
  expect(run(input)).toEqual(before);
  expect(() => run({ ...input, sections: ["diary"] })).toThrow();
  expect(() => run({ ...input, records: [{ text: "forged" }] })).toThrow();
  expect(run({ ...input, sections: ["messages"] }).result.total).toBe(1);
  scope.rules["documents.read"] = { mode: "off" };
  expect(() => run(input)).toThrow();
});

it("restricts advances to explicitly authorized projects", () => {
  const { scope, p, w, run } = selection("advances", "finance", "portfolio");
  const other = { ...structuredClone(p), id: "unrelated", name: "Other project" };
  w.projects.push(other);
  expect(run().result).toMatchObject({ scope: "current", totalCentavos: 260000, total: 1 });
  scope.refs = ["project:" + other.id];
  expect(() => run()).toThrow();
  scope.otherRules = new Map([[other.id, structuredClone(scope.rules)]]);
  const selected = run();
  expect(selected.result).toMatchObject({ scope: "selected", totalCentavos: 520000, total: 2 });
  expect(JSON.stringify(selected)).not.toMatch(/unrelated|Other project|Pinheiros/);
  const target = scope.otherRules.get(other.id);
  if (!target) throw Error("missing project");
  for (const key of ["finance.read", "portfolio.read", "assistant.advances.read"]) {
    target[key] = { mode: "off" };
    expect(() => run()).toThrow();
    target[key] = { mode: "read" };
  }
});

it("preserves integer ledger amounts and withholds margin for missing costs", () => {
  const cash = selection("cashForecast", "finance");
  expect(cash.run().result.items).toEqual([
    { incomingCentavos: 4168142 },
    { outgoingCentavos: 3686800 },
    { netCentavos: 481342 },
  ]);
  expect(() => cash.run({ days: 60 })).toThrow();
  cash.scope.rules["finance.read"] = { mode: "off" };
  expect(() => cash.run()).toThrow();
  const { p, run } = selection("financialPosition", "finance");
  const { result } = run();
  expect(result.items).toEqual(
    expect.arrayContaining([
      { actualCentavos: 4620000 },
      { paidCentavos: 4224200 },
      { receivedCentavos: 5210856 },
      { marginPercent: 28.1 },
    ]),
  );
  p.finance.proposals = [];
  p.finance.changes = [];
  p.finance.lines[0].costUnknown = true;
  const missing = run().result;
  expect(missing.items).toContainEqual({ marginPercent: null, costUnknown: true });
  expect(JSON.stringify(missing)).not.toMatch(/remainingCentavos|forecastCostCentavos/);
});

it("separates task details and progress from order, inventory and financial visibility", () => {
  const tasks = selection("progress", "schedule", "tasks");
  expect(tasks.run({ sections: ["schedule"] }).result).toMatchObject({ progress: 42, total: 0, partial: true });
  const result = tasks.run({ sections: ["tasks"] }).result;
  expect(result).not.toHaveProperty("progress");
  expect(result.items).toContainEqual(expect.objectContaining({ name: "Testar estanqueidade da rede", progress: 50 }));
  expect(JSON.stringify(result)).not.toContain(tasks.p.planning.workers[0].name);
  const materials = selection("materials", "materials", "orders");
  const combined = materials.run();
  expect(combined.result.items).toContainEqual(
    expect.objectContaining({ name: "Argamassa AC III", quantity: 120, received: 120 }),
  );
  expect(JSON.stringify(combined)).not.toMatch(/unitCost|supplierId|quoteId/);
  expect(JSON.stringify(materials.run({ sections: ["materials"] }))).not.toMatch(/expected|received|pedido/);
  materials.scope.rules["orders.read"] = { mode: "off" };
  expect(() => materials.run({ sections: ["orders"] })).toThrow();
});

it("limits alerts to allowed categories without leaking workers or private contacts", () => {
  const { p, today, scope, run } = selection("alerts", "issues", "orders");
  p.site.issues.push({
    id: "hidden",
    day: today,
    title: "Reparar janela",
    detail: "Corrigir",
    owner: "Sensitive",
    due: today,
    resolved: "",
    resolution: "",
    aftercare: false,
    files: [],
  });
  const b = run({ sections: ["issues"] });
  expect(JSON.stringify(b)).toContain("Reparar janela");
  expect(JSON.stringify(b)).not.toMatch(/Sensitive|Recebimento|Porcelanato|hidden/);
  expect(run({ sections: ["orders"] }).card.lines.join(" ")).toMatch(/Entrega atrasada/);
  expect(() => run({ sections: ["finance"] })).toThrow();
  for (const permission of ["finance.read", "bills.read", "budget.read", "changes.read"])
    scope.rules[permission] = { mode: "read" };
  expect(run({ sections: ["finance"] }).card.lines.join(" ")).toContain("Recebimento em atraso");
});
