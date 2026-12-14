import { accepted, type Outcome, refused } from "./outcome.ts";

/** A field of an answer, by its path, with what its value must be for the answer to be read. */
export type Check = readonly [field: string, valid: (value: unknown) => boolean];

/** The problem of an answer whose `field` is not what is read. */
export type Unexpected = { readonly problem: "unexpected-answer"; readonly field: string };

/** The text of an answer read as JSON, or the problem of an answer that is not JSON. */
export function parsed(text: string): Outcome<unknown, { readonly problem: "not-json" }> {
  try {
    return accepted(JSON.parse(text) as unknown);
  } catch {
    return refused({ problem: "not-json" });
  }
}

/** The problem of an answer whose `field` is missing or holds something else than what is read. */
export function unexpected(field: string): Unexpected {
  return { problem: "unexpected-answer", field };
}

/** The value at `path`, field names joined by dots, when `value` and every record on the way to it have the field. */
export function fieldOf(value: unknown, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>(
      (held, field) =>
        typeof held === "object" && held !== null ? (held as Readonly<Record<string, unknown>>)[field] : undefined,
      value,
    );
}

/** The first field of `value` that fails its check. */
export function invalidField(value: unknown, checks: readonly Check[]): string | undefined {
  return checks.find(([field, valid]) => !valid(fieldOf(value, field)))?.[0];
}

/**
 * The path of the first field that fails its check in any of `rows`, with the row's position counted from `first`:
 * `rows[502].amount` names the field `amount` of the row at 502.
 */
export function invalidRow(
  rows: readonly unknown[],
  checks: readonly Check[],
  name: string,
  first: number,
): string | undefined {
  for (const [index, row] of rows.entries()) {
    const invalid = invalidField(row, checks);
    if (invalid !== undefined) {
      return `${name}[${first + index}].${invalid}`;
    }
  }
  return undefined;
}

/** Whether a field holds a whole number that counts something: zero or more. */
export function isCount(value: unknown): boolean {
  return Number.isSafeInteger(value) && Number(value) >= 0;
}

/** Whether a field holds text, empty or not. */
export function isText(value: unknown): value is string {
  return typeof value === "string";
}

/** A check that a field holds one of the `allowed` values exactly. */
export function oneOf(...allowed: readonly unknown[]): (value: unknown) => boolean {
  return (value) => allowed.includes(value);
}
