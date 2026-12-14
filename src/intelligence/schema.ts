import { z } from "zod";
import { cents, isoDate, label } from "../domain/common.ts";

const duration = z.number().int().min(1).max(3650);
const material = z.strictObject({
  name: label,
  unit: z.string().trim().min(1).max(30),
  quantity: z
    .number()
    .min(0.001)
    .max(1_000_000)
    .refine((q) => q === Number(q.toFixed(3))),
  unitCost: cents,
});
const worker = z.strictObject({ name: label, dailyRate: cents });
export const planSchema = z.strictObject({
  phases: z
    .array(z.strictObject({ name: label, days: duration, tasks: z.array(label).min(1).max(40) }))
    .min(1)
    .max(20),
  materials: z.array(material).max(80),
  workers: z.array(worker.extend({ days: duration })).max(40),
});
export const draftSchema = z.strictObject({
  plan: planSchema,
  assumptions: z.array(z.string().trim().min(1).max(500)).min(1).max(12),
  questions: z.array(z.string().trim().min(1).max(500)).max(12),
});
export type Draft = z.infer<typeof draftSchema>;
export const briefingSchema = draftSchema.extend({
  description: z.string().trim().min(1).max(4000),
  markup: z.number().int().min(0).max(500),
  method: z.enum(["Regras locais", "OpenAI"]),
  validated: z.literal(true),
});
export const fieldProposals = [
  z.strictObject({ kind: z.literal("progress"), taskId: label, progress: z.number().int().min(0).max(100) }),
  material.extend({ kind: z.literal("material") }),
  z.strictObject({ kind: z.literal("delay"), taskId: label, end: isoDate }),
  z.strictObject({ kind: z.literal("delivery"), materialId: label, day: isoDate }),
  worker.extend({ kind: z.literal("worker") }),
  z.strictObject({ kind: z.literal("issue"), title: label, detail: z.string().trim().min(1).max(1000) }),
  z.strictObject({
    kind: z.literal("change"),
    title: label,
    price: cents,
    cost: cents,
    days: z.number().int().min(0).max(3650),
  }),
] as const;
export const suggestionSchema = z.discriminatedUnion("kind", [
  ...fieldProposals,
  z.strictObject({
    kind: z.literal("payment"),
    direction: z.enum(["in", "out"]),
    amount: cents.refine((v) => v > 0),
    day: isoDate,
    party: label,
    memo: label,
    sourceId: label,
    targetId: label.optional(),
  }),
]);
export const sourceSchema = z.strictObject({
  thread: label,
  at: z.iso.datetime(),
  reply: label.optional(),
  owner: z.boolean(),
  media: z.enum(["audio", "image", "document", "video", "other"]).optional(),
  transcript: z.boolean().optional(),
  missing: z.boolean().optional(),
});
export const candidateSchema = z.strictObject({
  source: sourceSchema.optional(),
  supporting: z.array(label).max(100).optional(),
  origin: z.enum(["WhatsApp", "Saldo", "Campo", "Exemplo", "OpenAI"]),
  ref: label,
  day: isoDate,
  author: label,
  text: z.string().trim().min(1).max(4000),
  context: z.string().trim().min(1).max(2000).optional(),
  fileId: label.optional(),
  suggestion: suggestionSchema,
});
export type Candidate = z.infer<typeof candidateSchema>;
export const batchSchema = z.strictObject({ items: z.array(candidateSchema).min(1).max(100) });
export const reviewSchema = z.strictObject({ id: label, suggestion: suggestionSchema });
export const decisionSchema = z.strictObject({ id: label });

const messageSchema = candidateSchema
  .omit({ suggestion: true, supporting: true, fileId: true })
  .extend({ origin: z.literal("WhatsApp") });
export type MessageEvidence = z.infer<typeof messageSchema>;
export function evidence(item: Candidate): MessageEvidence {
  return messageSchema.strip().parse(item);
}
export const triageImport = z.strictObject({
  messages: z.array(messageSchema).min(1).max(100),
  items: z.array(candidateSchema).max(100),
  replace: z.array(label).max(100),
});
