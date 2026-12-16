import { z } from "zod";
import { centavos, sum } from "../../vendor/work-ledger/src/core/money.ts";
import { cents, isoDate, label } from "../domain/common.ts";
import type { Project } from "../domain/types.ts";

export const modes = {
  fixed: "Empreitada",
  labor: "Só mão de obra",
  admin: "Administração",
  daily: "Diária",
  unit: "Preço unitário",
  pass: "Reembolso a custo",
};
export const positive = cents.refine((value) => value > 0);
const note = z.string().trim().max(2000).default("");
const id = z.string().trim().max(180).default("");
export const amountInUnits = z
  .number()
  .positive()
  .max(1_000_000)
  .refine((q) => Math.abs(q * 1000 - Math.round(q * 1000)) < 1e-6 && Math.round(q * 1000) > 0);
export const lineSchema = z.object({
  name: label,
  mode: z.enum(["fixed", "labor", "admin", "daily", "unit", "pass"]),
  quantity: amountInUnits,
  unit: label,
  unitCost: cents,
  costUnknown: z.literal(true).optional(),
  unitPrice: cents,
  rate: z.number().int().min(0).max(50000).default(0),
  phaseId: id,
  costId: id,
  source: note,
});
export const proposalSchema = z.object({ terms: note, due: isoDate });
export const changeSchema = z.object({
  title: label,
  price: cents,
  cost: cents,
  days: z.number().int().min(0).max(3650),
  evidence: note,
  fileId: id,
});
export const decisionSchema = z.object({ version: z.number().int().positive(), evidence: label });
export const billSchema = z.object({
  name: label,
  party: label,
  phaseId: id,
  amount: positive,
  due: isoDate,
  reimbursable: z.boolean().default(false),
  incurred: z.boolean().default(true),
  fileId: id,
});
export const paymentSchema = z.object({
  direction: z.enum(["in", "out"]),
  amount: positive,
  party: label,
  day: isoDate,
  memo: note,
  targetId: id,
  fileId: id,
});
export const milestoneSchema = z.object({ name: label, amount: positive, due: isoDate });
export type Line = z.output<typeof lineSchema> & { id: string };
type Decision = {
  status: "Aguardando" | "Aprovada" | "Recusada" | "Substituída" | "Rascunho";
  version: number;
  created: string;
  decision?: { who: "owner" | "client"; when: string; proof: string };
};
export function quoteHeader(p: Project, business: string) {
  const { name, address, client, start, end } = p;
  return { name, address, client, start, end, business };
}
export type Proposal = Decision &
  z.output<typeof proposalSchema> & {
    lines: Line[];
    header: ReturnType<typeof quoteHeader>;
    external?: { signed: string; fileId: string; hash: string };
  };
export type Change = Decision & z.output<typeof changeSchema> & { id: string };
export type Bill = z.output<typeof billSchema> & { id: string; cancelled?: string; automatic?: boolean };
export type Payment = z.output<typeof paymentSchema> & {
  id: string;
  created: string;
  sourceId: string;
  reversal?: { reason: string; when: string };
};
export type Milestone = z.output<typeof milestoneSchema> & { id: string };
export interface Finance {
  // Private contractual constraints. Neither a cost estimate nor a client price.
  costCeilings?: { phaseId: string; limit: number; source: string }[];

  reviews?: {
    sourceId: string;
    entryId: string;
    when: string;
    fileIds: string[];
    messages: { author: string; day: string; text: string; ref: string }[];
    paymentIds: string[];
  }[];
  transfers?: { sourceId: string; entryId: string; to: string; when: string }[];
  lines: Line[];
  proposals: Proposal[];
  changes: Change[];
  bills: Bill[];
  payments: Payment[];
  milestones: Milestone[];
}

export function parse<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) throw new Error("Revise os valores, datas e campos obrigatórios.");
  return result.data;
}
export function requireItem<T>(item: T | undefined, message: string): T {
  if (item === undefined) throw new Error(message);
  return item;
}
export function checkFile(p: Project, fileId: string) {
  if (fileId && !p.files.some((file) => file.id === fileId)) throw new Error("Selecione um arquivo desta obra.");
}
export function total(values: number[]): number {
  return sum(values.map(centavos));
}
// Integer ratios keep fractional quantities and percentage fees exact until final rounding.
export function multiply(value: number, numerator: number, denominator: number) {
  const scaled = (BigInt(value) * BigInt(numerator) + BigInt(Math.floor(denominator / 2))) / BigInt(denominator);
  if (scaled > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("Valor acima do limite de cálculo.");
  return Number(scaled);
}
export function extension(line: z.output<typeof lineSchema>) {
  const units = Math.round(line.quantity * 1000);
  const cost = multiply(line.unitCost, units, 1000);
  const price =
    line.mode === "pass"
      ? 0
      : line.mode === "admin"
        ? multiply(line.unitPrice, units * line.rate, 10_000_000)
        : multiply(line.unitPrice, units, 1000);
  return { cost, price };
}
export function quoteTotals(lines: Line[]) {
  const own = lines.filter((l) => l.mode !== "pass").map(extension);
  const price = total(own.map((l) => l.price));
  const cost = total(own.map((l) => l.cost));
  return {
    price,
    cost,
    pass: total(lines.filter((l) => l.mode === "pass").map((l) => extension(l).cost)),
    ...(lines.some((l) => l.costUnknown) ? { costUnknown: true } : {}),
    margin: lines.some((l) => l.costUnknown) ? 0 : margin(price, cost),
  };
}
export function margin(price: number, cost: number) {
  return price === 0 ? 0 : Math.round(((price - cost) / price) * 1000) / 10;
}
export function baseline(p: Project) {
  return p.finance.proposals.find((q) => q.status === "Aprovada");
}
export function approved(p: Project) {
  return p.finance.changes.filter((r) => r.status === "Aprovada");
}
export function scope(p: Project) {
  const base = baseline(p);
  const lines = base?.lines ?? p.finance.lines;
  const quote = quoteTotals(lines);
  const additions = approved(p);
  return {
    ...quote,
    lines,
    price: total([base ? quote.price : 0, ...additions.map((a) => a.price)]),
    cost: total([quote.cost, ...additions.map((a) => a.cost)]),
    days: additions.reduce((acc, a) => acc + a.days, 0),
  };
}
export function visibleLines(lines: Line[]) {
  return lines
    .filter((l) => l.mode !== "pass")
    .map((l) => ({ name: l.name, unit: l.unit, quantity: l.quantity, price: extension(l).price }));
}
