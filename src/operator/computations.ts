import { z } from "zod";
import type { ReadTool } from "../agent/contracts.ts";
import { identify } from "../application/assistant/intents.ts";
import { calculationGrants } from "./calculationGrants.ts";
import { allowsProjection, permittedSections } from "./computationAccess.ts";
import type { Computation } from "./computationTypes.ts";
import { lookups, type OperatorScope } from "./lookups.ts";
import { previewComputations } from "./previewComputations.ts";
import { queryComputations } from "./queryComputations.ts";
import { permission, type Rules } from "./registry.ts";
import type { Purpose, Recipe, ResultCard } from "./types.ts";

export type RequestScope = OperatorScope & {
  goal: string;
  unified?: boolean;
  purpose?: Purpose;
  otherRules?: Map<string, Rules>;
  binding?: string;
};
const handlers: Record<string, Computation> = { ...queryComputations, ...previewComputations };
const blocked = () => Error("Cálculo indisponível para estas fontes e permissões.");
const offsetSchema = z.int().min(0).max(100000);
const request = z.looseObject({
  operation: z.string().min(1),
  offset: offsetSchema.default(0),
  sections: z.array(z.string()).min(1).max(20).optional(),
});
const comparisons = new Set(["similarProjects", "priceComparison", "scheduleBenchmark"]);

function permitted(scope: RequestScope) {
  const { rules, today, scheduled, refs, p } = scope;
  const enabled = (key: string) => permission(key, rules, today, scheduled) === "read";
  const targets = refs.filter((ref) => ref.startsWith("project:")).map((ref) => ref.slice(8));
  const available = new Map<string, { handler: Computation; sections: string[]; count: number }>();
  if (!scope.unified || (scheduled && (!refs.length || targets.length))) return available;
  for (const cap of calculationGrants) {
    const config = cap.calculation;
    if (!config || !enabled(cap.key) || !Object.hasOwn(handlers, config.operation)) continue;
    const name = config.operation;
    if (comparisons.has(name) && !targets.length) continue;
    if (targets.length && (comparisons.has(name) || name === "delayPreview" || name === "advances")) {
      const required = [cap.key, "portfolio.read", ...cap.requires, ...(name === "delayPreview" ? ["team.read"] : [])];
      if (
        !required.every(enabled) ||
        !targets.every((id) => {
          const grants = scope.otherRules?.get(id);
          return allowsProjection(
            scheduled,
            id === p.id,
            scope.w.projects.some((t) => t.id === id),
            !!grants && required.every((key) => permission(key, grants, today) === "read"),
          );
        })
      )
        continue;
    }
    const sections = permittedSections(config.sections ?? {}, enabled);
    available.set(name, { handler: handlers[name], sections, count: Object.keys(config.sections ?? {}).length });
  }
  return available;
}

export function computations(scope: RequestScope, reads: ReturnType<typeof lookups>) {
  const allowed = permitted(scope);
  const cards = new Map<string, ResultCard>();
  const calls: Recipe["calls"] = [];
  const enabled = (key: string) => permission(key, scope.rules, scope.today, scope.scheduled) === "read";
  let sourceRead = false;
  function consult(lookup: string, offset: number) {
    const page = reads.page(lookup, offset);
    if (scope.scheduled && (lookup === "messages.read" || lookup === "saldo.read") && page.items.length)
      sourceRead = true;
    calls.push({ lookup, offset });
    return page;
  }
  function compute(raw: unknown) {
    const { operation, sections, offset, ...args } = request.parse(raw);
    const grant = allowed.get(operation);
    if (!grant || (scope.scheduled && !sourceRead)) throw blocked();
    const use = sections ?? grant.sections;
    if (new Set(use).size !== use.length || use.some((key) => !grant.sections.includes(key))) throw blocked();
    const targets = scope.refs
      .filter((ref) => ref.startsWith("project:"))
      .map((ref) => {
        const p = scope.w.projects.find((job) => job.id === ref.slice(8));
        if (!p) throw blocked();
        return p;
      });
    const output = grant.handler.run({ scope, sections: use, targets, reads, enabled }, args);
    const { title, page, rows, summary, plan, description, markup } = output;
    if (offset > 0 && offset >= rows.length) throw blocked();
    const id = "r" + (cards.size + 1);
    const partial = use.length < grant.count;
    const items: object[] = [];
    const lines: string[] = [];
    let bytes = Buffer.byteLength(JSON.stringify(summary ?? {}));
    for (const row of rows.slice(offset, offset + 15)) {
      bytes += Buffer.byteLength(JSON.stringify(row.facts));
      if (bytes > 3800) break;
      items.push(row.facts);
      lines.push(row.line);
    }
    if (rows.length && !items.length) throw blocked();
    const next = offset + items.length;
    const more = next < rows.length;
    cards.set(id, {
      id,
      operation,
      title,
      page,
      lines,
      pages: rows.slice(offset, next).map((row) => row.page ?? page),
      asOf: scope.today,
      partial,
      more: more || offset > 0,
      plan,
      description,
      markup,
      diaryDate: output.diaryDate,
      delay: output.delay,
    });
    calls.push({ id, input: { ...args, operation, offset, ...(sections ? { sections } : {}) } });
    return {
      ...summary,
      result: id,
      operation,
      asOf: scope.today,
      sections: use,
      partial,
      total: rows.length,
      items,
      next: more ? next : undefined,
    };
  }
  function tool(): ReadTool | undefined {
    if (!allowed.size) return;
    const fields: Record<string, unknown> = {
      operation: { type: "string", enum: [...allowed.keys()] },
      offset: { type: "integer", minimum: 0 },
    };
    const choices = new Set<string>();
    const options: string[] = [];
    for (const [name, { handler, sections }] of allowed) {
      const schema = z.toJSONSchema(handler.schema, { io: "input", target: "draft-7", unrepresentable: "any" });
      Object.assign(fields, schema.properties);
      for (const key of sections) choices.add(key);
      options.push(
        name +
          (sections.length ? " [" + sections.join(",") + "]" : "") +
          (schema.required?.length ? " exige " + schema.required.join(",") : ""),
      );
    }
    if (choices.size) fields.sections = { type: "array", items: { type: "string", enum: [...choices] } };
    return {
      name: "compute",
      description:
        "Calcule com registros autorizados. Omita sections para todas as seções permitidas. Use next como offset. " +
        options.join("; "),
      parameters: { type: "object", properties: fields, required: ["operation"], additionalProperties: false },
      execute: compute,
    };
  }
  function resolve(ids: string[]) {
    if (new Set(ids).size !== ids.length) throw blocked();
    return ids.map((id) => {
      const card = cards.get(id);
      if (!card) throw blocked();
      return card;
    });
  }
  function finish(answer: string, requested?: string[]) {
    const ids = requested ?? [...cards.keys()];
    const selected = resolve(ids);
    const intent = identify(scope.goal);
    const expected = intent.operation;
    // Only trusted presenters produce quantitative statements. Never persist
    // the provider's copy of a result or present a forecast as a paid amount.
    if (
      scope.purpose === "question" &&
      expected !== "unknown" &&
      !selected.some(
        (card) =>
          card.operation === expected &&
          (intent.operation !== "due" ||
            calls.some((c) => "input" in c && c.id === card.id && c.input.through === intent.through)),
      )
    ) {
      answer = "Não foi possível confirmar o cálculo solicitado. Confira os registros ou recalcule no modo local.";
      if (selected.length)
        return {
          answer,
          recipe: { schema: 1 as const, day: scope.today, scope: scope.binding ?? "", calls, selected: ids },
        };
    }
    if (!selected.length) {
      if (scope.purpose === "question" && /\d|R\$|%/.test(answer))
        answer = "Valor não confirmado. Confira os registros no modo local.";
      return { answer };
    }
    const recipe: Recipe = { schema: 1, day: scope.today, scope: scope.binding ?? "", calls, selected: ids };
    return { answer: "Confira os cálculos da obra abaixo.", recipe };
  }
  return { tool: tool(), consult, compute, finish, resolve };
}

export function rehydrate(scope: RequestScope, recipe: Recipe) {
  if (!scope.unified || recipe.schema !== 1 || scope.today !== recipe.day || scope.binding !== recipe.scope)
    throw blocked();
  const runner = computations(scope, lookups(scope));
  for (const call of recipe.calls) {
    if ("lookup" in call) runner.consult(call.lookup, call.offset);
    else if (runner.compute(call.input).result !== call.id) throw blocked();
  }
  return runner.resolve(recipe.selected);
}
