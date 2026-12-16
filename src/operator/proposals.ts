import { z } from "zod";
import { isoDate, label } from "../domain/common.ts";
import {
  billSchema,
  changeSchema,
  lineSchema,
  milestoneSchema,
  paymentSchema,
  positive,
  proposalSchema,
} from "../finance/contracts.ts";
import { briefingSchema, followupSchema } from "../inbox/schema.ts";
import {
  answer,
  log,
  material,
  movement,
  order,
  percent,
  phase,
  request,
  room,
  service,
  supplier,
  task,
  worker,
} from "../planning/rules.ts";
import type { lookups, OperatorScope } from "./lookups.ts";

// Application requires a separate, reviewed contract preview.
export const handoffs = new Set(["contract.apply"]);

export function proposals({ p }: OperatorScope, reads: ReturnType<typeof lookups>) {
  const ref = (kind: string) => label.transform((value) => reads.resolve(value, kind));
  const optional = (kind: string) => z.union([z.literal(""), ref(kind)]).default("");
  const fileId = optional("file");
  const files = z.array(ref("file")).max(20);
  const source = ref("source");
  const refs = z.strictObject({ refs: z.array(source).min(1).max(20) });
  const file = z.strictObject({ fileId: ref("file") });
  const text = z.string().trim().min(1).max(4000);
  const details = z.string().trim().max(2000).default("");
  const date = z.union([isoDate, z.literal("")]).default("");
  const phaseId = optional("phase");
  const progress = z.strictObject({ taskId: ref("task"), progress: percent });
  const delay = z.strictObject({ taskId: ref("task"), end: isoDate });
  const project = z.strictObject({
    name: label,
    client: label,
    address: z.string().trim().max(350),
    start: isoDate,
    end: isoDate,
    description: z.string().trim().max(4000),
    status: z.enum(["Orçamento", "Em andamento", "Pausada"]),
  });
  const serviceData = service.omit({ id: true }).extend({ phaseId: ref("phase"), roomId: optional("room") });
  const labor = worker.omit({ id: true }).extend({ phaseId, hired: z.literal(false).default(false) });
  const goods = material.omit({ id: true }).extend({ phaseId });
  const quote = answer.extend({ materialId: ref("material"), quoteId: ref("quote") });
  const stock = movement.extend({ materialId: ref("material") });
  const work = log.extend({ workerId: ref("worker") });
  const note = z.strictObject({
    day: isoDate,
    text,
    next: details,
    phaseId,
    published: z.literal(false).default(false),
  });
  const amendment = changeSchema.strict().extend({ fileId });
  const line = lineSchema.strict().extend({ phaseId, costId: z.literal("").default("") });
  const reconcile = z.strictObject({
    id: ref("bank"),
    parts: z
      .array(z.strictObject({ targetId: ref("account"), amount: positive }))
      .min(1)
      .max(20),
  });
  const payment = paymentSchema.strict().extend({ targetId: optional("account"), fileId });
  const visibility = z.strictObject({ id: ref("note|warranty") });
  // Apply patches on the server to retain fields hidden from the model, such
  // as assigned workers, dependency lists and previously agreed terms.
  const patchTask = <T extends { id: string }>(data: T) => {
    const current = p.planning.tasks.find((t) => t.id === data.id);
    if (!current) throw Error("Tarefa indisponível.");
    return { ...current, ...data };
  };
  const definitions: Record<string, z.ZodType<Record<string, unknown>>> = {
    "project.new": project,
    "project.edit": project.partial().transform((d) => ({
      name: p.name,
      client: p.client,
      address: p.address,
      start: p.start,
      end: p.end,
      description: p.description,
      status: p.status === "Entregue" ? "Em andamento" : p.status,
      ...d,
    })),
    "room.create": room.omit({ id: true }),
    "room.edit": room.extend({ id: ref("room") }),
    "phase.create": phase.omit({ id: true }),
    "phase.edit": phase.extend({ id: ref("phase") }),
    "service.create": serviceData,
    "service.edit": serviceData.extend({ id: ref("service") }),
    "task.create": task.pick({ name: true, start: true, end: true }).extend({ phaseId: ref("phase") }),
    "task.update": task
      .pick({ name: true, start: true, end: true })
      .partial()
      .extend({ id: ref("task") })
      .transform(patchTask),
    "task.assign": z.strictObject({ id: ref("task"), workerId: ref("worker") }).transform(patchTask),
    "task.dependencies": z
      .strictObject({ id: ref("task"), dependencies: z.array(ref("task")).max(100) })
      .transform(patchTask),
    "task.progress.increase": progress,
    "task.progress.decrease": progress,
    "task.delay": delay,
    "supplier.create": supplier.omit({ id: true }),
    "supplier.edit": supplier.extend({ id: ref("supplier") }),
    "material.create": goods,
    "material.edit": goods.extend({ id: ref("material") }),
    "worker.create": labor,
    "worker.edit": labor.extend({ id: ref("worker") }),
    "worker.hire": z.strictObject({ id: ref("worker") }).transform(({ id }) => {
      const current = p.planning.workers.find((t) => t.id === id);
      if (!current) throw Error("Profissional indisponível.");
      return worker.parse({ ...worker.strip().parse(current), hired: true });
    }),
    "work.day": work,
    "work.other": work,
    "plan.quote.request": request.extend({ materialId: ref("material"), supplierId: ref("supplier") }),
    "quote.record": quote,
    "quote.edit": quote,
    "plan.order.create": order.extend({ materialId: ref("material"), quoteId: ref("quote") }),
    "plan.order.reschedule": z.strictObject({ materialId: ref("material"), expected: isoDate }),
    "delivery.partial": stock.extend({ kind: z.literal("Recebimento").default("Recebimento") }),
    "delivery.full": stock.extend({ kind: z.literal("Recebimento").default("Recebimento") }),
    "material.consume": stock.extend({ kind: z.literal("Consumo").default("Consumo") }),
    "material.return": stock.extend({ kind: z.literal("Devolução").default("Devolução") }),
    "finance.line.add": line,
    "finance.line.edit": line
      .extend({ id: ref("line") })
      .transform((data) => ({ ...data, costId: p.finance.lines.find((t) => t.id === data.id)?.costId ?? "" })),
    "finance.line.remove": z.strictObject({ id: ref("line") }),
    "finance.import": z.strictObject({ markup: z.int().min(0).max(500), source: label }),
    "proposal.draft": proposalSchema.strict(),
    "expense.create": billSchema.strict().extend({ fileId, phaseId, party: label.transform(reads.party) }),
    "finance.bill.incurred": z.strictObject({ id: ref("bill") }),
    "finance.bill.cancel": z.strictObject({ id: ref("bill"), reason: label }),
    "finance.milestone": milestoneSchema.strict(),
    "finance.milestone.cancel": z.strictObject({ id: ref("milestone") }),
    "payment.in": payment.extend({ direction: z.literal("in").default("in"), party: label.transform(reads.party) }),
    "payment.out": payment.extend({ direction: z.literal("out").default("out"), party: label.transform(reads.party) }),
    "reconcile.in": reconcile,
    "reconcile.out": reconcile,
    "reconcile.split": reconcile,
    "invoice.link": file.extend({ targetId: ref("account") }),
    "finance.transfer": z.strictObject({ id: ref("bank"), to: ref("project") }),
    "automation.move": z.strictObject({ ref: source, target: ref("project") }),
    "finance.reverse": z.strictObject({ id: ref("payment"), reason: label }),
    "amendment.draft": amendment,
    "finance.change.edit": amendment.extend({ id: ref("change"), version: z.int().positive() }),
    "diary.private": note,
    "diary.attach": note.extend({ files: files.min(1) }),
    "issue.create": z.strictObject({
      title: label,
      detail: text,
      due: date,
      owner: z.string().trim().max(180).default(""),
      files: files.default([]),
    }),
    "site.resolve": z.strictObject({ id: ref("issue"), resolution: text }),
    "warranty.create": z.strictObject({
      title: label,
      provider: label.transform(reads.party),
      until: isoDate,
      reminder: date,
      files: files.default([]),
      published: z.literal(false).default(false),
    }),
    "site.publish": visibility.extend({ published: z.literal(true).default(true) }),
    "site.unpublish": visibility.extend({ published: z.literal(false).default(false) }),
    "followup.create": followupSchema,
    "reminder.create": followupSchema,
    "ai.import": refs,
    "ai.triage": refs,
    "ai.reclassify": z.strictObject({ id: ref("issue"), suggestion: followupSchema }),
    "ai.finish": z.strictObject({ id: ref("followup") }),
    "automation.dismiss": z.strictObject({ ref: source, undo: z.boolean() }),
    "automation.skip": refs,
    "ai.plan": briefingSchema,
    "file.archive": z.strictObject({ ref: source }),
    "contract.draft": file,
    "plan.draft": file,
  };
  return definitions;
}
