import { z } from "zod";
import {
  allocate,
  emptyLedger,
  type Ledger,
  type Obligation,
  openBalance,
  ownSide,
  recordItem,
  recordObligation,
  recordPayment,
  recordRefund,
  reimbursement,
  withdraw,
} from "../../vendor/work-ledger/src/core/ledger.ts";
import { centavos } from "../../vendor/work-ledger/src/core/money.ts";
import { isoDate, label } from "../domain/common.ts";
import type { Context, Cost, Project } from "../domain/types.ts";
import { costs } from "../planning/model.ts";
import {
  baseline,
  checkFile,
  extension,
  margin,
  type Payment,
  parse,
  paymentSchema,
  requireItem,
  scope,
  total,
} from "./contracts.ts";

export type Account = {
  id: string;
  direction: "in" | "out";
  name: string;
  party: string;
  due: string;
  amount: number;
  settled: number;
  open: number;
  kind: "contract" | "refund" | Cost["kind"];
};

export function expenses(p: Project): Cost[] {
  const extras = p.finance.bills
    .filter((b) => !b.cancelled)
    .map(
      (b): Cost => ({
        id: b.id,
        name: b.name,
        party: b.party,
        phaseId: b.phaseId,
        due: b.due,
        kind: "other",
        reimbursable: b.reimbursable,
        estimated: 0,
        committed: b.amount,
        actual: b.incurred ? b.amount : 0,
      }),
    );
  return [...costs(p), ...extras];
}
export function active(p: Project) {
  return p.finance.payments.filter((t) => !t.reversal);
}
export function paidFor(p: Project, id: string) {
  return total(
    active(p)
      .filter((t) => t.targetId === `cost:${id}`)
      .map((t) => t.amount),
  );
}
function byAccount(p: Project) {
  const paid = new Map<string, number>();
  for (const tx of active(p)) paid.set(tx.targetId, total([paid.get(tx.targetId) ?? 0, tx.amount]));
  return (id: string) => paid.get(id) ?? 0;
}
export function accounts(p: Project): Account[] {
  const paid = byAccount(p);
  const result: Account[] = [];
  const add = (account: Omit<Account, "settled" | "open">) => {
    const settled = paid(account.id);
    if (account.amount || settled) result.push({ ...account, settled, open: Math.max(0, account.amount - settled) });
  };
  const base = baseline(p);
  const amount = Math.max(0, scope(p).price - total(p.finance.milestones.map((m) => m.amount)));
  for (const m of p.finance.milestones)
    add({
      id: `part:${m.id}`,
      name: m.name,
      amount: m.amount,
      due: m.due,
      direction: "in",
      party: p.client,
      kind: "contract",
    });
  add({
    id: "contract",
    name: "Saldo do contrato",
    direction: "in",
    party: p.client,
    amount,
    due: base?.due ?? p.end,
    kind: "contract",
  });
  for (const c of expenses(p)) {
    const amount = Math.max(c.committed, c.actual);
    add({
      id: `cost:${c.id}`,
      name: c.name,
      party: c.party || c.name,
      amount,
      due: c.due,
      direction: "out",
      kind: c.kind,
    });
    const id = `refund:${c.id}`;
    if (c.reimbursable || paid(id))
      add({
        id,
        amount: c.reimbursable ? Math.min(amount, paid(`cost:${c.id}`)) : 0,
        name: `Reembolso · ${c.name}`,
        due: c.due,
        party: p.client,
        direction: "in",
        kind: "refund",
      });
  }
  return result.sort((a, b) => a.due.localeCompare(b.due));
}
type Movement = Pick<Payment, "party" | "day" | "direction" | "amount">;

export function partyKey(name: string) {
  const key = name.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR").trim().replace(/\s+/g, " ");
  return key === "sem identificacao" || !/[\p{L}\p{N}]/u.test(key) ? "" : key;
}

export function manualMatches(p: Project, movement: Movement, targetId?: string) {
  const party = partyKey(movement.party);
  if (!party) return [];
  return active(p).filter(
    (t) =>
      !t.sourceId &&
      t.direction === movement.direction &&
      t.day === movement.day &&
      t.amount === movement.amount &&
      (!targetId || t.targetId === targetId) &&
      partyKey(t.party) === party,
  );
}

// The ordinary picker lists open accounts. A bank preview must first consider
// payments already recorded by hand, even when their accounts have been settled.
export function targets(p: Project, movement?: Movement) {
  const all = accounts(p);
  let candidates = all.filter((a) => a.open > 0);
  if (movement) {
    const manual = manualMatches(p, movement);
    if (manual.length > 1) return [];
    const party = partyKey(movement.party);
    candidates = manual.length
      ? all.filter((a) => a.id === manual[0].targetId)
      : candidates.filter(
          (a) =>
            party && a.direction === movement.direction && a.open === movement.amount && partyKey(a.party) === party,
        );
  }
  return candidates.map(({ id, name, party, open, direction }) => ({ id, name, party, open, direction }));
}

export function summary(p: Project) {
  const current = scope(p);
  const bills = expenses(p).filter((c) => !c.reimbursable);
  const all = accounts(p);
  const movements = active(p);
  const paid = total(movements.filter((t) => t.direction === "out").map((t) => t.amount));
  const received = total(movements.filter((t) => t.direction === "in").map((t) => t.amount));
  const incoming = all.filter((a) => a.direction === "in");
  const advanced = total(incoming.filter((a) => a.kind === "refund").map((a) => a.open));
  const receivable = total(incoming.map((a) => a.open));
  const payable = total(all.filter((a) => a.direction === "out").map((a) => a.open));
  const actual = total(bills.map((t) => t.actual));
  const committed = total(bills.map((t) => Math.max(t.committed, t.actual)));
  const paidByTarget = byAccount(p);
  const ownPaid = total(bills.map((c) => paidByTarget(`cost:${c.id}`)));
  // A linked order replaces its own allowance. The unlinked budget is one pool for
  // remaining work, so a new payment never consumes a different linked allowance.
  const allowances = new Map(
    current.lines.filter((l) => l.mode !== "pass" && l.costId).map((l) => [l.costId, extension(l).cost]),
  );
  const pool = current.cost - total([...allowances.values()]);
  const unlinked: number[] = [];
  for (const c of bills) {
    const projected = Math.max(c.committed || c.estimated, c.actual);
    const allowance = allowances.get(c.id);
    if (allowance === undefined) unlinked.push(projected);
    else allowances.set(c.id, Math.max(allowance, projected));
  }
  const estimated = current.lines.length ? current.cost : total(bills.map((c) => c.estimated));
  const forecastCost =
    p.status === "Entregue"
      ? Math.max(actual, committed)
      : total([...allowances.values(), Math.max(pool, total(unlinked))]);
  return {
    price: current.price,
    estimated,
    committed,
    actual,
    paid,
    received,
    receivable,
    payable,
    advanced,
    forecastCost,
    ...(current.costUnknown ? { costUnknown: true } : {}),
    margin: current.costUnknown ? 0 : margin(current.price, forecastCost),
    remaining: Math.max(0, forecastCost - ownPaid),
    credit: total(all.map((a) => Math.max(0, a.settled - a.amount))),
    clientCredit: total(incoming.map((a) => Math.max(0, a.settled - a.amount))),
    ownPaid,
  };
}

// Planning owns mutable commitments. Rebuild only the affected ledger account to validate
// a settlement against its current amount, preserving the original payment and its reversal.
function unwrap<T>(result: { ok: true; value: T } | { ok: false }): T {
  if (!result.ok) throw new Error("Este lançamento não cabe no saldo da conta.");
  return result.value;
}
function validateLedger(p: Project, a: Account, entries: Payment[]) {
  const job = p.id;
  const id = a.id;
  const amount = centavos(Math.max(a.amount, a.settled));
  const party = `party:${a.party}`;
  let ledger: Ledger = emptyLedger;
  let obligation: Obligation;
  if (a.kind === "refund") {
    const item = id.slice("refund:".length);
    ledger = unwrap(
      recordItem(ledger, {
        id: item,
        job,
        amount,
        description: a.name.slice(0, 200),
        supplierName: undefined,
        supplierTaxNumber: undefined,
        day: undefined,
        evidence: [],
      }),
    );
    obligation = unwrap(reimbursement({ id, job, item, amount, paidUpFrontBy: ownSide, repaidBy: party }));
  } else {
    obligation = {
      id,
      job,
      amount,
      debtor: a.direction === "in" ? party : ownSide,
      creditor: a.direction === "out" ? party : ownSide,
      purpose: { kind: a.direction === "in" ? "contract" : "service" },
    };
  }
  ledger = unwrap(recordObligation(ledger, obligation));
  for (const t of entries) {
    const amount = centavos(t.amount);
    ledger = unwrap(
      recordPayment(ledger, {
        id: t.id,
        job,
        amount,
        payer: obligation.debtor,
        receiver: obligation.creditor,
        documents: [],
        ...(t.sourceId ? { origin: "bank" } : { origin: "statement", statedDay: t.day }),
      }),
    );
    ledger = unwrap(allocate(ledger, { id: t.id, payment: t.id, obligation: id, amount }));
    if (t.reversal) {
      ledger = unwrap(withdraw(ledger, t.id));
      ledger = unwrap(recordRefund(ledger, { id: t.id, payment: t.id, amount }));
    }
  }
  return openBalance(ledger, obligation);
}

export function post(ctx: Context, input: unknown, sourceId = "") {
  const data = parse(paymentSchema, input);
  const p = ctx.project;
  const f = p.finance;
  checkFile(p, data.fileId);
  if (data.day > ctx.today) throw new Error("Uma baixa precisa ter ocorrido até hoje. Agende vencimentos nas contas.");
  if (sourceId) {
    sourceId = parse(z.string().trim().min(1).max(512), sourceId);
    if (ctx.workspace.projects.some((other) => other.finance.payments.some((t) => t.sourceId === sourceId)))
      throw new Error("Movimento já conferido nesta empresa.");
    const matches = manualMatches(p, data, data.targetId);
    if (!matches.length && data.targetId && manualMatches(p, data).length)
      throw Error("Já existe uma baixa manual compatível. Confira o vínculo para evitar uma duplicação.");
    if (matches.length > 1) throw new Error("Mais de uma baixa possível. Confira o vínculo antes de conciliar.");
    if (matches[0]) {
      matches[0].sourceId = sourceId;
      return;
    }
    if (!data.targetId && targets(p, data).length > 1)
      throw new Error("Há mais de uma conta compatível. Selecione o vínculo para confirmar.");
  }
  if (f.payments.length >= 10000) throw new Error("Limite de lançamentos da obra atingido.");
  let account = accounts(p).find((a) => a.id === data.targetId);
  let autoBill = false;
  if (!data.targetId) {
    if (data.direction === "out") {
      const billId = ctx.id();
      data.targetId = `cost:${billId}`;
      account = {
        id: data.targetId,
        name: data.memo.slice(0, 180) || data.party,
        party: data.party,
        due: data.day,
        direction: "out",
        amount: data.amount,
        settled: 0,
        open: data.amount,
        kind: "other",
      };
      autoBill = true;
    } else {
      data.targetId = "contract";
      account = accounts(p).find((a) => a.id === "contract");
      if (!baseline(p)) {
        const settled = account?.settled ?? 0;
        account = {
          id: "contract",
          name: "Sinal",
          party: p.client,
          due: p.end,
          direction: "in",
          amount: total([settled, data.amount]),
          settled,
          open: data.amount,
          kind: "contract",
        };
      }
    }
  }
  if (!account || account.direction !== data.direction) throw new Error("Selecione uma conta compatível desta obra.");
  const tx = { ...data, id: ctx.id(), sourceId, created: ctx.now };
  const entries = active(p).filter((t) => t.targetId === tx.targetId);
  if (data.amount > account.open) throw new Error("Valor acima do saldo em aberto.");
  if (validateLedger(p, account, [...entries, tx]) !== account.open - data.amount)
    throw new Error("Revise a conta antes de registrar esta baixa.");
  if (autoBill)
    f.bills.push({
      id: data.targetId.slice(5),
      name: account.name,
      party: account.party,
      due: data.day,
      amount: data.amount,
      phaseId: "",
      reimbursable: false,
      incurred: true,
      automatic: true,
      fileId: data.fileId,
    });
  f.payments.push(tx);
}

export function reverse(ctx: Context, data: unknown) {
  const { id, reason } = parse(z.object({ id: label, reason: label }), data);
  const p = ctx.project;
  const tx = requireItem(
    active(p).find((t) => t.id === id),
    "Baixa inválida ou já estornada.",
  );
  const account = requireItem(
    accounts(p).find((a) => a.id === tx.targetId),
    "Conta indisponível.",
  );
  const costId = tx.targetId.slice(5);
  if (tx.direction === "out" && byAccount(p)(`refund:${costId}`) > account.settled - tx.amount)
    throw new Error("Estorne primeiro o reembolso vinculado.");
  const reversal = { reason, when: ctx.now };
  const entries = active(p).filter((t) => t.targetId === tx.targetId && t.id !== tx.id);
  validateLedger(p, account, [...entries, { ...tx, reversal }]);
  tx.reversal = reversal;
  const auto = p.finance.bills.find((b) => b.id === costId && b.automatic);
  if (auto && tx.direction === "out") auto.cancelled = reason;
}

export function addMilestone(ctx: Context, data: { name: string; amount: number; due: string }) {
  const base = baseline(ctx.project);
  const balance = accounts(ctx.project).find((a) => a.id === "contract");
  if (!base || !balance || data.amount > balance.open) throw new Error("Parcela acima do saldo livre do contrato.");
  parse(isoDate, data.due);
  ctx.project.finance.milestones.push({ ...data, id: ctx.id() });
}
