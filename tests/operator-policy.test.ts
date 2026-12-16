import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { blankRules } from "../src/automation/model.ts";
import { createWorkspace } from "../src/domain/workspace.ts";
import { lineSchema, quoteHeader } from "../src/finance/contracts.ts";
import type { Candidate } from "../src/inbox/schema.ts";
import { evaluate, resolveKey } from "../src/operator/policy.ts";
import {
  capabilities,
  effectiveRules,
  type Operation,
  permission,
  type Rules,
  validateRule,
} from "../src/operator/registry.ts";
import { task, worker } from "../src/planning/rules.ts";

const today = "2026-09-01";
function setup() {
  const w = createWorkspace(today, () => "p", false, true);
  const p = w.projects[0];
  p.connections = {
    account: { id: "account", name: "Banco" },
    chats: [{ id: "dm", name: "Loja", person: "supplier:s", kind: "dm" }],
  };
  const message: Candidate = {
    origin: "WhatsApp",
    ref: "wa",
    text: "Pintura 20%",
    day: today,
    author: "Loja",
    source: { thread: createHash("sha256").update("dm").digest("hex"), owner: false, at: `${today}T00:00:00.000Z` },
    suggestion: { kind: "issue", title: "Loja", detail: "Pintura" },
  };
  const bank: Candidate = {
    origin: "Saldo",
    ref: "tx",
    text: "PIX",
    day: today,
    author: "Loja",
    suggestion: {
      kind: "payment",
      direction: "out",
      day: today,
      amount: 1200,
      party: "Loja",
      memo: "PIX",
      sourceId: "tx",
    },
  };
  p.automation = { rules: { ...blankRules(w), account: "account", chats: ["dm"] }, queue: [message, bank] };
  p.planning.phases = [{ id: "phase", name: "Obra", start: today, end: "2026-09-25" }];
  p.planning.tasks = [
    { ...task.parse({ name: "Pintura", phaseId: "phase", start: today, end: "2026-09-04" }), id: "t" },
  ];
  p.planning.workers = [
    {
      ...worker.parse({
        name: "Pedro",
        kind: "Equipe",
        unit: "dia",
        quantity: 3,
        basis: "Diária",
        role: "Pintor",
        rate: 1000,
        due: today,
      }),
      id: "worker",
      logs: [],
    },
  ];
  p.planning.suppliers = [{ name: "Loja", id: "s", contact: "11" }];
  const quote = { id: "q", supplierId: "s", requested: today, unitCost: 100, expected: today };
  p.planning.materials = [
    {
      id: "m",
      name: "Cimento",
      quantity: 5,
      unitCost: 100,
      unit: "saco",
      phaseId: "",
      reimbursable: false,
      movements: [],
      quotes: [quote],
      order: { quoteId: "q", expected: today, day: today, due: today, unitCost: 100 },
    },
  ];
  p.finance.bills = [
    {
      id: "bill",
      amount: 1200,
      party: "Loja",
      name: "Cubas",
      due: today,
      incurred: false,
      phaseId: "",
      fileId: "",
      reimbursable: false,
    },
  ];
  p.finance.proposals = [
    {
      header: quoteHeader(p, w.business),
      created: today,
      version: 1,
      status: "Aprovada",
      due: today,
      terms: "",
      lines: [
        {
          ...lineSchema.parse({
            name: "Obra",
            mode: "fixed",
            quantity: 1,
            unit: "un",
            unitCost: 3000,
            unitPrice: 12000,
            source: "",
          }),
          id: "line",
        },
      ],
    },
  ];
  p.files = [
    {
      id: "doc",
      day: today,
      size: 200,
      mime: "application/pdf",
      hash: "123",
      name: "nota.pdf",
      intake: {
        hash: "123",
        original: "nota.pdf",
        authors: [],
        refs: [],
        saved: today,
        version: 1,
        category: "Nota fiscal",
        party: "Loja",
        amount: 49999,
        description: "Tintas 01/09/2026",
      },
    },
  ];
  const rules: Rules = {};
  for (const cap of capabilities) {
    if (cap.level === "read") rules[cap.key] = { mode: "read", scheduled: true };
    if (cap.level === "auto")
      rules[cap.key] = {
        mode: "auto",
        scheduled: true,
        dailyLimit: 2,
        ...(cap.fields.includes("amountLimit") ? { amountLimit: 50000, dailyAmount: 60000 } : {}),
        ...(cap.fields.includes("maxQuantity") ? { maxQuantity: cap.key === "work.day" ? 1 : 100 } : {}),
      };
  }
  const op = (key: string, data: Operation["data"], ref = "wa"): Operation => ({ key, data, evidence: [ref] });
  if (!p.files[0].intake || !message.source || bank.suggestion.kind !== "payment") throw Error();
  const proof = p.files[0].intake;
  function example(key: string): Operation {
    switch (key) {
      case "reconcile.in":
      case "reconcile.out": {
        const incoming = key === "reconcile.in";
        if (incoming)
          bank.suggestion = {
            kind: "payment",
            direction: "in",
            day: today,
            party: p.client,
            amount: 12000,
            sourceId: "tx",
            memo: "PIX",
          };
        return op(
          key,
          { id: "tx", parts: [{ targetId: incoming ? "contract" : "cost:bill", amount: incoming ? 12000 : 1200 }] },
          "tx",
        );
      }
      case "contract.draft":
      case "plan.draft":
        return op(key, { fileId: "doc", pages: 3 }, "doc");
      case "expense.create":
        return op(key, { name: "Tintas", party: "Loja", due: today, amount: 49999, fileId: "doc" }, "doc");
      case "invoice.link":
        proof.amount = 1200;
        return op(key, { fileId: "doc", targetId: "cost:bill" }, "doc");
      case "warranty.create":
        proof.category = "Garantia";
        return op(key, { provider: "Loja", title: "Tintas", until: today, files: ["doc"], published: false }, "doc");
      case "amendment.draft":
        proof.category = "Contrato";
        proof.description = "Tintas +3 dias sem custo";
        return op(key, { title: "Tintas", fileId: "doc", days: 3, price: 49999, cost: 0 }, "doc");
      case "delivery.partial":
      case "delivery.full": {
        const quantity = key === "delivery.full" ? 5 : 2;
        message.text = `Entreguei ${quantity} sacos`;
        return op(key, { kind: "Recebimento", materialId: "m", quantity, day: today });
      }
      case "file.archive":
        if (message.source) message.source.media = "document";
        return op(key, { ref: "wa", category: "Projeto", size: 2048 });
      case "quote.record":
        p.planning.materials[0].order = null;
        p.planning.materials[0].quotes[0].unitCost = null;
        message.text = "Cimento R$ 1,00 por saco, entrega 01/09/2026";
        return op(key, { materialId: "m", quoteId: "q", expected: today, unitCost: 100 });
      case "issue.create":
        message.text = "Problema vazamento";
        return op(key, { title: "Vazamento", detail: message.text });
      case "task.progress.increase":
        return op(key, { taskId: "t", progress: 20 });
      case "task.delay":
        message.text = "Atrasou a pintura até 06/09/2026";
        return op(key, { taskId: "t", end: "2026-09-06" });
      case "diary.private":
        return op(key, { text: message.text, day: today, published: false });
      case "followup.create":
      case "reminder.create":
        message.text = "Confirmar tintas 01/09/2026";
        return op(key, {
          kind: "followup",
          title: "Confirmar tintas",
          detail: message.text,
          category: "Providência",
          due: key === "reminder.create" ? today : "",
        });
    }
    if (message.source) message.source.owner = true;
    switch (key) {
      case "task.create":
        message.text = "Obra elétrica de 01/09/2026 até 03/09/2026";
        return op(key, { name: "Elétrica", start: today, end: "2026-09-03", phaseId: "phase" });
      case "task.update":
        message.text = "Obra pintura de 01/09/2026 até 03/09/2026";
        return op(key, { ...p.planning.tasks[0], end: "2026-09-03" });
      case "supplier.create":
        message.text = "Fornecedor Nova Loja 123456";
        return op(key, { name: "Nova Loja", contact: "123456" });
      case "work.day":
        message.text = "Pedro 1 diária em 01/09/2026";
        return op(key, { workerId: "worker", day: today, quantity: 1 });
      case "material.create":
        message.text = "Tinta 3 baldes a R$ 10,00";
        return op(key, { name: "Tinta", quantity: 3, unit: "balde", unitCost: 1000 });
      case "worker.create":
        message.text = "Paulo pintor equipe 1 diária de R$ 10,00 em 01/09/2026";
        return op(key, {
          name: "Paulo",
          role: "Pintor",
          kind: "Equipe",
          quantity: 1,
          unit: "dia",
          basis: "Diária",
          rate: 1000,
          due: today,
        });
      default:
        throw Error(key);
    }
  }
  const decide = (a: Operation, count = 0, value = 0) =>
    evaluate(w, p, a, rules, today, true, { count, amount: value }).decision;
  return { p, rules, example, decide, proof, message };
}
const automatic = capabilities.filter((c) => c.level === "auto").map((c) => c.key);
it.each(automatic)("decide %s com regra, prova, limite e revogação", (key) => {
  const { rules, example, decide } = setup();
  const op = example(key);
  expect(decide(op)).toBe("auto");
  expect(decide({ ...op, evidence: [] })).toBe("review");
  expect(decide(op, 2)).toBe("review");
  rules[key] = { mode: "review", scheduled: true };
  expect(decide(op)).toBe("review");
  rules[key].scheduled = false;
  expect(decide(op)).toBe("deny");
  rules[key].mode = "off";
  expect(decide(op)).toBe("deny");
});

it("covers every page, owner command and automatic permission in the published matrix", () => {
  expect(automatic).toHaveLength(24);
  // Stryker excludes the documentation when copying its sandbox.
  if (existsSync("docs/operator-permissions.md")) {
    const inventory = readFileSync("docs/operator-permissions.md", "utf8");
    const registered = [...inventory.matchAll(/^\| `([a-z.]+)` \|/gm)].map((m) => m[1]);
    expect(automatic.sort()).toEqual(registered.sort());
  }
  expect(new Set(capabilities.map((c) => c.key)).size).toBe(capabilities.length);
  const pages = [...readFileSync("src/ui/Owner.tsx", "utf8").matchAll(/^ {2}(\w+): \["/gm)].map((m) => m[1]);
  expect(new Set(capabilities.map((c) => c.page))).toEqual(new Set(pages));
  const files = [
    "domain/workspace",
    "planning/calendar",
    "planning/resources",
    "automation/model",
    "finance/model",
    "connections/model",
    "inbox/model",
    "site/model",
  ];
  const commands = files.flatMap((name) =>
    Array.from(
      readFileSync(`src/${name}.ts`, "utf8").matchAll(
        /(?:case |type === )"((?:ai|workspace|plan|finance|automation|connection|site|project)\.[\w.]+)"/g,
      ),
      (m) => m[1],
    ),
  );
  expect(new Set(capabilities.flatMap((c) => (c.command ? [c.command] : [])))).toEqual(new Set(commands));
});
it("refuses authority escalation, missing limits, expired or missing reads and unknown keys", () => {
  const { rules } = setup();
  for (const key of [
    "finance.approve",
    "connection.bind",
    "site.handover",
    "finance.payment",
    "expense.create",
    "site.publish",
    "settings.read",
    "unrelated",
  ])
    expect(() => validateRule(key, { mode: "auto" })).toThrow();
  expect(() => validateRule("site.publish", { mode: "review", amountLimit: 100 })).toThrow();
  rules["documents.read"].expires = "2026-08-31";
  expect(permission("expense.create", rules, today)).toBe("off");
  expect(permission("toString", rules, today)).toBe("off");
});
it("checks exclusive centavo threshold, exact invoice, daily budget and party filter", () => {
  const { rules, example, decide, proof } = setup();
  const op = example("expense.create");
  expect(decide(op, 1, 10001)).toBe("auto");
  expect(decide(op, 1, 10002)).toBe("review");
  rules[op.key].filters = ["Outro"];
  expect(decide(op)).toBe("review");
  rules[op.key].filters = ["Loja"];
  op.data.amount = 4000;
  expect(decide(op)).toBe("review");
  proof.amount = 50000;
  op.data.amount = 50000;
  expect(decide(op)).toBe("review");
});
it("rejects corrections, substituted command variants, split effects and hidden bindings", () => {
  const { p, example, decide, message } = setup();
  const op = example("delivery.full");
  message.text = "Não entreguei 5 sacos";
  expect(decide(op)).toBe("review");
  expect(decide({ ...op, key: "delivery.partial" })).toBe("deny");
  expect(resolveKey("plan.supplier.save", { whatsapp: {} }, p)).toBeUndefined();
  expect(resolveKey("site.note", { published: true }, p)).toBeUndefined();
  expect(resolveKey("plan.task.save", { ...p.planning.tasks[0], progress: 95 }, p)).toBeUndefined();
  expect(resolveKey("plan.task.save", { ...p.planning.tasks[0], workerId: "worker", name: "Novo" }, p)).toBeUndefined();
});
it("routes conflicting documents, duplicate expenses and unverifiable providers to review", () => {
  const { p, example, proof, decide } = setup();
  const bill = example("expense.create");
  p.finance.bills[0].name = "Tintas";
  expect(decide(bill)).toBe("review");
  p.finance.bills = [];
  proof.description = "Tintas 01/09/2026 - data incerta";
  expect(decide(bill)).toBe("review");
  proof.description = "Tintas 01/09/2026";
  const warranty = example("warranty.create");
  expect(decide({ ...warranty, data: { ...warranty.data, provider: "Loja diferente" } })).toBe("review");
  expect(decide({ ...warranty, data: { ...warranty.data, published: true } })).toBe("deny");
});
it("does not use an ambiguous or reversed movement or a manually supplied statement", () => {
  const { p, example, decide } = setup();
  const bank = example("reconcile.out");
  p.finance.bills.push({ ...p.finance.bills[0], id: "other" });
  expect(decide(bank)).toBe("review");
  p.finance.bills.pop();
  const record = p.automation?.queue?.find((m) => m.origin === "Saldo");
  if (record?.suggestion.kind !== "payment" || !p.automation) throw Error();
  record.suggestion.memo = "Estorno PIX";
  expect(decide(bank)).toBe("review");
  record.suggestion.memo = "PIX";
  p.automation.queue = [];
  p.inbox.entries.push({
    ...record,
    id: "entry",
    status: "Pendente",
    created: today,
    decided: "",
    original: record.suggestion,
  });
  bank.data.id = "entry";
  expect(decide(bank)).toBe("review");
});
it("respects limits for the actual receipt cost, approved evidence sources and filters", () => {
  const { example, rules, decide } = setup();
  const op = example("delivery.partial");
  const rule = rules[op.key];
  rule.amountLimit = 199;
  expect(decide(op)).toBe("review");
  rule.amountLimit = 200;
  rule.sources = ["Arquivo"];
  expect(decide(op)).toBe("review");
  rule.sources = ["WhatsApp"];
  rule.filters = ["Loja"];
  expect(decide(op)).toBe("auto");
  rule.maxQuantity = 1;
  expect(decide(op)).toBe("review");
});
it("evaluates São Paulo permission windows on each request, including prerequisite reads", () => {
  const { rules } = setup();
  const when = (utc: string, key = "delivery.partial") =>
    permission(key, effectiveRules(rules, Date.parse(`${today}T${utc}Z`)), today, true);
  Object.assign(rules["delivery.partial"], { startTime: "08:00", endTime: "18:00" });
  expect(when("10:59:59")).toBe("off");
  expect(when("11:00:00")).toBe("auto");
  expect(when("20:59:59")).toBe("auto");
  expect(when("21:00:00")).toBe("off");
  expect(when("21:00:00", "delivery.full")).toBe("auto");
  Object.assign(rules["orders.read"], { startTime: "11:00", endTime: "13:00" });
  expect(when("11:00:00")).toBe("off");
  expect(when("14:00:00")).toBe("auto");
  expect(when("16:00:00")).toBe("off");
  expect(rules["delivery.partial"].mode).toBe("auto");
});
it("supports overnight windows but rejects incomplete, equal and non-minute boundaries", () => {
  const rules: Rules = {
    "diary.private": validateRule("diary.private", { mode: "review", startTime: "21:00", endTime: "01:30" }),
  };
  const mode = (time: string) =>
    permission("diary.private", effectiveRules(rules, Date.parse(`${today}T${time}Z`)), today);
  expect(mode("00:00")).toBe("review");
  expect(mode("03:00")).toBe("review");
  expect(mode("04:30")).toBe("off");
  expect(mode("23:59")).toBe("off");
  for (const window of [
    { startTime: "05:00" },
    { endTime: "07:00" },
    { startTime: "01:00", endTime: "01:00" },
    { startTime: "08:00:00", endTime: "12:00" },
    { startTime: "23:00", endTime: "24:00" },
  ]) {
    expect(() => validateRule("diary.private", { mode: "review", ...window })).toThrow();
  }
});
it("routes partial worker names and questions about attendance to review", () => {
  const { p, message, example, decide } = setup();
  const op = example("work.day");
  p.planning.workers[0].name = "Pedro";
  message.text = "Pedrosa 1 diária em 01/09/2026";
  expect(decide(op)).toBe("review");
  message.text = "Pedro 1 diária em 01/09/2026?";
  expect(decide(op)).toBe("review");
});
it("checks every field of a proposed amendment and rejects a conflicting attachment", () => {
  const { decide, example } = setup();
  const amendment = example("amendment.draft");
  expect(decide({ ...amendment, data: { ...amendment.data, evidence: "Aceito pelo cliente" } })).toBe("review");
  const expense = setup();
  const bill = expense.example("expense.create");
  expect(expense.decide(bill)).toBe("auto");
  expense.p.files.push({ ...expense.p.files[0], id: "duplicate" });
  expect(expense.decide(bill)).toBe("review");
});
