import { z } from "zod";
import { cents, distance, isoDate, label, shift } from "../domain/common.ts";
import type { Context } from "../domain/types.ts";

// Empty associations are represented consistently by an empty string.
export const optionalId = z.union([label, z.literal("")]).default("");
export const percent = z.int().min(0).max(100);
export const quantity = z
  .number()
  .min(0.001)
  .max(1_000_000)
  .refine((n) => Math.round(n * 1000) / 1000 === n);
export const days = z.int().min(1).max(3650);
export const unit = label.max(30);
const named = { id: label.optional(), name: label };
const interval = { start: isoDate, end: isoDate };
const resource = { ...named, quantity, phaseId: optionalId, reimbursable: z.boolean().default(false) };
export const room = z.strictObject(named);
export const phase = z.strictObject({ ...named, ...interval });
export const service = z.strictObject({ ...named, phaseId: label, roomId: optionalId });
export const task = z.strictObject({
  ...named,
  phaseId: label,
  serviceId: optionalId,
  roomId: optionalId,
  workerId: optionalId,
  ...interval,
  progress: percent.default(0),
  dependencies: z.array(label).max(1000).default([]),
});
export const worker = z.strictObject({
  ...resource,
  role: label,
  kind: z.enum(["Equipe", "Terceirizado"]),
  basis: z.enum(["Diária", "Hora", "Empreitada", "Produção"]),
  unit,
  rate: cents,
  due: isoDate,
  hired: z.boolean().default(false),
});
export const log = z.strictObject({
  workerId: label,
  day: isoDate,
  quantity,
  note: z.string().trim().max(300).default(""),
});
export const supplier = z.strictObject({ ...named, contact: z.string().trim().max(180).default("") });
export const material = z.strictObject({ ...resource, unit, unitCost: cents });
export const request = z.strictObject({ materialId: label, supplierId: label });
export const answer = z.strictObject({ materialId: label, quoteId: label, unitCost: cents, expected: isoDate });
export const order = z.strictObject({ materialId: label, quoteId: label, expected: isoDate, due: isoDate });
export const movement = z.strictObject({
  materialId: label,
  kind: z.enum(["Recebimento", "Consumo", "Devolução"]),
  day: isoDate,
  quantity,
  note: z.string().trim().max(300).default(""),
});

type Entity<S extends z.ZodType> = z.output<S> & { id: string };
export type Phase = Entity<typeof phase>;
export type Room = Entity<typeof room>;
export type Service = Entity<typeof service>;
export type Task = Entity<typeof task>;
export type Supplier = Entity<typeof supplier>;
export type WorkLog = Omit<z.output<typeof log>, "workerId"> & { id: string; rate: number; value: number };
export type Worker = Entity<typeof worker> & { logs: WorkLog[] };
export type Quote = { id: string; supplierId: string; requested: string; unitCost: number | null; expected: string };
export type Order = { day: string; quoteId: string; unitCost: number; expected: string; due: string };
export type Movement = Omit<z.output<typeof movement>, "materialId"> & { id: string };
export type Material = Entity<typeof material> & { quotes: Quote[]; order: Order | null; movements: Movement[] };
export interface Planning {
  rooms: Room[];
  phases: Phase[];
  services: Service[];
  tasks: Task[];
  workers: Worker[];
  suppliers: Supplier[];
  materials: Material[];
}

export function parse<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const result = schema.safeParse(data);
  if (!result.success) throw new Error("Dados inválidos. Confira os campos, as datas e os valores informados.");
  return result.data;
}

export function get<T extends { id: string }>(items: T[], id: string): T {
  const found = items.find((i) => i.id === id);
  if (!found) throw new Error("Registro não encontrado nesta obra.");
  return found;
}
export function save<T extends { id: string }>(
  ctx: Context,
  items: T[],
  item: Omit<T, "id"> & { id?: string },
  limit: number,
): T {
  if (item.id) return Object.assign(get(items, item.id), item);
  if (items.length >= limit) throw new Error("Limite de registros nesta obra atingido.");
  const created = { ...item, id: ctx.id() } as T;
  items.push(created);
  return created;
}
export function normalized(s: string): string {
  return s.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/\p{M}/gu, "").trim().replace(/\s+/g, " ");
}
export function unique(items: { name: string; id: string }[], input: { name: string; id?: string }) {
  if (items.some((item) => item.id !== input.id && normalized(item.name) === normalized(input.name)))
    throw new Error("Este nome já está cadastrado. Use um nome diferente.");
}
export function duration(item: { start: string; end: string }): number {
  return distance(item.start, item.end) + 1;
}
export function period(item: { start: string; end: string }) {
  if (item.end < item.start || duration(item) > 3650) throw new Error("A duração deve ficar entre 1 e 3.650 dias.");
}
export function offset(day: string, n: number): string {
  return parse(isoDate, shift(day, n));
}
export function amount(q: number, rate: number): number {
  // Scale quantity to thousandths before multiplying to keep half-cent rounding deterministic.
  const value = Number((BigInt(Math.round(q * 1000)) * BigInt(rate) + 500n) / 1000n);
  if (!cents.safeParse(value).success) throw new Error("O total excede o limite permitido.");
  return value;
}
