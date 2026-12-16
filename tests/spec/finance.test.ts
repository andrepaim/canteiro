import { expect, it } from "vitest";
import type { Dependencies } from "../../src/agent/harness.ts";
import { blankRules, moveTransaction } from "../../src/automation/model.ts";
import { apply, summary } from "../../src/finance/model.ts";
import { fromMovement } from "../../src/inbox/intake.ts";
import { apply as inbox } from "../../src/inbox/model.ts";
import { canDelegate } from "../../src/operator/authorization.ts";
import { executeBatch } from "../../src/operator/execute.ts";
import { lookups } from "../../src/operator/lookups.ts";
import { evaluate } from "../../src/operator/policy.ts";
import type { Rules } from "../../src/operator/registry.ts";
import { operatorStore } from "../../src/operator/store.ts";
import { archive } from "../../src/server/storage.ts";
import { fixture } from "../fixture.ts";

function settlement(direction: "in" | "out") {
  const ctx = fixture();
  const { workspace, project: p, today, now } = ctx;
  const amount = 5601;
  const party = direction === "in" ? p.client : "Tintas";
  if (direction === "in") {
    apply(ctx, "finance.line.add", {
      name: "Pintura",
      mode: "fixed",
      unit: "serviço",
      quantity: 1,
      unitCost: 2300,
      unitPrice: amount,
    });
    apply(ctx, "finance.propose", { terms: "Entrega", due: today });
    apply(ctx, "finance.approve", { version: 1, evidence: "Contrato assinado" });
  } else apply(ctx, "finance.bill.add", { name: "Tinta", amount, due: today, party });
  const targetId = direction === "in" ? "contract" : `cost:${p.finance.bills[0].id}`;
  const bank = fromMovement(p, "bank-private", { day: today, direction, party, amount, memo: "PIX" });
  p.connections = { account: { id: "conta", name: "Banco" }, chats: [] };
  p.automation = { rules: { ...blankRules(workspace), account: "conta" }, queue: [bank] };
  const key = `reconcile.${direction}`;
  const rules: Rules = {
    "bills.read": { mode: "read", scheduled: true },
    "payments.read": { mode: "read", scheduled: true },
    "saldo.read": { mode: "read", scheduled: true },
    [key]: { mode: "auto", scheduled: true, amountLimit: 5601, dailyAmount: 5601, dailyLimit: 1, sources: ["Saldo"] },
  };
  const batch = {
    id: "run",
    projectId: p.id,
    scheduled: true,
    revision: 0,
    version: 1,
    refs: [bank.ref],
    operations: [{ key, evidence: [bank.ref], data: { id: bank.ref, parts: [{ targetId, amount }] } }],
  };
  const db = archive(":memory:", () => workspace);
  const store = operatorStore(db.sql);
  const deps: Dependencies = {
    db,
    demo: false,
    time: () => Date.parse(now),
    today: () => today,
    ai: () => {
      throw Error("Local fixture");
    },
    providerLabel: () => "Fixture",
    options: () => ({ model: false, Saldo: true, WhatsApp: false }),
  };
  const preview = () => executeBatch(deps, store, rules, db.read(), batch, [{}], false);
  const commit = () =>
    db.change({ id: p.id, actor: "agent", key: "batch", type: "operator.apply", now, revision: 0 }, (w) => {
      const checked = executeBatch(deps, store, rules, w, batch, [{}], true);
      expect(checked.decisions).toMatchObject([{ decision: "auto", amount: 5601 }]);
      return p.id;
    });
  return { ctx, p, db, bank, store, preview, commit, key, batch, rules };
}

it.each(["in", "out"] as const)("settles one exact Saldo %s movement once in the local ledger", (direction) => {
  const { db, preview, commit, store, p, key, ctx, bank, rules, batch } = settlement(direction);
  try {
    const initial = db.read();
    const selected = preview();
    expect(selected.decisions).toMatchObject([{ decision: "auto", amount: 5601 }]);
    expect(canDelegate(false, selected.visible, selected.decisions)).toBe(true);
    expect(db.read()).toEqual(initial);
    expect(store.usage(p.id, ctx.today, key)).toEqual({ amount: 0, count: 0 });
    commit();
    commit();
    const saved = db.read();
    const job = saved.projects[0];
    expect(saved.revision).toBe(1);
    expect(db.events()).toHaveLength(1);
    expect(job.finance.payments).toMatchObject([{ direction, amount: 5601, sourceId: bank.ref }]);
    expect(job.automation?.queue).toEqual([]);
    expect(job.inbox.entries).toMatchObject([{ status: "Confirmada", ref: bank.ref }]);
    expect(summary(job)).toMatchObject(
      direction === "in" ? { received: 5601, receivable: 0, paid: 0 } : { paid: 5601, payable: 0, received: 0 },
    );
    expect(store.usage(p.id, ctx.today, key)).toEqual({ amount: 5601, count: 1 });
    expect(preview).toThrow();
    expect(db.read()).toEqual(saved);
    const scope = { w: saved, p: job, today: ctx.today, scheduled: false, refs: [] };
    const reads = lookups({ ...scope, rules: { ...rules, "finance.read": { mode: "read" } } });
    expect(reads.page("payments.read", 0).items).toMatchObject([{ direction, amount: 5601 }]);
    expect(reads.page("finance.read", 0).items).toHaveLength(1);
    const restricted = lookups({ ...scope, rules: { "bills.read": { mode: "read" } } });
    expect(() => restricted.page("payments.read", 0)).toThrow();
    expect(() => restricted.page("finance.read", 0)).toThrow();
    expect(() => restricted.page("saldo.read", 0)).toThrow();
    expect(JSON.stringify(reads.page("payments.read", 0))).not.toContain(batch.refs[0]);
  } finally {
    db.close();
  }
});

it("requires review for a visible incoming settlement and rejects substituted directions", () => {
  const { db, preview, p, ctx, batch, rules } = settlement("in");
  try {
    db.issue(p.id, Date.parse(ctx.now) + 1000);
    const selected = preview();
    expect(selected.visible).toBe(true);
    expect(selected.decisions).toMatchObject([{ decision: "review" }]);
    expect(canDelegate(false, selected.visible, selected.decisions)).toBe(false);
    rules["reconcile.out"] = { ...rules["reconcile.in"] };
    batch.operations[0].key = "reconcile.out";
    expect(preview).toThrow();
    expect(db.read().projects[0].finance.payments).toEqual([]);
  } finally {
    db.close();
  }
});

it("keeps the queued movement and the books intact when the receiving account differs", () => {
  const { ctx, bank, p, db } = settlement("out");
  try {
    const other = structuredClone(p);
    other.id = "outra";
    other.connections = { account: { id: "different", name: "Banco B" }, chats: [] };
    other.automation = { rules: { ...blankRules(ctx.workspace), account: "different" }, queue: [] };
    ctx.workspace.projects.push(other);
    const before = structuredClone(ctx.workspace);
    expect(() => moveTransaction(ctx.workspace, p, { target: other.id, ref: bank.ref })).toThrow();
    expect(ctx.workspace).toEqual(before);
  } finally {
    db.close();
  }
});

it("keeps a paid bill active until reversal and preserves the cancellation reason", () => {
  const ctx = fixture();
  const { project: p, today } = ctx;
  apply(ctx, "finance.bill.add", { party: "Loja", name: "Tinta", amount: 1201, due: today });
  const bill = p.finance.bills[0];
  apply(ctx, "finance.bill.incurred", { id: bill.id });
  expect(summary(p)).toMatchObject({ actual: 1201, paid: 0, payable: 1201 });
  apply(ctx, "finance.payment", {
    direction: "out",
    party: "Loja",
    day: today,
    amount: 1,
    targetId: `cost:${bill.id}`,
  });
  const cancel = () => apply(ctx, "finance.bill.cancel", { id: bill.id, reason: "Duplicada" });
  expect(cancel).toThrow();
  expect(summary(p)).toMatchObject({ actual: 1201, paid: 1, payable: 1200 });
  apply(ctx, "finance.reverse", { id: p.finance.payments[0].id, reason: "Duplicada" });
  cancel();
  expect(summary(p)).toMatchObject({ actual: 0, paid: 0, payable: 0 });
  expect(p.finance.bills[0].cancelled).toBe("Duplicada");
  expect(() => apply(ctx, "finance.bill.incurred", { id: bill.id })).toThrow();
});

it("never automatically settles a split, WhatsApp claim or stale balance", () => {
  const { ctx, p, db, rules, batch, bank } = settlement("out");
  try {
    const op = batch.operations[0];
    const decide = () => evaluate(ctx.workspace, p, op, rules, ctx.today, true, { count: 0, amount: 0 }).decision;
    expect(decide()).toBe("auto");
    const initial = structuredClone(p);
    op.data.parts = [
      { ...op.data.parts[0], amount: 5600 },
      { targetId: "cost:other", amount: 1 },
    ];
    expect(decide()).toBe("deny");
    op.key = "reconcile.split";
    rules["reconcile.split"] = { mode: "review", scheduled: true };
    expect(decide()).toBe("review");
    expect(p).toEqual(initial);
    op.key = "reconcile.out";
    op.data.parts = [{ targetId: `cost:${p.finance.bills[0].id}`, amount: 5601 }];
    p.finance.bills[0].amount = 5602;
    expect(decide()).toBe("review");
    p.finance.bills[0].amount = 5601;
    rules["messages.read"] = { mode: "read", scheduled: true };
    // Even a payment-shaped claim cannot stand in for a posted bank record.
    bank.origin = "WhatsApp";
    expect(decide()).toBe("deny");
    expect(summary(p)).toMatchObject({ paid: 0, payable: 5601 });
    expect(p.finance.payments).toHaveLength(0);
  } finally {
    db.close();
  }
});

it("allocates only the free contract balance and returns unpaid installments on cancellation", () => {
  const { ctx, p, db } = settlement("in");
  try {
    const create = (amount: number) => apply(ctx, "finance.milestone", { name: "Sinal", amount, due: ctx.today });
    create(5600);
    expect(() => create(2)).toThrow();
    expect(p.finance.milestones).toHaveLength(1);
    expect(summary(p)).toMatchObject({ received: 0, receivable: 5601 });
    apply(ctx, "finance.milestone.cancel", { id: p.finance.milestones[0].id });
    create(5601);
    expect(p.finance.milestones).toMatchObject([{ amount: 5601 }]);
    expect(summary(p)).toMatchObject({ received: 0, receivable: 5601 });
  } finally {
    db.close();
  }
});

it("links one manual posting to a reviewed Saldo entry without ever reusing its reference", () => {
  const { ctx, bank, p, batch, db } = settlement("out");
  try {
    const { parts } = batch.operations[0].data;
    apply(ctx, "finance.payment", { ...parts[0], day: ctx.today, direction: "out", party: "Tintas" });
    const id = p.finance.payments[0].id;
    inbox(ctx, "ai.import", { items: [bank] });
    const entry = p.inbox.entries[0];
    expect(entry).toMatchObject({ ref: bank.ref, status: "Pendente" });
    expect(p.finance.payments).toHaveLength(1);
    const reconcile = () => apply(ctx, "finance.reconcile", { id: entry.id, parts });
    reconcile();
    expect(p.finance.payments).toMatchObject([{ id, sourceId: bank.ref, amount: 5601 }]);
    expect(summary(p)).toMatchObject({ paid: 5601, payable: 0 });
    apply(ctx, "finance.reverse", { id, reason: "Verificar" });
    const before = structuredClone(p);
    expect(reconcile).toThrow();
    expect(p).toEqual(before);
    expect(summary(p)).toMatchObject({ paid: 0, payable: 5601 });
  } finally {
    db.close();
  }
});
