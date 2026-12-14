import type { LeftOut, Movement } from "../core/bank.ts";
import {
  type Check,
  fieldOf,
  invalidField,
  invalidRow,
  isCount,
  isText,
  oneOf,
  parsed,
  type Unexpected,
  unexpected,
} from "../core/fields.ts";
import { centavos } from "../core/money.ts";
import { accepted, type Outcome, refused } from "../core/outcome.ts";
import type { Run, Unanswered } from "./run.ts";

/** The movements of a whole period, and how the read went. */
export type Reading = {
  readonly movements: readonly Movement[];
  readonly pendingCards: readonly Movement[];
  readonly leftOut: LeftOut;
  readonly pages: number;
  readonly rows: number;
};

/** What the read of a period asks for: the days from `from` to `to`, on the given accounts, or on all when none. */
export type Period = { readonly from: string; readonly to: string; readonly accounts: readonly string[] };

/** Saldo's latest synchronisation with the bank. Only a completed one says up to when the statement is available. */
export type LatestSync =
  | { readonly status: "completed"; readonly completedAt: string }
  | { readonly status: "running" | "failed" | "never" };

/** What the preflight found: Saldo can be read, and this is how its latest synchronisation went. */
export type Preflight = { readonly latestSync: LatestSync };

/** Why a read is not known to cover the whole period. */
export type Incompleteness =
  | "limit-not-as-asked"
  | "offset-not-as-asked"
  | "total-changed"
  | "rows-differ-from-total"
  | "repeated-transaction"
  | "changed-during-read";

/** What stopped the connector, named so a person can act on it. */
export type Problem =
  | { readonly problem: Unanswered }
  | { readonly problem: "no-read-only-mode" }
  | { readonly problem: "database-needs-migrating" }
  | { readonly problem: "refused"; readonly code: string; readonly message: string }
  | { readonly problem: "not-json" }
  | Unexpected
  | { readonly problem: "incomplete"; readonly reason: Incompleteness };

type Row = {
  readonly id: string;
  readonly date: string;
  readonly amount: number;
  readonly transactionType: "CREDIT" | "DEBIT";
  readonly currency: string;
  readonly status: "POSTED" | "PENDING";
  readonly isForecast: 0 | 1;
  readonly accountId: string;
  readonly description: string;
  readonly importedDescription: string;
  readonly counterparty: string | null;
  readonly accountType: "BANK" | "CREDIT";
  readonly rail: string | null;
  readonly classification: string | null;
};

type Page = { readonly total: number; readonly rows: readonly Row[] };

const pageSize = 500;

const pageChecks: readonly Check[] = [
  ["total", isCount],
  ["rows", Array.isArray],
];

const rowChecks: readonly Check[] = [
  ["id", isText],
  ["date", isInstant],
  ["amount", isAmount],
  ["transactionType", oneOf("CREDIT", "DEBIT")],
  ["currency", isText],
  ["status", oneOf("POSTED", "PENDING")],
  ["isForecast", oneOf(0, 1)],
  ["accountId", isText],
  ["description", isText],
  ["importedDescription", isText],
  ["counterparty", isTextOrNull],
  ["accountType", oneOf("BANK", "CREDIT")],
  ["rail", isTextOrNull],
  ["classification", isTextOrNull],
];

const errorChecks: readonly Check[] = [
  ["code", isText],
  ["message", isText],
];

/**
 * Checks that Saldo is installed, runs in its read-only mode and answers as expected, and says how its latest
 * synchronisation went.
 */
export async function preflight(run: Run): Promise<Outcome<Preflight, Problem>> {
  const status = await ask(run, ["status"]);
  return status.ok ? preflightIn(status.value) : status;
}

/**
 * Reads a period as `readPeriod` does, after the preflight, and keeps the read only if Saldo stood still while it was
 * made: its status must be the same before and after. Saldo writes what a synchronisation brings all at once, together
 * with the run's completion, so an unchanged status means no page was read from a different set of transactions.
 */
export async function readSettled(run: Run, period: Period): Promise<Outcome<Reading & Preflight, Problem>> {
  const before = await ask(run, ["status"]);
  if (!before.ok) {
    return before;
  }
  const checked = preflightIn(before.value);
  if (!checked.ok) {
    return checked;
  }
  const reading = await readPeriod(run, period);
  if (!reading.ok) {
    return reading;
  }
  const after = await ask(run, ["status"]);
  if (!after.ok) {
    return after;
  }
  return JSON.stringify(after.value) === JSON.stringify(before.value)
    ? accepted({ ...reading.value, ...checked.value })
    : refused({ problem: "incomplete", reason: "changed-during-read" });
}

function preflightIn(status: unknown): Outcome<Preflight, Problem> {
  if (!isText(fieldOf(status, "readOnly.turnedOnBy"))) {
    return refused({ problem: "no-read-only-mode" });
  }
  const sync = fieldOf(status, "latestSync");
  if (sync === null) {
    return accepted({ latestSync: { status: "never" } });
  }
  const latest = fieldOf(sync, "status");
  if (latest === "running" || latest === "failed") {
    return accepted({ latestSync: { status: latest } });
  }
  if (latest !== "completed") {
    return refused(unexpected("latestSync.status"));
  }
  const completedAt = fieldOf(sync, "completedAt");
  return isTime(completedAt)
    ? accepted({ latestSync: { status: latest, completedAt } })
    : refused(unexpected("latestSync.completedAt"));
}

/**
 * Reads every transaction of the period, a page at a time, and keeps BRL card authorizations apart from posted movements. The read
 * is refused, with no movements, unless every page agrees it brought each transaction of the period exactly once. It
 * cannot tell whether Saldo changed between two pages: `readSettled` can, and is the one to use for what is kept.
 */
export async function readPeriod(run: Run, period: Period): Promise<Outcome<Reading, Problem>> {
  const first = await readPage(run, period, 0);
  if (!first.ok) {
    return first;
  }
  const pages = [first.value];
  while (pages.length * pageSize < first.value.total) {
    const next = await readPage(run, period, pages.length * pageSize);
    if (!next.ok) {
      return next;
    }
    pages.push(next.value);
  }
  const rows = pages.flatMap((page) => page.rows);
  const incompleteness = incompletenessOf(first.value.total, pages, rows);
  return incompleteness === undefined
    ? accepted({ ...movementsOf(rows), pages: pages.length, rows: rows.length })
    : refused({ problem: "incomplete", reason: incompleteness });
}

/** Asks Saldo, always in its read-only mode and for JSON, and returns its answer or what it refused. */
async function ask(run: Run, command: readonly string[]): Promise<Outcome<unknown, Problem>> {
  const ran = await run(["--json", "--read-only", ...command]);
  if (!ran.ok) {
    return refused({ problem: ran.refusal });
  }
  const { exitCode, stdout, stderr } = ran.value;
  return exitCode === 0 ? parsed(stdout) : refusalIn(stderr);
}

/** What Saldo refused, from the error it prints on stderr when it does not end well. */
function refusalIn(stderr: string): Outcome<never, Problem> {
  const envelope = parsed(stderr);
  if (!envelope.ok) {
    return envelope;
  }
  const error = fieldOf(envelope.value, "error");
  const invalid = invalidField(error, errorChecks);
  if (invalid !== undefined) {
    return refused(unexpected(`error.${invalid}`));
  }
  const { code, message } = error as { readonly code: string; readonly message: string };
  if (code === "CONFLICT") {
    return refused({ problem: "database-needs-migrating" });
  }
  if (message.includes("unknown option '--read-only'")) {
    return refused({ problem: "no-read-only-mode" });
  }
  return refused({ problem: "refused", code, message });
}

async function readPage(run: Run, period: Period, offset: number): Promise<Outcome<Page, Problem>> {
  const answer = await ask(run, [
    "transaction",
    "list",
    "--from",
    period.from,
    "--to",
    period.to,
    ...period.accounts.flatMap((account) => ["--account", account]),
    "--limit",
    String(pageSize),
    "--offset",
    String(offset),
    "--sort",
    "date",
    "--dir",
    "asc",
  ]);
  if (!answer.ok) {
    return answer;
  }
  const invalid = invalidField(answer.value, pageChecks);
  if (invalid !== undefined) {
    return refused(unexpected(invalid));
  }
  if (fieldOf(answer.value, "limit") !== pageSize) {
    return refused({ problem: "incomplete", reason: "limit-not-as-asked" });
  }
  if (fieldOf(answer.value, "offset") !== offset) {
    return refused({ problem: "incomplete", reason: "offset-not-as-asked" });
  }
  const page = answer.value as { readonly total: number; readonly rows: readonly unknown[] };
  const invalidInRow = invalidRow(page.rows, rowChecks, "rows", offset);
  return invalidInRow === undefined ? accepted(page as Page) : refused(unexpected(invalidInRow));
}

function incompletenessOf(total: number, pages: readonly Page[], rows: readonly Row[]): Incompleteness | undefined {
  if (pages.some((page) => page.total !== total)) {
    return "total-changed";
  }
  if (rows.length !== total) {
    return "rows-differ-from-total";
  }
  if (new Set(rows.map((row) => row.id)).size !== rows.length) {
    return "repeated-transaction";
  }
  return undefined;
}

function movementsOf(rows: readonly Row[]): Pick<Reading, "movements" | "pendingCards" | "leftOut"> {
  const reasons = rows.map(reasonLeftOut);
  const count = (reason: keyof LeftOut) => reasons.filter((each) => each === reason).length;
  return {
    movements: rows.filter((_, index) => reasons[index] === undefined).map(movementOf),
    pendingCards: rows
      .filter(
        (row, index) =>
          reasons[index] === "pending" &&
          row.accountType === "CREDIT" &&
          row.transactionType === "DEBIT" &&
          row.currency === "BRL",
      )
      .map(movementOf),
    leftOut: { forecast: count("forecast"), pending: count("pending"), otherCurrency: count("otherCurrency") },
  };
}

function reasonLeftOut(row: Row): keyof LeftOut | undefined {
  if (row.isForecast === 1) {
    return "forecast";
  }
  if (row.status === "PENDING") {
    return "pending";
  }
  return row.currency === "BRL" ? undefined : "otherCurrency";
}

function movementOf(row: Row): Movement {
  return {
    source: "saldo",
    transaction: row.id,
    account: row.accountId,
    date: row.date,
    amount: centavos(inCentavos(row.amount)),
    direction: row.transactionType === "CREDIT" ? "in" : "out",
    description: row.description,
    bankDescription: row.importedDescription,
    counterparty: row.counterparty ?? undefined,
    accountKind: row.accountType === "BANK" ? "bank" : "card",
    rail: row.rail ?? undefined,
    classification: row.classification ?? undefined,
  };
}

/** Text, empty or not, as Saldo wrote it, or `null` where it gives none. */
function isTextOrNull(value: unknown): boolean {
  return value === null || isText(value);
}

/** An instant as Saldo writes it for a transaction: `2026-01-09T17:40:01.051Z`. */
function isInstant(value: unknown): boolean {
  const time = Date.parse(String(value));
  return !Number.isNaN(time) && new Date(time).toISOString() === value;
}

/** A time Saldo wrote in any form a date can be read from, such as `2026-01-10T11:58:41.507112+00:00`. */
function isTime(value: unknown): value is string {
  return isText(value) && !Number.isNaN(Date.parse(value));
}

/** A positive amount in reais with at most two decimals, that a whole number of centavos holds exactly. */
function isAmount(value: unknown): boolean {
  const cents = inCentavos(Number(value));
  return cents > 0 && Number.isSafeInteger(cents) && cents / 100 === value;
}

function inCentavos(reais: number): number {
  return Math.round(reais * 100);
}
