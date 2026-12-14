import type { Centavos } from "./money.ts";
import { accepted, type Outcome, refused } from "./outcome.ts";

/** Details shared by a posting and a pending card purchase in reais on one bank account, as its source reported it. */
export type Movement = {
  readonly source: "saldo";
  /** The source's identifier for the transaction. Banks reissue transactions, so it is the key of an observation only. */
  readonly transaction: string;
  readonly account: string;
  /** The instant the source gives, as it gives it: `2026-01-09T17:40:01.051Z`. */
  readonly date: string;
  readonly amount: Centavos;
  /** Whether the money came into the account or went out of it. */
  readonly direction: "in" | "out";
  /** The description as the source shows it, which its owner or the source itself may have renamed. */
  readonly description: string;
  /** The bank's own text for the transaction, which nobody renames. */
  readonly bankDescription: string;
  readonly counterparty: string | undefined;
  /** Whether the account is a bank account or a credit card. */
  readonly accountKind: "bank" | "card" | undefined;
  /**
   * The payment rail as the bank names it, such as `PIX` or `PAGAMENTO_FATURA`: the bank's own vocabulary, kept as
   * written.
   */
  readonly rail: string | undefined;
  /**
   * What the source takes the movement for, such as `internal_transfer`: its own vocabulary, which its owner may have
   * corrected there.
   */
  readonly classification: string | undefined;
};

/**
 * Of some movements, how many are on bank accounts, how many on cards and how many on accounts of a kind not known yet,
 * and how many the source takes for something other than income or expense. One the source does not classify is not
 * counted in the last.
 */
export type MovementKinds = {
  readonly bank: number;
  readonly card: number;
  readonly kindNotKnown: number;
  readonly notIncomeOrExpense: number;
};

/** Rows outside the posted movements, by first applicable reason. Pending includes purchases kept separately. */
export type LeftOut = { readonly forecast: number; readonly pending: number; readonly otherCurrency: number };

/** What an import did to the observations in its range: of bank transactions here, of messages for a conversation. */
export type ImportResult = {
  /** Those not seen before. */
  readonly added: number;
  /** Those kept before that came with different content. */
  readonly changed: number;
  /** Those in the range, kept and present before, that the read no longer brought. */
  readonly missing: number;
  /** Those that were missing and that the read brought again. */
  readonly returned: number;
};

/**
 * One completed read of a range of days, from `from` to `to` inclusive, as the source counts days. `accounts` are those
 * asked for, all when empty. `at` is when the source was asked, and `availableUpTo` when it last completed a
 * synchronisation with the bank, if it says. `rows` and `leftOut` are how many rows it returned and how many of them
 * were not movements.
 */
export type BankImport = {
  readonly id: string;
  readonly source: Movement["source"];
  readonly from: string;
  readonly to: string;
  readonly accounts: readonly string[];
  readonly at: string;
  readonly availableUpTo: string | undefined;
  readonly rows: number;
  readonly leftOut: LeftOut;
  readonly result: ImportResult;
};

/**
 * What is kept about one bank transaction, under its source and transaction id. `missingSince` is the import that first
 * found it gone, while it is; `previous` holds the earlier contents it had under the same id, oldest first.
 */
export type Observation = {
  readonly movement: Movement;
  readonly firstImport: string;
  readonly missingSince: string | undefined;
  readonly previous: readonly Movement[];
};

/** Every import made and every bank transaction they brought. Nothing is ever removed from either. */
export type Bank = {
  readonly imports: readonly BankImport[];
  /** Posted BRL movements, the only observations eligible for totals and payment evidence. */
  readonly observations: readonly Observation[];
  /** Authorizations and their history, including those later posted or withdrawn. */
  readonly pendingCards: readonly Observation[];
};

/** A completed read to import: the import without its result, and the movements read. */
export type ImportRequest = Omit<BankImport, "result"> & {
  readonly movements: readonly Movement[];
  readonly pendingCards: readonly Movement[];
};

/** What makes a movement of a request inconsistent with the request. */
export type MovementFault =
  | "other-source"
  | "malformed-date"
  | "outside-range"
  | "outside-accounts"
  | "repeated-transaction"
  | "amount-not-positive"
  | "not-card-purchase";

export type ImportRefusal =
  | { readonly reason: "malformed-day"; readonly field: "from" | "to" }
  | { readonly reason: "range-reversed" }
  | { readonly reason: MovementFault; readonly transaction: string };

export const emptyBank: Bank = { imports: [], observations: [], pendingCards: [] };

/** What a read of the bank covers: a source, a range of days and some accounts, all when none. An import is one. */
export type Scope = Pick<BankImport, "source" | "from" | "to" | "accounts">;

const day = /^\d{4}-\d{2}-\d{2}$/;

const instant = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

type Condition = (request: ImportRequest, movement: Movement, index: number) => boolean;

/** Each fault, with what the movement at `index` of a request must hold not to have it, in the order checked. */
const conditions: readonly (readonly [MovementFault, Condition])[] = [
  ["other-source", (request, movement) => movement.source === request.source],
  ["malformed-date", (_request, movement) => instant.test(movement.date)],
  ["outside-range", withinDays],
  ["outside-accounts", onAccounts],
  [
    "repeated-transaction",
    (request, movement, index) => request.movements.findIndex((other) => sameTransaction(other, movement)) === index,
  ],
  ["amount-not-positive", (_request, movement) => movement.amount > 0],
];

/**
 * Keeps what a read of a range brought. A transaction not seen before becomes an observation; one already kept takes
 * the content read, keeping the earlier content if it differs, and is no longer missing. One in the range that the read
 * did not bring is marked missing since this import, never removed. Outside that range only the same id
 * changing state can retire a row. Repeating an import changes nothing. An inconsistent request is refused.
 */
export function recordImport(bank: Bank, request: ImportRequest): Outcome<Bank, ImportRefusal> {
  if (bank.imports.some((each) => each.id === request.id)) {
    return accepted(bank);
  }
  const refusal = refusalOf({ ...request, movements: [...request.movements, ...request.pendingCards] });
  if (refusal !== undefined) {
    return refused(refusal);
  }
  const { movements, pendingCards, ...made } = request;
  const posted = updated(bank.observations, made, movements, pendingCards);
  const pending = updated(bank.pendingCards, made, pendingCards, movements);
  return accepted({
    imports: [...bank.imports, { ...made, result: posted.result }],
    observations: posted.observations,
    pendingCards: pending.observations,
  });
}

/** Keep independent histories while a source id changes state, even if its posting date changes too. */
function updated(
  kept: readonly Observation[],
  scope: Omit<BankImport, "result">,
  current: readonly Movement[],
  other: readonly Movement[],
) {
  const pairs = kept.map((was) => ({ was, now: observed(was, scope, current, other) }));
  const added = current
    .filter((movement) => !kept.some((each) => sameTransaction(each.movement, movement)))
    .map((movement) => ({ movement, firstImport: scope.id, missingSince: undefined, previous: [] }));
  const result: ImportResult = {
    added: added.length,
    changed: pairs.filter(({ was, now }) => now.previous.length > was.previous.length).length,
    missing: pairs.filter(({ was, now }) => was.missingSince === undefined && now.missingSince !== undefined).length,
    returned: pairs.filter(({ was, now }) => was.missingSince !== undefined && now.missingSince === undefined).length,
  };
  return { observations: [...pairs.map(({ now }) => now), ...added], result };
}

/**
 * The movements kept of a range: those from its source, on its days and accounts, that the bank still brings, in the
 * order they are kept.
 */
export function keptIn(observations: readonly Observation[], scope: Scope): readonly Movement[] {
  return observations
    .filter((each) => each.missingSince === undefined && inScope(scope, each.movement))
    .map((each) => each.movement);
}

/** Counts `movements` by the kind of their account, and those the source takes for neither income nor expense. */
export function kindsOf(movements: readonly Movement[]): MovementKinds {
  const on = (kind: Movement["accountKind"]) => movements.filter((each) => each.accountKind === kind).length;
  return {
    bank: on("bank"),
    card: on("card"),
    kindNotKnown: on(undefined),
    notIncomeOrExpense: movements.filter(
      ({ classification }) =>
        classification !== undefined && classification !== "income" && classification !== "expense",
    ).length,
  };
}

function refusalOf(request: ImportRequest): ImportRefusal | undefined {
  const field = (["from", "to"] as const).find((each) => !day.test(request[each]));
  if (field !== undefined) {
    return { reason: "malformed-day", field };
  }
  if (request.from > request.to) {
    return { reason: "range-reversed" };
  }
  for (const [index, movement] of request.movements.entries()) {
    const fault = conditions.find(([, holds]) => !holds(request, movement, index));
    if (fault !== undefined) {
      return { reason: fault[0], transaction: movement.transaction };
    }
  }
  const invalid = request.pendingCards.find((card) => card.accountKind !== "card" || card.direction !== "out");
  return invalid === undefined ? undefined : { reason: "not-card-purchase", transaction: invalid.transaction };
}

/** The observation after a read of this state, and of the same ids in the other state. */
function observed(
  observation: Observation,
  request: Omit<BankImport, "result">,
  current: readonly Movement[],
  other: readonly Movement[],
): Observation {
  const matches = (each: Movement) => sameTransaction(each, observation.movement);
  const movement = current.find(matches);
  if (movement === undefined) {
    return inScope(request, observation.movement) || other.some(matches)
      ? { ...observation, missingSince: observation.missingSince ?? request.id }
      : observation;
  }
  const previous = sameContent(movement, observation.movement)
    ? observation.previous
    : [...observation.previous, observation.movement];
  return { ...observation, movement, missingSince: undefined, previous };
}

function inScope(scope: Scope, movement: Movement): boolean {
  return movement.source === scope.source && withinDays(scope, movement) && onAccounts(scope, movement);
}

/** Whether the movement's day, the first ten characters of its instant, is within the range. */
function withinDays(scope: Scope, movement: Movement): boolean {
  const of = movement.date.slice(0, 10);
  return scope.from <= of && of <= scope.to;
}

function onAccounts(scope: Scope, movement: Movement): boolean {
  return scope.accounts.length === 0 || scope.accounts.includes(movement.account);
}

function sameTransaction(left: Movement, right: Movement): boolean {
  return left.source === right.source && left.transaction === right.transaction;
}

function sameContent(left: Movement, right: Movement): boolean {
  const other: Readonly<Record<string, unknown>> = right;
  return Object.entries(left).every(([field, value]) => other[field] === value);
}
