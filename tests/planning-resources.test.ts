import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { shift } from "../src/domain/common.ts";
import type { Context } from "../src/domain/types.ts";
import { apply as financial, paidFor, summary, targets } from "../src/finance/model.ts";
import { alerts, apply, costs, materials, suggest } from "../src/planning/model.ts";
import { inventory } from "../src/planning/resources.ts";
import { amount } from "../src/planning/rules.ts";
import { fixture } from "./fixture.ts";

const tile = { name: "Porcelanato", unit: "m²", quantity: 11.25, unitCost: 10000 };
const person = {
  name: "Ana Lima",
  role: "Eletricista",
  kind: "Equipe",
  basis: "Diária",
  unit: "dia",
  quantity: 10,
  rate: 29000,
  due: "2026-04-30",
  hired: true,
};

function order(confirmed = true) {
  const ctx = fixture();
  const p = ctx.project;
  apply(ctx, "plan.material.save", tile);
  const m = materials(p)[0];
  const materialId = m.id;
  for (const name of ["Central", "Depósito"]) {
    apply(ctx, "plan.supplier.save", { name });
    const supplierId = p.planning.suppliers.at(-1)?.id;
    apply(ctx, "plan.quote.request", { materialId, supplierId });
  }
  const quoteId = m.quotes[1].id;
  const details = { materialId, quoteId, expected: shift(ctx.today, 1), due: shift(ctx.today, 5) };
  if (confirmed) {
    for (const [i, q] of m.quotes.entries())
      apply(ctx, "plan.quote.answer", {
        materialId,
        quoteId: q.id,
        unitCost: i ? 8500 : 8700,
        expected: details.expected,
      });
    apply(ctx, "plan.order.create", details);
  }
  return { ctx, p, m, materialId, details };
}
function draft(ctx: Context) {
  return { ...ctx, project: structuredClone(ctx.project) };
}

describe("compras e estoque por lote", () => {
  it("cotação, pedido, entrega parcial e devolução alimentam uma única conta", () => {
    const { ctx, p, m, materialId } = order();
    expect(m.quotes).toHaveLength(2);
    expect(costs(p)).toHaveLength(1);
    expect(costs(p)[0]).toMatchObject({ id: m.id, estimated: 112500, committed: 95625, actual: 0, party: "Depósito" });
    expect(summary(p).payable).toBe(95625);
    const record = (kind: string, quantity: number) =>
      apply(ctx, "plan.material.move", { materialId, kind, day: ctx.today, quantity });
    record("Recebimento", 4.1);
    record("Consumo", 1.2);
    record("Devolução", 0.4);
    expect(costs(p)[0]).toMatchObject({ actual: 31450, committed: 92225 });
    expect(inventory(m)).toEqual({ delivered: 4.1, used: 1.2, returned: 0.4, remaining: 7.15, available: 2.5 });
    suggest(ctx, { kind: "delivery", materialId, day: ctx.today, quantity: 7.15 });
    expect(inventory(m).remaining).toBe(0);
    expect(summary(p)).toMatchObject({ payable: 92225, actual: 92225 });
    expect(() => suggest(ctx, { kind: "delivery", materialId, day: ctx.today, quantity: 11.25 })).toThrow(
      /já entregue/,
    );
    expect(targets(p).filter((t) => t.direction === "out")).toHaveLength(1);
  });

  it("não compromete valores apenas por solicitar cotação, e protege o pedido confirmado", () => {
    const { ctx, p, m, materialId, details } = order(false);
    expect(costs(p)[0].committed).toBe(0);
    expect(() => apply(ctx, "plan.order.create", details)).toThrow(/cotado/);
    expect(() =>
      apply(ctx, "plan.material.move", { materialId, kind: "Consumo", day: ctx.today, quantity: 1 }),
    ).toThrow(/pedido/);
    const supplierId = p.planning.suppliers[0].id;
    expect(() => apply(ctx, "plan.quote.request", { materialId, supplierId })).toThrow(/já existe/i);
    expect(() => apply(ctx, "plan.quote.request", { materialId, supplierId: "outra obra" })).toThrow(/não encontrado/);
    expect(() => apply(ctx, "plan.material.save", { ...tile, id: materialId, quantity: 14 })).toThrow(/cotação/);
    const answer = { materialId, quoteId: details.quoteId, unitCost: 12000, expected: ctx.today };
    expect(() => apply(ctx, "plan.quote.answer", { ...answer, expected: shift(ctx.today, -1) })).toThrow(/anterior/);
    apply(ctx, "plan.quote.answer", answer);
    expect(() => apply(ctx, "plan.order.create", { ...details, expected: shift(ctx.today, -1) })).toThrow(/anterior/);
    apply(ctx, "plan.order.create", details);
    expect(alerts(p, ctx.workspace, ctx.today).some((a) => a.title.includes("Acima"))).toBe(true);
    expect(() => apply(ctx, "plan.order.create", details)).toThrow(/pedido/);
    expect(() => apply(ctx, "plan.quote.answer", answer)).toThrow(/pedido/);
    expect(() => apply(ctx, "plan.material.save", { ...tile, id: materialId, unitCost: 5000 })).toThrow(/estimativa/);
    expect(() => apply(ctx, "plan.material.save", { ...tile, id: materialId, reimbursable: true })).toThrow(
      /reembolso/,
    );
    apply(ctx, "plan.material.save", { ...tile, id: materialId, name: "Porcelanato retificado" });
    expect(m.order?.unitCost).toBe(12000);
    expect(m.quotes).toHaveLength(2);
  });

  it("calcula atrasos apenas para quantidades ainda pendentes", () => {
    const { ctx, p, materialId } = order();
    ctx.today = shift(ctx.today, 3);
    const check = () => alerts(p, ctx.workspace, ctx.today).some((a) => a.title.includes("atrasada"));
    expect(check()).toBe(true);
    apply(ctx, "plan.order.reschedule", { materialId, expected: ctx.today });
    expect(check()).toBe(false);
    ctx.today = shift(ctx.today, 1);
    expect(check()).toBe(true);
    p.status = "Entregue";
    suggest(ctx, { kind: "delivery", day: ctx.today, materialId, quantity: 11.25 });
    p.status = "Em andamento";
    expect(check()).toBe(false);
    expect(() => apply(ctx, "plan.order.reschedule", { materialId, expected: ctx.today })).toThrow();
  });

  it("rejeita saldos negativos, inclusive antes de um recebimento lançado posteriormente", () => {
    const { ctx, materialId } = order();
    const earlier = ctx.today;
    ctx.today = shift(earlier, 1);
    const move = { materialId, day: ctx.today, kind: "Recebimento", quantity: 3 };
    apply(ctx, "plan.material.move", move);
    for (const attrs of [
      { quantity: 9 },
      { quantity: 0 },
      { day: shift(ctx.today, 1) },
      { day: shift(earlier, -1) },
      { kind: "Consumo", quantity: 3.001 },
      { kind: "Devolução", quantity: 3.001 },
      { kind: "Consumo", day: earlier },
    ])
      expect(() => apply(draft(ctx), "plan.material.move", { ...move, ...attrs })).toThrow();
  });

  it("mantém crédito visível quando há devolução depois de pagar", () => {
    const { ctx, materialId, p } = order();
    suggest(ctx, { kind: "delivery", materialId, day: ctx.today, quantity: 11.25 });
    financial(ctx, "finance.payment", {
      targetId: `cost:${materialId}`,
      direction: "out",
      day: ctx.today,
      amount: 95625,
      party: "Depósito",
      memo: "Pagamento",
    });
    apply(ctx, "plan.material.move", { kind: "Devolução", materialId, day: ctx.today, quantity: 1 });
    expect(summary(p)).toMatchObject({ paid: 95625, payable: 0, actual: 87125, credit: 8500 });
  });

  it("limita valores e arredonda centavos de forma determinística", () => {
    const ctx = fixture();
    for (const attrs of [
      { unitCost: -1 },
      { unitCost: 1.2 },
      { quantity: 0.0001 },
      { quantity: 1000001 },
      { unitCost: 999999999999 },
    ]) {
      expect(() => apply(ctx, "plan.material.save", { ...tile, ...attrs })).toThrow();
    }
    expect(amount(1.005, 100)).toBe(101);
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 1000000 }), fc.integer({ min: 0, max: 100000 }), (milli, rate) => {
        expect(amount(milli / 1000, rate)).toBe(Math.floor((milli * rate + 500) / 1000));
      }),
    );
  });
});

describe("mão de obra", () => {
  it("separa estimativa, contratação, adiantamento e diárias com preços históricos", () => {
    const ctx = fixture();
    const p = ctx.project;
    suggest(ctx, { kind: "worker", name: person.name, dailyRate: person.rate });
    const workerId = p.planning.workers[0].id;
    expect(costs(p)[0]).toMatchObject({ estimated: 29000, actual: 0, committed: 0 });
    apply(ctx, "plan.worker.save", { ...person, id: workerId });
    financial(ctx, "finance.payment", {
      targetId: `cost:${workerId}`,
      direction: "out",
      day: ctx.today,
      amount: 50000,
      party: person.name,
      memo: "Adiantamento",
    });
    expect(paidFor(p, workerId)).toBe(50000);
    expect(summary(p)).toMatchObject({ payable: 240000, paid: 50000, actual: 0 });
    apply(ctx, "plan.worker.log", { workerId, day: shift(ctx.today, -1), quantity: 0.5 });
    apply(ctx, "plan.worker.save", { ...person, id: workerId, rate: 30000 });
    apply(ctx, "plan.worker.log", { workerId, day: ctx.today, quantity: 1 });
    expect(costs(p)).toHaveLength(1);
    expect(costs(p)[0]).toMatchObject({ estimated: 300000, committed: 300000, actual: 44500 });
    expect(summary(p).payable).toBe(250000);
    expect(() => apply(ctx, "plan.worker.save", { ...person, id: workerId, reimbursable: true })).toThrow(/reembolso/);
    expect(() => apply(ctx, "plan.worker.save", { ...person, id: workerId, basis: "Hora" })).toThrow(/regime/);
  });

  it("valida apontamentos e detecta diária em excesso", () => {
    const ctx = fixture();
    apply(ctx, "plan.worker.save", { ...person, quantity: 1 });
    const workerId = ctx.project.planning.workers[0].id;
    const log = { workerId, day: ctx.today, quantity: 1 };
    expect(() => apply(ctx, "plan.worker.log", { ...log, day: shift(ctx.today, 1) })).toThrow(/futuro/);
    expect(() => apply(ctx, "plan.worker.log", { ...log, quantity: 1.01 })).toThrow(/diária/);
    apply(ctx, "plan.worker.log", log);
    expect(() => apply(ctx, "plan.worker.log", log)).toThrow(/nesta data/);
    apply(ctx, "plan.worker.log", { ...log, day: shift(ctx.today, -1) });
    expect(costs(ctx.project)[0].committed).toBe(58000);
    expect(alerts(ctx.project, ctx.workspace, ctx.today).map((a) => a.page)).toContain("team");
    expect(() => apply(ctx, "plan.worker.save", { ...person, name: "aná  lima" })).toThrow(/cadastrado/);
  });

  it("apura horas sem ultrapassar o dia", () => {
    const ctx = fixture();
    apply(ctx, "plan.worker.save", { ...person, basis: "Hora", quantity: 120, rate: 2200 });
    const workerId = ctx.project.planning.workers[0].id;
    expect(() => apply(ctx, "plan.worker.log", { workerId, day: ctx.today, quantity: 24.001 })).toThrow(/24 horas/);
    apply(ctx, "plan.worker.log", { workerId, day: ctx.today, quantity: 7.5 });
    expect(costs(ctx.project)[0]).toMatchObject({ actual: 16500, unit: "h" });
  });

  it("preserva centavos ao fracionar uma empreitada e impede medição acima de 100%", () => {
    const ctx = fixture();
    const contract = {
      ...person,
      basis: "Empreitada",
      unit: "empreitada",
      kind: "Terceirizado",
      quantity: 1,
      rate: 50001,
    };
    expect(() => apply(ctx, "plan.worker.save", { ...contract, quantity: 2 })).toThrow(/empreitada/);
    apply(ctx, "plan.worker.save", contract);
    const workerId = ctx.project.planning.workers[0].id;
    const log = { workerId, day: ctx.today, quantity: 0.5 };
    apply(ctx, "plan.worker.log", log);
    expect(costs(ctx.project)[0].actual).toBe(25001);
    apply(ctx, "plan.worker.log", { ...log, day: shift(ctx.today, -1) });
    expect(costs(ctx.project)[0].actual).toBe(50001);
    expect(() => apply(ctx, "plan.worker.log", { ...log, day: shift(ctx.today, -2), quantity: 0.001 })).toThrow(
      /ultrapassa/,
    );
    expect(() => apply(ctx, "plan.worker.save", { ...contract, id: workerId, rate: 50002 })).toThrow(/contrato/);
  });
});
