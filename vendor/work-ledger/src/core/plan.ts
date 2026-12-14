import type { Shape } from "./profile.ts";
/** The terms that travel with one charge, including when it is undone and proposed again. */
export type Plan = {
  readonly shape: Shape;
  readonly due: string;
  readonly group: string;
  readonly part: number;
  readonly count: number;
  readonly usage?: readonly Use[];
};

export type Use = { readonly id: string; readonly day: string; readonly action: "usar" | "desfazer" };

export function used(history: readonly Use[]): number {
  return history.reduce((n, row) => (row.action === "usar" ? n + 1 : n - 1), 0);
}

/** A double click is one use. A different request based on a stale history must reload. */
export function recordUse(plan: Plan, version: number, row: Use): Plan | undefined {
  const history = plan.usage ?? [];
  const previous = history.find((e) => e.id === row.id);
  if (previous) return previous.action === row.action ? plan : undefined;
  if (history.length !== version) return undefined;
  const n = used(history);
  if (row.action === "usar" ? n >= plan.count : n <= 0) return undefined;
  return { ...plan, usage: [...history, row] };
}
