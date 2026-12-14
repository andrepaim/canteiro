import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { shift } from "../src/domain/common.ts";
import type { Context, Suggestion } from "../src/domain/types.ts";
import { createWorkspace } from "../src/domain/workspace.ts";
import { baseline, extension, quoteTotals, scope } from "../src/finance/contracts.ts";
import { friday, historical } from "../src/finance/insights.ts";
import {
  accounts,
  alerts,
  apply,
  cashflow,
  clientDecision,
  clientFinance,
  clientQuote,
  forecast,
  paidFor,
  suggest,
  summary,
  targets,
} from "../src/finance/model.ts";
import * as planning from "../src/planning/model.ts";
import { fixture } from "./fixture.ts";

const item = {
  name: "Instalação",
  mode: "fixed",
  unit: "serviço",
  quantity: 1,
  unitCost: 7500,
  unitPrice: 10000,
  source: "sigilo da cotação",
};
const change = { title: "Trocar cuba", price: 9900, cost: 5100, days: 3, evidence: "sigilo comercial" };
function command(ctx: Context, type: string, data: unknown) {
  apply(ctx, `finance.${type}`, data);
}
function propose(ctx: Context) {
  command(ctx, "line.add", item);
  command(ctx, "propose", { due: ctx.project.end, terms: "Medições mensais" });
}
function project() {
  const ctx = fixture();
  propose(ctx);
  command(ctx, "approve", { version: 1, evidence: "sigilo do aceite" });
  return ctx;
}
function post(ctx: Context, amount: number, targetId = "contract", direction: "in" | "out" = "in") {
  command(ctx, "payment", {
    amount,
    targetId,
    direction,
    party: "sigilo do titular",
    day: ctx.today,
    memo: "sigilo financeiro",
  });
}
function bill(ctx: Context, reimbursable = false) {
  command(ctx, "bill.add", { name: "Frete", amount: 3000, due: ctx.today, party: "Transportadora", reimbursable });
  return ctx.project.finance.bills[0].id;
}

describe("formação de preço e publicação", () => {
  it("arredonda quantidades e taxas no centavo, sem misturar repasses", () => {
    const ctx = fixture();
    for (const mode of ["fixed", "labor", "daily", "unit", "pass"])
      command(ctx, "line.add", { ...item, mode, quantity: 1.5, unitPrice: 99, unitCost: 51 });
    command(ctx, "line.add", { ...item, mode: "admin", rate: 1250, unitCost: 100 });
    expect(quoteTotals(ctx.project.finance.lines)).toMatchObject({
      price: 149 * 4 + 1250,
      cost: 77 * 4 + 100,
      pass: 77,
    });
    expect(summary(ctx.project).price).toBe(0);
  });
  it("mantém publicações históricas e impede aprovar uma versão retirada", () => {
    const ctx = fixture();
    ctx.project.status = "Orçamento";
    propose(ctx);
    const p = ctx.project;
    expect(clientFinance(p).proposal).toMatchObject({ version: 1, price: 10000 });
    expect(JSON.stringify(clientFinance(p))).not.toContain("sigilo");
    const line = p.finance.lines[0];
    command(ctx, "line.edit", { ...line, unitPrice: 13500 });
    expect(p.finance.proposals[0].lines[0].unitPrice).toBe(10000);
    expect(clientFinance(p).proposal).toBeNull();
    command(ctx, "propose", { due: p.end });
    expect(() => clientQuote(ctx, 1, true)).toThrow();
    clientQuote({ ...ctx, actor: "client" }, 2, false);
    expect(summary(p).price).toBe(0);
    command(ctx, "propose", { due: p.end });
    clientQuote({ ...ctx, actor: "client" }, 3, true);
    expect(p.status).toBe("Em andamento");
    expect(summary(p).price).toBe(13500);
    expect(() => clientQuote(ctx, 3, true)).toThrow();
    expect(() => command(ctx, "line.remove", { id: line.id })).toThrow();
  });
  it("não incorpora mudança privada, rejeitada ou substituída", () => {
    const ctx = project(),
      p = ctx.project;
    command(ctx, "change.add", change);
    expect(clientFinance(p).changes).toHaveLength(0);
    const first = p.finance.changes[0];
    expect(() => clientDecision(ctx, first.id, 1, true)).toThrow();
    command(ctx, "change.publish", first);
    expect(clientFinance(p).changes[0]).toMatchObject({ pending: true, version: 1 });
    command(ctx, "change.edit", { ...first, price: 9000 });
    expect(() => clientDecision(ctx, first.id, 1, true)).toThrow();
    command(ctx, "change.publish", p.finance.changes[1]);
    clientDecision({ ...ctx, actor: "client" }, first.id, 2, false);
    expect(scope(p)).toMatchObject({ days: 0, price: 10000, cost: 7500 });
    command(ctx, "change.edit", { ...p.finance.changes[1], price: 8000 });
    command(ctx, "change.publish", p.finance.changes[2]);
    clientDecision({ ...ctx, actor: "client" }, first.id, 3, true);
    expect(scope(p)).toMatchObject({ days: 3, price: 18000, cost: 12600 });
    expect(baseline(p)?.lines[0].unitPrice).toBe(10000);
    expect(() => clientDecision(ctx, first.id, 3, false)).toThrow();
    expect(() => command(ctx, "change.edit", p.finance.changes[2])).toThrow();
    post(ctx, 5000);
    expect(JSON.stringify(clientFinance(p))).not.toMatch(/sigilo|unitCost|evidence|fileId|sourceId/);
  });
  it("rejeita valores, referências e datas inválidas no domínio", () => {
    const ctx = fixture();
    for (const update of [
      { quantity: 0 },
      { quantity: 0.0001 },
      { unitCost: -1 },
      { unitCost: 123.4 },
      { unitCost: 1e13 },
      { quantity: 1e6, unitPrice: 999_999_999_999 },
      { mode: "admin", rate: 0 },
      { phaseId: "estranha" },
      { costId: "antigo" },
    ]) {
      expect(() => command(ctx, "line.add", { ...item, ...update })).toThrow();
    }
    expect(() => command(ctx, "change.add", { ...change, fileId: "outro projeto" })).toThrow();
    expect(() => command(ctx, "payment", { amount: 1, day: "2026-02-30", direction: "in", party: "A" })).toThrow();
    expect(() =>
      command(ctx, "payment", { amount: 1, day: shift(ctx.today, 1), direction: "in", party: "A" }),
    ).toThrow();
    expect(() => command({ ...ctx, actor: "client" }, "line.add", item)).toThrow();
    expect(() => command(ctx, "unknown", {})).toThrow();
    expect(ctx.project.finance.lines).toHaveLength(0);
  });
  it("vincula cada recurso uma única vez", () => {
    const ctx = fixture(),
      p = ctx.project;
    planning.applyPlan(ctx, {
      phases: [{ name: "Preparo", days: 3, tasks: ["Medir"] }],
      materials: [{ name: "Azulejo", unit: "m²", quantity: 25.5, unitCost: 7250 }],
      workers: [{ name: "Maria", days: 4, dailyRate: 12000 }],
    });
    const ids = planning.costs(p).map((c) => c.id);
    const args = { markup: 30, source: "Premissas revisadas" };
    command(ctx, "import", { ...args, only: [ids[1]] });
    expect(p.finance.lines).toHaveLength(1);
    command(ctx, "import", args);
    command(ctx, "import", args);
    expect(p.finance.lines).toHaveLength(2);
    expect(summary(p)).toMatchObject({
      estimated: 232875,
      forecastCost: 232875,
      actual: 0,
      paid: 0,
      committed: 0,
      price: 0,
    });
    expect(() => command(ctx, "line.add", { ...item, costId: ids[0] })).toThrow();
  });
  it("preserva o arredondamento para quantidades com três casas decimais", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 1e6 }), fc.integer({ min: 1, max: 1e7 }), (q, v) => {
        const line = {
          ...item,
          mode: "unit" as const,
          quantity: q / 1000,
          unitPrice: v,
          rate: 0,
          phaseId: "",
          costId: "",
        };
        expect(extension(line).price).toBe(Math.floor((q * v + 500) / 1000));
      }),
    );
  });
});

describe("pagamentos e conciliação", () => {
  it("mantém o saldo do contrato ao criar parcelas, receber em partes e estornar", () => {
    const ctx = project(),
      p = ctx.project;
    post(ctx, 2000);
    command(ctx, "milestone", { name: "Medição", amount: 3000, due: ctx.today });
    const part = targets(p).find((t) => t.name === "Medição");
    expect(part?.open).toBe(3000);
    expect(targets(p).find((t) => t.id === "contract")?.open).toBe(5000);
    expect(summary(p).receivable).toBe(8000);
    post(ctx, 1500, part?.id);
    expect(() => post(ctx, 1501, part?.id)).toThrow();
    expect(() => post(ctx, 5001)).toThrow();
    expect(() => post(ctx, 1, "contract", "out")).toThrow();
    expect(() => command(ctx, "milestone.cancel", p.finance.milestones[0])).toThrow();
    const undo = { reason: "Erro de data", id: p.finance.payments[1].id };
    command(ctx, "reverse", undo);
    expect(() => command(ctx, "reverse", undo)).toThrow();
    command(ctx, "milestone.cancel", p.finance.milestones[0]);
    expect(summary(p)).toMatchObject({ received: 2000, receivable: 8000 });
    expect(p.finance.payments).toHaveLength(2);
  });
  it("reembolsa apenas o adiantado e protege o vínculo no estorno", () => {
    const ctx = project(),
      p = ctx.project;
    const id = bill(ctx, true);
    expect(summary(p)).toMatchObject({ actual: 0, advanced: 0, payable: 3000, receivable: 10000 });
    expect(() => post(ctx, 1, `refund:${id}`)).toThrow();
    post(ctx, 1900, `cost:${id}`, "out");
    expect(paidFor(p, id)).toBe(1900);
    expect(summary(p)).toMatchObject({
      forecastCost: 7500,
      actual: 0,
      advanced: 1900,
      receivable: 11900,
      payable: 1100,
    });
    post(ctx, 900, `refund:${id}`);
    expect(summary(p)).toMatchObject({ received: 900, advanced: 1000 });
    expect(clientFinance(p)).toMatchObject({
      received: 0,
      receivable: 11000,
      reimbursementReceived: 900,
      reimbursementOpen: 1000,
    });
    expect(() => command(ctx, "reverse", { id: p.finance.payments[0].id, reason: "teste" })).toThrow();
    for (const t of [...p.finance.payments].reverse()) command(ctx, "reverse", { id: t.id, reason: "corrigir" });
    expect(summary(p)).toMatchObject({ paid: 0, advanced: 0, received: 0, payable: 3000 });
  });
  it("concilia o registro manual sem duplicar e bloqueia a reutilização da origem", () => {
    const ctx = project(),
      p = ctx.project;
    command(ctx, "payment", { amount: 5100, targetId: "contract", day: ctx.today, direction: "in", party: p.client });
    const s: Suggestion = {
      kind: "payment",
      sourceId: "saldo:teste-01",
      targetId: "contract",
      day: ctx.today,
      amount: 5100,
      direction: "in",
      party: p.client,
      memo: "PIX",
    };
    suggest(ctx, s);
    expect(summary(p).received).toBe(5100);
    expect(p.finance.payments[0].sourceId).toBe(s.sourceId);
    expect(() => suggest(ctx, s)).toThrow();
    command(ctx, "reverse", { id: p.finance.payments[0].id, reason: "Conferir" });
    expect(() => suggest(ctx, s)).toThrow();
    const other = project().project;
    ctx.workspace.projects.push(other);
    expect(() => suggest({ ...ctx, project: other }, s)).toThrow();
  });
  it("uma despesa à vista gera somente uma conta e sai do realizado no estorno", () => {
    const ctx = fixture(),
      p = ctx.project;
    post(ctx, 7400, "", "out");
    expect(summary(p)).toMatchObject({ actual: 7400, paid: 7400, payable: 0 });
    command(ctx, "reverse", { id: p.finance.payments[0].id, reason: "Lançamento incorreto" });
    expect(summary(p)).toMatchObject({ actual: 0, paid: 0, payable: 0 });
  });
  it("aplica sinais ao contrato depois do aceite", () => {
    const ctx = fixture();
    post(ctx, 1500, "");
    expect(summary(ctx.project).credit).toBe(1500);
    propose(ctx);
    clientQuote(ctx, 1, true);
    expect(summary(ctx.project)).toMatchObject({ credit: 0, receivable: 8500 });
  });
  it("mantém cada centavo do saldo com qualquer sequência de baixas parciais", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: 1000 }), { minLength: 1, maxLength: 10 }), (parts) => {
        const ctx = project();
        for (const part of parts) post(ctx, part);
        const s = summary(ctx.project);
        expect(s.received + s.receivable).toBe(10000);
        expect(s.received).toBe(parts.reduce((a, b) => a + b, 0));
      }),
      { numRuns: 35 },
    );
  });
});

describe("previsão e aprendizado", () => {
  it("separa vencidos e vencimentos futuros, sem somar parcelas quitadas", () => {
    const ctx = project(),
      p = ctx.project;
    for (const days of [-2, 0, 30, 31])
      command(ctx, "milestone", { name: "Medição", amount: 1000, due: shift(ctx.today, days) });
    bill(ctx);
    post(ctx, 1000, `part:${p.finance.milestones[0].id}`);
    expect(forecast(p, ctx.today, 30)).toEqual({ incoming: 2000, outgoing: 3000 });
    expect(alerts(p, ctx.workspace, ctx.today).some((a) => a.title.includes("atraso"))).toBe(false);
    command(ctx, "bill.add", { name: "Extra", amount: 9500, due: shift(ctx.today, -1), party: "Fornecedor" });
    const list = alerts(p, ctx.workspace, ctx.today);
    expect(list.some((a) => a.title.includes("atraso"))).toBe(true);
    expect(list.some((a) => a.title.includes("acima"))).toBe(true);
    expect(cashflow(ctx.workspace, ctx.today)).toMatchObject({
      balance: 1000,
      incoming: 2000,
      outgoing: 12500,
      closing: -9500,
    });
  });
  it("a demonstração contém acerto de sexta, repasse e obra entregue sem pendências", () => {
    let count = 0;
    const today = "2026-04-24";
    const ws = createWorkspace(today, () => String(++count), true);
    const [open, done] = ws.projects;
    expect(friday(today)).toBe(today);
    expect(friday(shift(today, 1))).toBe(shift(today, 7));
    expect(accounts(open).some((a) => a.kind === "labor" && a.due === today && a.open > 0)).toBe(true);
    expect(summary(open).advanced).toBe(260000);
    expect(targets(done)).toHaveLength(0);
    expect(summary(done).receivable).toBe(0);
    const report = historical(ws);
    expect(report.projects[0]).toMatchObject({ duration: 86 });
    expect(report.prices.find((t) => t.name === "Pedreiro")).toMatchObject({ sample: 1, average: 45000 });
    const flow = cashflow(ws, today);
    expect(flow.balance).toBe(
      ws.opening + summary(open).received - summary(open).paid + summary(done).received - summary(done).paid,
    );
  });
});

describe("integridade entre obras, versões e compromissos", () => {
  it("adiciona dias uma vez ao prazo geral e preserva a data original impressa", () => {
    const ctx = project(),
      p = ctx.project;
    const end = p.end;
    const proposeChange = () => {
      command(ctx, "change.add", change);
      const entry = p.finance.changes.at(-1);
      if (!entry) throw new Error("Revisão ausente");
      command(ctx, "change.publish", entry);
      return entry;
    };
    const first = proposeChange();
    clientDecision({ ...ctx, actor: "client" }, first.id, 1, false);
    expect(p.end).toBe(end);
    const next = proposeChange();
    command(ctx, "change.decide", { id: next.id, version: 1, approved: true, evidence: "Aceite no canteiro" });
    expect(p.end).toBe(shift(end, 3));
    expect(() => clientDecision({ ...ctx, actor: "client" }, next.id, 1, true)).toThrow();
    expect(p.end).toBe(shift(end, 3));
    expect(baseline(p)?.header.end).toBe(end);
    const third = proposeChange();
    clientDecision({ ...ctx, actor: "client" }, third.id, 1, true);
    expect(p.end).toBe(shift(end, 6));
    expect(scope(p).days).toBe(6);
  });
  it("calcula a taxa administrativa sem arredondar etapas intermediárias", () => {
    const ctx = fixture();
    command(ctx, "line.add", { ...item, mode: "admin", unitPrice: 99, quantity: 1.5, rate: 5000 });
    expect(quoteTotals(ctx.project.finance.lines).price).toBe(74);
  });
  it("uma referência bancária não pode ser lançada em duas obras", () => {
    let next = 0;
    const ctx = fixture();
    const ws = createWorkspace(ctx.today, () => String(++next), true);
    const [p, q] = ws.projects;
    const record: Suggestion = {
      kind: "payment",
      day: ctx.today,
      sourceId: "saldo:ficticio-2",
      amount: 11100,
      memo: "Estacionamento",
      party: "Garagem Bosque",
      direction: "out",
    };
    const initial = summary(q);
    suggest({ ...ctx, project: p, workspace: ws }, record);
    expect(() => suggest({ ...ctx, project: q, workspace: ws }, record)).toThrow(/já conferido/);
    expect(summary(q)).toEqual(initial);
  });
  it("limita a cobrança após devolução e mostra o crédito do fornecedor", () => {
    const ctx = fixture(true),
      p = ctx.project;
    planning.apply(ctx, "plan.material.save", {
      name: "Soleiras extras",
      unit: "un",
      quantity: 2,
      unitCost: 30100,
      reimbursable: true,
    });
    const bin = p.planning.materials.at(-1);
    if (!bin) throw new Error("Material ausente");
    const order = { materialId: bin.id, supplierId: p.planning.suppliers[0].id };
    planning.apply(ctx, "plan.quote.request", order);
    const quoteId = bin.quotes[0].id;
    planning.apply(ctx, "plan.quote.answer", {
      materialId: bin.id,
      quoteId,
      unitCost: bin.unitCost,
      expected: ctx.today,
    });
    planning.apply(ctx, "plan.order.create", { materialId: bin.id, quoteId, expected: ctx.today, due: ctx.today });
    planning.apply(ctx, "plan.material.move", { materialId: bin.id, kind: "Recebimento", day: ctx.today, quantity: 2 });
    post(ctx, bin.unitCost * 2, `cost:${bin.id}`, "out");
    post(ctx, bin.unitCost * 2, `refund:${bin.id}`);
    const before = summary(p);
    planning.apply(ctx, "plan.material.move", { materialId: bin.id, kind: "Devolução", day: ctx.today, quantity: 1 });
    const after = summary(p);
    expect(after.credit).toBe(bin.unitCost * 2);
    expect(clientFinance(p).advanceCredit).toBe(bin.unitCost);
    expect(after.advanced).toBe(before.advanced);
    expect(after.receivable).toBe(before.receivable);
    expect(after.paid).toBe(before.paid);
    expect(after.margin).toBe(before.margin);
  });
  it("preserva o custo de serviços futuros ao incorporar um extra e adiantar à equipe", () => {
    const ctx = fixture(true),
      p = ctx.project;
    const initial = summary(p);
    const worker = p.planning.workers[0];
    const account = accounts(p).find((a) => a.id === `cost:${worker.id}`);
    if (!account) throw new Error("Conta da equipe ausente");
    post(ctx, account.open, account.id, "out");
    expect(summary(p).actual).toBe(initial.actual);
    expect(summary(p).remaining).toBe(initial.remaining - account.open);
    bill(ctx);
    expect(summary(p).forecastCost).toBe(initial.forecastCost + 3000);
  });
});
