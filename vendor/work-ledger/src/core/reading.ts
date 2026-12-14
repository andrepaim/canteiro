import { isDay } from "./days.ts";
import { type Centavos, centavos, sum } from "./money.ts";
import { accepted, type Outcome, refused } from "./outcome.ts";
import { mismatchOf, objectSchema, type Schema } from "./shape.ts";

/**
 * One thing a document may say, in one of three states: read, with its value and the excerpt, the words of the document
 * that say it; absent, because the document does not say it; or unreadable, because it is there but cannot be read.
 */
export type Field<Value> =
  | { readonly state: "read"; readonly value: Value; readonly excerpt: string }
  | { readonly state: "absent" | "unreadable" };

/**
 * What a document is: a receipt, when something was bought and paid or billed; a quote, when a price is offered and
 * nothing is bought yet, which must not count as spending; a proof of a transfer made; or something else.
 */
export type DocumentKind = "receipt" | "quote" | "payment-proof" | "other";

/** Who sold or received the money, or who bought or paid: a name, and a tax number (CPF or CNPJ). */
export type Party = { readonly name: Field<string>; readonly taxNumber: Field<string> };

/** One line of a document: what it is, its amount and the words of the document that say both. */
export type Line<Amount = Centavos> = {
  readonly description: string;
  readonly amount: Amount;
  readonly excerpt: string;
};

/**
 * What one document says, checked: amounts in centavos, the day as `YYYY-MM-DD`, each tax number as its 11 or 14 digits,
 * its lines, under `items`, none when the document shows none, and its remarks, what else it says that matters for the
 * books, such as when it is to be paid, each an excerpt of the document as it is written, in the document's order.
 */
export type Reading = {
  readonly kind: Field<DocumentKind>;
  readonly total: Field<Centavos>;
  readonly date: Field<string>;
  readonly receiver: Party;
  readonly payer: Party;
  readonly items: readonly Line[];
  readonly remarks: readonly string[];
};

/** What a reader says a document holds, before its content is checked: amounts as numbers, tax numbers as printed. */
export type Draft = Omit<Reading, "total" | "items"> & {
  readonly total: Field<number>;
  readonly items: readonly Line<number>[];
};

/** Why a reading was refused: the field, by its path in the reading, that breaks a rule. */
export type NotWellFormed = { readonly problem: "not-well-formed"; readonly field: string };

/** Why a value is not a draft written as JSON: the field, by its path, that is not of the draft's shape. */
export type OfAnotherShape = { readonly problem: "of-another-shape"; readonly field: string };

/**
 * Whether the items add up to the total: yes; no, with the items' sum minus the total, positive when the items come to
 * more; or not known, when there is no item or no total was read.
 */
export type Arithmetic =
  | { readonly itemsAddUp: "yes" | "unknown" }
  | { readonly itemsAddUp: "no"; readonly difference: Centavos };

/** The longest a name may be, in UTF-16 code units, which for Portuguese text are its characters. */
export const longestName = 200;

/** The longest an item's description may be. */
export const longestDescription = 200;

/** The longest an excerpt may be. */
export const longestExcerpt = 300;

/** The most items a reading may hold. */
export const mostItems = 100;

/** The most remarks a reading may hold, each at most `longestExcerpt` long. */
export const mostRemarks = 20;

/** The largest amount, R$ 1 billion in centavos, so that the sum of the most items is still exact. */
export const largestAmount = 100_000_000_000;

/** A rule of a reading: the field it is about, and whether the field holds to it. */
type Rule = readonly [field: string, holds: boolean];

/**
 * The reading `draft` describes, when every field holds to the rules: an amount is a whole number of centavos above
 * zero and at most `largestAmount`; a day is a real one; a tax number has 11 or 14 digits once its dots, dashes,
 * slashes and spaces are removed, and is kept as those digits; a name, a description, an excerpt and a remark are not
 * blank and not longer than their bounds; and there are at most `mostItems` items and `mostRemarks` remarks. Otherwise
 * it is refused whole, by the first field at fault, and nothing in it is repaired.
 */
export function checkedReading(draft: Draft): Outcome<Reading, NotWellFormed> {
  const fault = rulesOf(draft).find(([, holds]) => !holds);
  if (fault !== undefined) {
    return refused({ problem: "not-well-formed", field: fault[0] });
  }
  return accepted({
    ...draft,
    total: mapped(draft.total, centavos),
    receiver: partyOf(draft.receiver),
    payer: partyOf(draft.payer),
    items: draft.items.map((item) => ({ ...item, amount: centavos(item.amount) })),
  });
}

/**
 * The shape of a draft, and so of a reading, written as JSON: the kind, the total, the date, the receiver and the payer
 * with their names and tax numbers, each `{ state: "read", value, excerpt }` or `{ state: "absent" | "unreadable" }`,
 * the items, and the remarks as texts. A reader asks the model for its answer in this shape.
 */
export function draftSchema(): Schema {
  const text: Schema = { type: "string" };
  const integer: Schema = { type: "integer" };
  const field = (value: Schema): Schema => ({
    anyOf: [
      objectSchema({ state: { type: "string", enum: ["read"] }, value, excerpt: text }),
      objectSchema({ state: { type: "string", enum: ["absent", "unreadable"] } }),
    ],
  });
  const party = objectSchema({ name: field(text), taxNumber: field(text) });
  return objectSchema({
    kind: field({ type: "string", enum: ["receipt", "quote", "payment-proof", "other"] }),
    total: field(integer),
    date: field(text),
    receiver: party,
    payer: party,
    items: { type: "array", items: objectSchema({ description: text, amount: integer, excerpt: text }) },
    remarks: { type: "array", items: text },
  });
}

/**
 * The reading `value` holds, as `JSON.parse` gives back a reading kept as JSON: refused by the first field that is not
 * of the draft's shape, or else checked as `checkedReading` checks a draft.
 */
export function readingOf(value: unknown): Outcome<Reading, OfAnotherShape | NotWellFormed> {
  const field = mismatchOf(draftSchema(), value, "");
  return field === undefined ? checkedReading(value as Draft) : refused({ problem: "of-another-shape", field });
}

/** Whether the items of `reading` add up to its total, and by how much they do not. */
export function arithmeticOf(reading: Reading): Arithmetic {
  if (reading.items.length === 0 || reading.total.state !== "read") {
    return { itemsAddUp: "unknown" };
  }
  const difference = centavos(sum(reading.items.map((item) => item.amount)) - reading.total.value);
  return difference === 0 ? { itemsAddUp: "yes" } : { itemsAddUp: "no", difference };
}

/** Every rule of `draft`, in the order of its fields. */
function rulesOf(draft: Draft): readonly Rule[] {
  return [
    ...fieldRules("kind", draft.kind, () => true),
    ...fieldRules("total", draft.total, isAmount),
    ...fieldRules("date", draft.date, isDay),
    ...partyRules("receiver", draft.receiver),
    ...partyRules("payer", draft.payer),
    ["items", draft.items.length <= mostItems],
    ...draft.items.flatMap((item, index): readonly Rule[] => [
      [`items[${index}].description`, isBounded(item.description, longestDescription)],
      [`items[${index}].amount`, isAmount(item.amount)],
      [`items[${index}].excerpt`, isBounded(item.excerpt, longestExcerpt)],
    ]),
    ["remarks", draft.remarks.length <= mostRemarks],
    ...draft.remarks.map((remark, index): Rule => [`remarks[${index}]`, isBounded(remark, longestExcerpt)]),
  ];
}

/** The rules of a field: none unless it was read, and then its value's and its excerpt's. */
function fieldRules<Value>(path: string, field: Field<Value>, valid: (value: Value) => boolean): readonly Rule[] {
  return field.state === "read"
    ? [
        [`${path}.value`, valid(field.value)],
        [`${path}.excerpt`, isBounded(field.excerpt, longestExcerpt)],
      ]
    : [];
}

function partyRules(path: string, party: Party): readonly Rule[] {
  return [
    ...fieldRules(`${path}.name`, party.name, (name) => isBounded(name, longestName)),
    ...fieldRules(`${path}.taxNumber`, party.taxNumber, (taxNumber) => /^(\d{11}|\d{14})$/.test(digitsOf(taxNumber))),
  ];
}

function partyOf(party: Party): Party {
  return { name: party.name, taxNumber: mapped(party.taxNumber, digitsOf) };
}

/** The field with its value changed, when it was read. */
function mapped<From, To>(field: Field<From>, change: (value: From) => To): Field<To> {
  return field.state === "read" ? { ...field, value: change(field.value) } : field;
}

function isAmount(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0 && value <= largestAmount;
}

function isBounded(text: string, longest: number): boolean {
  return text.trim() !== "" && text.length <= longest;
}

/** A tax number without its punctuation: the dots, dashes and slashes CPFs and CNPJs are printed with, and spaces. */
function digitsOf(taxNumber: string): string {
  return taxNumber.replace(/[\s./-]/g, "");
}
