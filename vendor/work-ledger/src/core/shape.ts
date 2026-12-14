import { fieldOf, isText } from "./fields.ts";

/**
 * The part of JSON Schema a shape is written in, as OpenAI's strict mode takes it: an object requires all its properties
 * and allows no other, and alternatives are `anyOf`.
 */
export type Schema =
  | { readonly type: "string"; readonly enum?: readonly string[] }
  | { readonly type: "integer" }
  | { readonly type: "array"; readonly items: Schema }
  | ObjectSchema
  | { readonly anyOf: readonly Schema[] };

type ObjectSchema = {
  readonly type: "object";
  readonly properties: Readonly<Record<string, Schema>>;
  readonly required: readonly string[];
  readonly additionalProperties: false;
};

/**
 * The path of the first part of `value` that is not of `schema`'s shape, or nothing when all of it is. A property an
 * object lacks is named by its path, as is one the schema does not have.
 */
export function mismatchOf(schema: Schema, value: unknown, path: string): string | undefined {
  if ("anyOf" in schema) {
    return schema.anyOf.some((each) => mismatchOf(each, value, path) === undefined) ? undefined : path;
  }
  switch (schema.type) {
    case "string":
      return isText(value) && (schema.enum === undefined || schema.enum.includes(value)) ? undefined : path;
    case "integer":
      return Number.isSafeInteger(value) ? undefined : path;
    case "array":
      return Array.isArray(value)
        ? value.map((each, index) => mismatchOf(schema.items, each, `${path}[${index}]`)).find(isPath)
        : path;
    case "object":
      return objectMismatch(schema, value, path);
  }
}

/** The schema of an object that requires every one of `properties` and allows no other. */
export function objectSchema(properties: Readonly<Record<string, Schema>>): Schema {
  return { type: "object", properties, required: Object.keys(properties), additionalProperties: false };
}

function objectMismatch(schema: ObjectSchema, value: unknown, path: string): string | undefined {
  const at = (name: string) => (path === "" ? name : `${path}.${name}`);
  const inside = Object.entries(schema.properties)
    .map(([name, each]) => mismatchOf(each, fieldOf(value, name), at(name)))
    .find(isPath);
  if (inside !== undefined) {
    return inside;
  }
  // Every property held, so the value is an object.
  const other = Object.keys(value as object).find((name) => !Object.hasOwn(schema.properties, name));
  return other === undefined ? undefined : at(other);
}

function isPath(path: string | undefined): path is string {
  return path !== undefined;
}
