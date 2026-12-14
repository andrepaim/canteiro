import type { Movement } from "./bank.ts";
import { sha256 } from "./conversation.ts";
import { isDay } from "./days.ts";
import { type Centavos, centavos, sum } from "./money.ts";
import { accepted, type Outcome, refused } from "./outcome.ts";
import type { Plan } from "./plan.ts";
import { longestDescription, longestName } from "./reading.ts";

/**
 * A purchase made for a job: what it cost, what was bought, the day it was bought when that is known, the supplier's
 * name and tax number (CPF or CNPJ, as its 11 or 14 digits) when they are known, and its evidence, the readings that
 * support it, each by the SHA-256 in hex of the content that was read. An item says nothing about who paid for it: the
 * existence of a receipt does not prove that anyone paid, so a payment or an obligation is a record of its own.
 */
export type Item = {
  readonly id: string;
  readonly job: string;
  readonly amount: Centavos;
  readonly description: string;
  readonly day: string | undefined;
  readonly supplierName: string | undefined;
  readonly supplierTaxNumber: string | undefined;
  readonly evidence: readonly string[];
};

/** A field of an item that may be malformed. */
export type ItemField = "description" | "day" | "supplierName" | "supplierTaxNumber" | "evidence";

/** Why an amount is owed. A reimbursement always points at the item that was paid for up front. */
export type Purpose =
  | { readonly kind: "reimbursement"; readonly item: string }
  | { readonly kind: "contract" }
  | { readonly kind: "service" };

/**
 * The business's own side among the parties of a payment or an obligation: the payer or the receiver, the debtor or the
 * creditor, that is the business itself, whatever it is called. A party names it whether or not the people keep a record
 * under it, the business's own record (`ownRecord`), which says what the business is called and how it appears.
 */
export const ownSide = "own-side";

/** What the debtor owes the creditor, within one job. */
export type Obligation = {
  readonly plan?: Plan;
  readonly id: string;
  readonly debtor: string;
  readonly creditor: string;
  readonly amount: Centavos;
  readonly job: string;
  readonly purpose: Purpose;
};

/** Money that moved from the payer to the receiver. */
export type Payment = {
  readonly id: string;
  readonly payer: string;
  readonly receiver: string;
  readonly amount: Centavos;
  /** The job the payment was confirmed to belong to, or `undefined` while that is not known. */
  readonly job: string | undefined;
  /** Whether a bank movement confirms the payment or only someone's statement does. */
  readonly origin: "bank" | "statement";
  /** The day the owner says cash changed hands. Earlier statements may lack a date. */
  readonly statedDay?: string;
  /**
   * The documents read that show the payment, such as a proof of payment or a receipt, each by the SHA-256 in hex of
   * the content read, in order, each once; possibly none. They are its document evidence, as an item's `evidence` is.
   */
  readonly documents: readonly string[];
};

/** A field of a payment that may be malformed. */
export type PaymentField = "documents" | "statedDay";

/** The part of a payment that goes towards an obligation. */
export type Allocation = {
  readonly id: string;
  readonly payment: string;
  readonly obligation: string;
  readonly amount: Centavos;
};

/** Money that went back to the payer of a payment. The payment keeps the amount it was made for. */
export type Refund = {
  readonly id: string;
  readonly payment: string;
  readonly amount: Centavos;
};

/**
 * A bank transaction given as evidence of a payment: the payment, and the source and transaction id under which the
 * transaction is kept as an observation. The latest of a payment's is its current evidence; the earlier ones are its
 * history.
 */
export type BankEvidence = {
  readonly id: string;
  readonly payment: string;
  readonly source: Movement["source"];
  readonly transaction: string;
};

/** Everything recorded so far. A change returns a new ledger and leaves the one it was given as it was. */
export type Ledger = {
  readonly items: readonly Item[];
  readonly payments: readonly Payment[];
  readonly obligations: readonly Obligation[];
  /**
   * Every allocation made, but one taken out when the decision that made it is undone (`removeAllocation`). One whose
   * identifier is in `withdrawals` is no longer in force, and stays.
   */
  readonly allocations: readonly Allocation[];
  readonly withdrawals: readonly string[];
  readonly refunds: readonly Refund[];
  /**
   * Every bank evidence ever given to a payment, oldest first. A replacement is added; nothing is removed, but for one
   * exception: a payment's only link, its first and never replaced, is taken out when the decision that linked it is
   * undone (`unlinkBankEvidence`).
   */
  readonly bankEvidence: readonly BankEvidence[];
};

/** A fact a reimbursement cannot be recognised without. */
export type ReimbursementFact = "who-paid-up-front" | "who-repays" | "item";

export type Refusal =
  | { readonly reason: "amount-not-positive" }
  | { readonly reason: "same-party" }
  | { readonly reason: "duplicate-id"; readonly id: string }
  | { readonly reason: "unknown-payment"; readonly id: string }
  | { readonly reason: "unknown-obligation"; readonly id: string }
  | { readonly reason: "unknown-allocation"; readonly id: string }
  | { readonly reason: "other-job" }
  | { readonly reason: "job-already-confirmed"; readonly job: string }
  | { readonly reason: "exceeds-available"; readonly available: Centavos }
  | { readonly reason: "exceeds-open-balance"; readonly open: Centavos }
  | { readonly reason: "reimbursement-incomplete"; readonly missing: readonly ReimbursementFact[] }
  | { readonly reason: "malformed"; readonly field: ItemField | PaymentField }
  | { readonly reason: "unknown-item"; readonly id: string }
  | { readonly reason: "item-of-another-job"; readonly job: string }
  | { readonly reason: "item-rested-on"; readonly item: string; readonly obligation: string }
  | { readonly reason: "payment-changed"; readonly payment: string }
  | { readonly reason: "obligation-changed"; readonly obligation: string }
  | { readonly reason: "obligation-rested-on"; readonly obligation: string; readonly allocation: string }
  | { readonly reason: "allocation-changed"; readonly allocation: string }
  | { readonly reason: "allocation-withdrawn"; readonly allocation: string }
  | { readonly reason: "job-changed"; readonly payment: string; readonly job: string | undefined }
  | {
      readonly reason: "payment-rested-on";
      readonly payment: string;
      readonly record: OnPayment;
      readonly id: string;
    };

/** A request to be repaid, as far as it is known. A receipt alone does not say who paid or who repays. */
export type ReimbursementRequest = {
  readonly id: string;
  readonly amount: Centavos;
  readonly paidUpFrontBy: string | undefined;
  readonly repaidBy: string | undefined;
  readonly item: string | undefined;
  readonly job: string;
};

export const emptyLedger: Ledger = {
  items: [],
  payments: [],
  obligations: [],
  allocations: [],
  withdrawals: [],
  refunds: [],
  bankEvidence: [],
};

/** The allocations in force: those made and not withdrawn. */
export function activeAllocations(ledger: Ledger): readonly Allocation[] {
  return ledger.allocations.filter((allocation) => !ledger.withdrawals.includes(allocation.id));
}

/** What the payment amounts to once its refunds are taken off. */
export function netAmount(ledger: Ledger, payment: Payment): Centavos {
  const refunded = ledger.refunds.filter((refund) => refund.payment === payment.id);
  return centavos(payment.amount - sum(refunded.map((refund) => refund.amount)));
}

/** How much of the payment is neither refunded nor allocated to any obligation. */
export function available(ledger: Ledger, payment: Payment): Centavos {
  const allocated = activeAllocations(ledger).filter((allocation) => allocation.payment === payment.id);
  return centavos(netAmount(ledger, payment) - sum(allocated.map((allocation) => allocation.amount)));
}

/** How much of the obligation no payment has been allocated to yet. */
export function openBalance(ledger: Ledger, obligation: Obligation): Centavos {
  const allocated = activeAllocations(ledger).filter((allocation) => allocation.obligation === obligation.id);
  return centavos(obligation.amount - sum(allocated.map((allocation) => allocation.amount)));
}

/** Records a payment, with documents of SHA-256 hashes, none twice. */
export function recordPayment(ledger: Ledger, payment: Payment): Outcome<Ledger, Refusal> {
  const refusal: Refusal | undefined =
    refusalToRecord(ledger.payments, payment, payment.payer, payment.receiver) ??
    (payment.statedDay !== undefined && (payment.origin !== "statement" || !isDay(payment.statedDay))
      ? { reason: "malformed", field: "statedDay" }
      : undefined) ??
    (areHashes(payment.documents) ? undefined : { reason: "malformed", field: "documents" });
  return refusal ? refused(refusal) : accepted({ ...ledger, payments: [...ledger.payments, payment] });
}

/**
 * Takes out the payment recorded as `payment`, as undoing the decision that recorded it does. Refused when the ledger
 * holds no payment of its id; when a record names it: an allocation, in force or withdrawn, since the ledger keeps
 * every allocation ever made as its history; a refund; or a bank evidence, current or earlier; or when the one it holds
 * is no longer exactly `payment`, as when its job was confirmed since. What rests on it is said before how it changed:
 * a job confirmed to put the payment towards an obligation is taken back with that allocation (`unassignJob`), so the
 * allocation is what is undone first. A closed settlement counts a payment only through its allocations, so a payment
 * a settlement counts is never taken out either.
 */
export function removePayment(ledger: Ledger, payment: Payment): Outcome<Ledger, Refusal> {
  const kept = ledger.payments.find((each) => each.id === payment.id);
  if (kept === undefined) {
    return refused({ reason: "unknown-payment", id: payment.id });
  }
  const resting = recordOnPayment(ledger, payment.id);
  if (resting !== undefined) {
    return refused({ reason: "payment-rested-on", payment: payment.id, ...resting });
  }
  if (!samePayment(kept, payment)) {
    return refused({ reason: "payment-changed", payment: payment.id });
  }
  return accepted({ ...ledger, payments: ledger.payments.filter((each) => each !== kept) });
}

/** The first payment, else the first obligation, of which `party` is one of the two parties, if any. */
export function recordOfParty(
  ledger: Ledger,
  party: string,
): { readonly record: "payment" | "obligation"; readonly id: string } | undefined {
  const payment = ledger.payments.find(({ payer, receiver }) => payer === party || receiver === party);
  if (payment !== undefined) {
    return { record: "payment", id: payment.id };
  }
  const obligation = ledger.obligations.find(({ debtor, creditor }) => debtor === party || creditor === party);
  return obligation === undefined ? undefined : { record: "obligation", id: obligation.id };
}

/** Records an obligation. A reimbursement is recorded only for an item of its own job that the ledger holds. */
export function recordObligation(ledger: Ledger, obligation: Obligation): Outcome<Ledger, Refusal> {
  const refusal =
    refusalToRecord(ledger.obligations, obligation, obligation.debtor, obligation.creditor) ??
    refusalOfItem(ledger.items, obligation);
  return refusal ? refused(refusal) : accepted({ ...ledger, obligations: [...ledger.obligations, obligation] });
}

/**
 * Takes out the obligation recorded as `obligation`, as undoing the decision that recorded it does. Refused when the
 * ledger holds no obligation of its id; when the one it holds is no longer exactly `obligation`; or when an allocation
 * names it, in force or withdrawn, since the ledger keeps every allocation ever made as its history, naming the first.
 * An allocation is the one record of the ledger that names an obligation: a refund names a payment. The proposal that recorded an
 * obligation checks for closed settlement lines before taking it out, as settlements live beside the ledger.
 */
export function removeObligation(ledger: Ledger, obligation: Obligation): Outcome<Ledger, Refusal> {
  const kept = ledger.obligations.find((each) => each.id === obligation.id);
  if (kept === undefined) {
    return refused({ reason: "unknown-obligation", id: obligation.id });
  }
  if (!sameObligation(kept, obligation)) {
    return refused({ reason: "obligation-changed", obligation: obligation.id });
  }
  const resting = ledger.allocations.find((each) => each.obligation === obligation.id);
  if (resting !== undefined) {
    return refused({ reason: "obligation-rested-on", obligation: obligation.id, allocation: resting.id });
  }
  return accepted({ ...ledger, obligations: ledger.obligations.filter((each) => each !== kept) });
}

/**
 * Records a purchase made for a job, with each field well formed: a description and a supplier's name not blank and at
 * most as long as a reading's, a day that is a real one, a tax number of 11 or 14 digits, and evidence of SHA-256
 * hashes, none twice. It records no payment and no obligation.
 */
export function recordItem(ledger: Ledger, item: Item): Outcome<Ledger, Refusal> {
  if (item.amount <= 0) {
    return refused({ reason: "amount-not-positive" });
  }
  const field = malformedField(item);
  if (field !== undefined) {
    return refused({ reason: "malformed", field });
  }
  if (ledger.items.some((each) => each.id === item.id)) {
    return refused({ reason: "duplicate-id", id: item.id });
  }
  return accepted({ ...ledger, items: [...ledger.items, item] });
}

/**
 * Takes an item out of the ledger, as undoing the decision that recorded it does. Refused when the ledger holds no item
 * of that id, or when something rests on it: a reimbursement that points at it, the one record of the ledger that
 * refers to an item. Such an obligation is taken out first (`removeObligation`) for the item to go.
 */
export function removeItem(ledger: Ledger, id: string): Outcome<Ledger, Refusal> {
  if (!ledger.items.some((each) => each.id === id)) {
    return refused({ reason: "unknown-item", id });
  }
  const resting = ledger.obligations.find(({ purpose }) => purpose.kind === "reimbursement" && purpose.item === id);
  if (resting !== undefined) {
    return refused({ reason: "item-rested-on", item: id, obligation: resting.id });
  }
  return accepted({ ...ledger, items: ledger.items.filter((each) => each.id !== id) });
}

/** Confirms the job of a payment that had none. A payment already confirmed to a job keeps it. */
export function assignJob(ledger: Ledger, paymentId: string, job: string): Outcome<Ledger, Refusal> {
  const payment = ledger.payments.find((entry) => entry.id === paymentId);
  if (payment === undefined) {
    return refused({ reason: "unknown-payment", id: paymentId });
  }
  if (payment.job !== undefined) {
    return refused({ reason: "job-already-confirmed", job: payment.job });
  }
  const payments = ledger.payments.map((entry) => (entry === payment ? { ...payment, job } : entry));
  return accepted({ ...ledger, payments });
}

/**
 * Takes back the confirmation of the job of the payment `paymentId`, as undoing the decision that confirmed it does: the
 * payment is confirmed to no job again, and nothing else changes. Refused when the ledger holds no payment of that id;
 * when its job is not `job` any more, saying the job it has; and while an allocation names it, in force or withdrawn,
 * naming the first in the ledger's order, since `allocate` rested on the job confirmed.
 */
export function unassignJob(ledger: Ledger, paymentId: string, job: string): Outcome<Ledger, Refusal> {
  const payment = ledger.payments.find((entry) => entry.id === paymentId);
  if (payment === undefined) {
    return refused({ reason: "unknown-payment", id: paymentId });
  }
  if (payment.job !== job) {
    return refused({ reason: "job-changed", payment: paymentId, job: payment.job });
  }
  const resting = ledger.allocations.find((each) => each.payment === paymentId);
  if (resting !== undefined) {
    return refused({ reason: "payment-rested-on", payment: paymentId, record: "allocation", id: resting.id });
  }
  const payments = ledger.payments.map((entry) => (entry === payment ? { ...payment, job: undefined } : entry));
  return accepted({ ...ledger, payments });
}

/** Turns a reimbursement request into an obligation, once it says who paid up front, who repays and for which item. */
export function reimbursement(request: ReimbursementRequest): Outcome<Obligation, Refusal> {
  const { id, amount, paidUpFrontBy, repaidBy, item, job } = request;
  if (isNamed(paidUpFrontBy) && isNamed(repaidBy) && isNamed(item)) {
    return accepted({
      id,
      debtor: repaidBy,
      creditor: paidUpFrontBy,
      amount,
      job,
      purpose: { kind: "reimbursement", item },
    });
  }
  const facts: readonly (readonly [ReimbursementFact, string | undefined])[] = [
    ["who-paid-up-front", paidUpFrontBy],
    ["who-repays", repaidBy],
    ["item", item],
  ];
  const missing = facts.filter(([, value]) => !isNamed(value)).map(([fact]) => fact);
  return refused({ reason: "reimbursement-incomplete", missing });
}

/**
 * Puts part of a payment towards an obligation of the same job, within what the payment has available and the
 * obligation has open.
 */
export function allocate(ledger: Ledger, allocation: Allocation): Outcome<Ledger, Refusal> {
  if (allocation.amount <= 0) {
    return refused({ reason: "amount-not-positive" });
  }
  if (ledger.allocations.some((entry) => entry.id === allocation.id)) {
    return refused({ reason: "duplicate-id", id: allocation.id });
  }
  const payment = ledger.payments.find((entry) => entry.id === allocation.payment);
  if (payment === undefined) {
    return refused({ reason: "unknown-payment", id: allocation.payment });
  }
  const obligation = ledger.obligations.find((entry) => entry.id === allocation.obligation);
  if (obligation === undefined) {
    return refused({ reason: "unknown-obligation", id: allocation.obligation });
  }
  if (payment.job !== obligation.job) {
    return refused({ reason: "other-job" });
  }
  const stillAvailable = available(ledger, payment);
  if (allocation.amount > stillAvailable) {
    return refused({ reason: "exceeds-available", available: stillAvailable });
  }
  const open = openBalance(ledger, obligation);
  if (allocation.amount > open) {
    return refused({ reason: "exceeds-open-balance", open });
  }
  return accepted({ ...ledger, allocations: [...ledger.allocations, allocation] });
}

/** Takes an allocation out of force. It stays in the record, and its identifier is not used again. */
export function withdraw(ledger: Ledger, allocationId: string): Outcome<Ledger, Refusal> {
  if (!activeAllocations(ledger).some((allocation) => allocation.id === allocationId)) {
    return refused({ reason: "unknown-allocation", id: allocationId });
  }
  return accepted({ ...ledger, withdrawals: [...ledger.withdrawals, allocationId] });
}

/**
 * Takes out the allocation recorded as `allocation`, as undoing the decision that made it does, so that its payment has
 * that much available again and its obligation that much open, and the ledger is as it was before it was made; unlike
 * `withdraw`, which keeps it in the record for good. Refused when the ledger holds no allocation of its id; when the one
 * it holds is no longer exactly `allocation`, its payment, its obligation or its amount being another; and when it was
 * withdrawn, since a withdrawal is the one record of the ledger that names an allocation and the ledger's history of
 * it. The proposal that made an allocation checks for closed settlement lines before taking it out, as settlements
 * live beside the ledger.
 */
export function removeAllocation(ledger: Ledger, allocation: Allocation): Outcome<Ledger, Refusal> {
  const kept = ledger.allocations.find((each) => each.id === allocation.id);
  if (kept === undefined) {
    return refused({ reason: "unknown-allocation", id: allocation.id });
  }
  if (
    kept.payment !== allocation.payment ||
    kept.obligation !== allocation.obligation ||
    kept.amount !== allocation.amount
  ) {
    return refused({ reason: "allocation-changed", allocation: allocation.id });
  }
  if (ledger.withdrawals.includes(allocation.id)) {
    return refused({ reason: "allocation-withdrawn", allocation: allocation.id });
  }
  return accepted({ ...ledger, allocations: ledger.allocations.filter((each) => each !== kept) });
}

/** Records money going back to the payer, out of what the payment still has available. */
export function recordRefund(ledger: Ledger, refund: Refund): Outcome<Ledger, Refusal> {
  if (refund.amount <= 0) {
    return refused({ reason: "amount-not-positive" });
  }
  if (ledger.refunds.some((entry) => entry.id === refund.id)) {
    return refused({ reason: "duplicate-id", id: refund.id });
  }
  const payment = ledger.payments.find((entry) => entry.id === refund.payment);
  if (payment === undefined) {
    return refused({ reason: "unknown-payment", id: refund.payment });
  }
  const stillAvailable = available(ledger, payment);
  if (refund.amount > stillAvailable) {
    return refused({ reason: "exceeds-available", available: stillAvailable });
  }
  return accepted({ ...ledger, refunds: [...ledger.refunds, refund] });
}

/** A kind of record that names a payment. */
export type OnPayment = "allocation" | "refund" | "bank-evidence";

/** The first allocation, else refund, else bank evidence, that names the payment `id`, if any. */
function recordOnPayment(ledger: Ledger, id: string): { readonly record: OnPayment; readonly id: string } | undefined {
  const records: readonly (readonly [OnPayment, readonly { readonly id: string; readonly payment: string }[]])[] = [
    ["allocation", ledger.allocations],
    ["refund", ledger.refunds],
    ["bank-evidence", ledger.bankEvidence],
  ];
  for (const [record, entries] of records) {
    const naming = entries.find((each) => each.payment === id);
    if (naming !== undefined) {
      return { record, id: naming.id };
    }
  }
  return undefined;
}

/** Whether two payments are the same in every field, their documents in the same order. */
export function samePayment(left: Payment, right: Payment): boolean {
  return (
    left.payer === right.payer &&
    left.receiver === right.receiver &&
    left.amount === right.amount &&
    left.job === right.job &&
    left.origin === right.origin &&
    left.statedDay === right.statedDay &&
    left.documents.length === right.documents.length &&
    left.documents.every((hash, index) => hash === right.documents[index])
  );
}

/**
 * Whether two obligations are the same in every field: the debtor, the creditor, the amount, the job, and the purpose,
 * a reimbursement's item included.
 */
export function sameObligation(left: Obligation, right: Obligation): boolean {
  return (
    JSON.stringify(left.plan) === JSON.stringify(right.plan) &&
    left.debtor === right.debtor &&
    left.creditor === right.creditor &&
    left.amount === right.amount &&
    left.job === right.job &&
    left.purpose.kind === right.purpose.kind &&
    itemOf(left.purpose) === itemOf(right.purpose)
  );
}

/** The item a reimbursement points at; none for any other purpose. */
function itemOf(purpose: Purpose): string | undefined {
  return purpose.kind === "reimbursement" ? purpose.item : undefined;
}

type Entry = { readonly id: string; readonly amount: Centavos };

function refusalToRecord(recorded: readonly Entry[], entry: Entry, from: string, to: string): Refusal | undefined {
  if (entry.amount <= 0) {
    return { reason: "amount-not-positive" };
  }
  if (from === to) {
    return { reason: "same-party" };
  }
  if (recorded.some((other) => other.id === entry.id)) {
    return { reason: "duplicate-id", id: entry.id };
  }
  return undefined;
}

/** Why a reimbursement cannot be recorded for the item it points at: the ledger holds none, or one of another job. */
function refusalOfItem(items: readonly Item[], obligation: Obligation): Refusal | undefined {
  const { purpose, job } = obligation;
  if (purpose.kind !== "reimbursement") {
    return undefined;
  }
  const item = items.find((each) => each.id === purpose.item);
  if (item === undefined) {
    return { reason: "unknown-item", id: purpose.item };
  }
  return item.job === job ? undefined : { reason: "item-of-another-job", job: item.job };
}

/** The first field of an item that is not well formed, in the order of the item's fields, if any. */
function malformedField(item: Item): ItemField | undefined {
  const { description, day, supplierName, supplierTaxNumber, evidence } = item;
  const rules: readonly (readonly [ItemField, boolean])[] = [
    ["description", isBounded(description, longestDescription)],
    ["day", day === undefined || isDay(day)],
    ["supplierName", supplierName === undefined || isBounded(supplierName, longestName)],
    ["supplierTaxNumber", supplierTaxNumber === undefined || /^(\d{11}|\d{14})$/.test(supplierTaxNumber)],
    ["evidence", areHashes(evidence)],
  ];
  return rules.find(([, holds]) => !holds)?.[0];
}

/** Whether each of `hashes` is a SHA-256 in lowercase hex, and none comes twice. */
function areHashes(hashes: readonly string[]): boolean {
  return hashes.every((hash, index) => sha256.test(hash) && hashes.indexOf(hash) === index);
}

function isNamed(value: string | undefined): value is string {
  return value !== undefined && value.trim() !== "";
}

function isBounded(text: string, longest: number): boolean {
  return text.trim() !== "" && text.length <= longest;
}
