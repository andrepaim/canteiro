import { z } from "zod";
import { cents, isoDate, label } from "../domain/common.ts";
import type { Alert, BriefPlan, Context, Project, Suggestion, Workspace } from "../domain/types.ts";
import { applyCalendar, calendarAlerts, schedule } from "./calendar.ts";
import { applyResources, inventory, resourceAlerts, saveMaterial, saveWorker } from "./resources.ts";
import { days, get, offset, type Planning, parse, quantity, task, unit } from "./rules.ts";

export { phases, progress, tasks } from "./calendar.ts";
export { seed } from "./demo.ts";
export { costs, materials } from "./resources.ts";
export type { Planning } from "./rules.ts";

export function empty(): Planning {
  return { phases: [], services: [], tasks: [], rooms: [], workers: [], materials: [], suppliers: [] };
}

export function alerts(p: Project, ws: Workspace, today: string): Alert[] {
  if (p.status === "Entregue") return [];
  return [...calendarAlerts(p, ws, today), ...resourceAlerts(p, today)];
}

function guard(ctx: Context, calendar = false) {
  if (ctx.actor !== "owner") throw new Error("Acesso restrito à empresa.");
  if (calendar && ctx.project.status === "Entregue") throw new Error("O cronograma foi encerrado na entrega da obra.");
}

export function apply(ctx: Context, type: string, data: unknown): void {
  const calendar = /^plan\.(phase|room|service|task)\./.test(type);
  guard(ctx, calendar);
  if (calendar) applyCalendar(ctx, type, data);
  else applyResources(ctx, type, data);
}

const brief = z.strictObject({
  phases: z
    .array(z.strictObject({ name: label, days, tasks: z.array(label).min(1).max(100) }))
    .min(1)
    .max(100),
  materials: z.array(z.strictObject({ name: label, unit, quantity, unitCost: cents })).max(500),
  workers: z.array(z.strictObject({ name: label, days, dailyRate: cents })).max(200),
});

function addWorker(ctx: Context, name: string, rate: number, quantity: number) {
  saveWorker(ctx, {
    name,
    role: "Mão de obra",
    kind: "Equipe",
    basis: "Diária",
    unit: "dia",
    quantity,
    rate,
    due: ctx.project.end,
  });
}

export function applyPlan(ctx: Context, plan: BriefPlan): void {
  guard(ctx, true);
  const input = parse(brief, plan);
  const state = ctx.project.planning;
  if (input.phases.reduce((n, p) => n + p.tasks.length, state.tasks.length) > 1000)
    throw new Error("Limite de 1.000 tarefas por obra.");
  let start = ctx.project.start;
  let previous: string[] = [];
  for (const phase of input.phases) {
    const end = offset(start, phase.days - 1);
    const phaseId = ctx.id();
    if (state.phases.length >= 100) throw new Error("Limite de 100 etapas por obra.");
    state.phases.push({ name: phase.name, id: phaseId, start, end });
    const current: string[] = [];
    // Distribute whole calendar days, allowing parallel tasks on very short phases.
    phase.tasks.forEach((name, i) => {
      const from = Math.floor((i * phase.days) / phase.tasks.length);
      const to = Math.max(from, Math.floor(((i + 1) * phase.days) / phase.tasks.length) - 1);
      const id = ctx.id();
      const entry = parse(task, {
        name,
        phaseId,
        start: offset(start, from),
        end: offset(start, to),
        dependencies: previous,
      });
      state.tasks.push({ ...entry, id });
      current.push(id);
    });
    previous = current;
    if (phase !== input.phases.at(-1)) start = offset(end, 1);
  }
  schedule(state);
  for (const m of input.materials) saveMaterial(ctx, m);
  for (const w of input.workers) addWorker(ctx, w.name, w.dailyRate, w.days);
}

export function suggest(ctx: Context, s: Suggestion): void {
  guard(ctx, s.kind === "delay" || s.kind === "progress");
  switch (s.kind) {
    case "progress":
      applyCalendar(ctx, "plan.task.progress", { taskId: s.taskId, progress: s.progress });
      return;
    case "delay":
      applyCalendar(ctx, "plan.task.delay", { taskId: s.taskId, end: s.end });
      return;
    case "worker":
      addWorker(ctx, parse(label, s.name), parse(cents, s.dailyRate), 1);
      return;
    case "material":
      saveMaterial(ctx, { name: s.name, unit: s.unit, quantity: s.quantity, unitCost: s.unitCost });
      return;
    case "work":
      applyResources(ctx, "plan.worker.log", { workerId: s.workerId, day: s.day, quantity: s.quantity, note: s.note });
      return;
    case "quote":
      applyResources(ctx, "plan.quote.answer", {
        materialId: s.materialId,
        quoteId: s.quoteId,
        unitCost: s.unitCost,
        expected: s.expected,
      });
      return;
    case "return":
    case "delivery": {
      const m = get(ctx.project.planning.materials, parse(label, s.materialId));
      const { remaining, available } = inventory(m);
      if (s.quantity == null) throw Error("Informe a quantidade verificada na obra.");
      if (s.kind === "delivery" && !remaining) throw Error("Pedido já entregue.");
      if (s.kind === "delivery" && s.quantity > remaining) throw Error("A quantidade ultrapassa o saldo do pedido.");
      if (s.kind === "return" && s.quantity > available) throw Error("Estoque insuficiente para devolver.");
      applyResources(ctx, "plan.material.move", {
        materialId: m.id,
        kind: s.kind === "return" ? "Devolução" : "Recebimento",
        day: parse(isoDate, s.day),
        quantity: s.quantity,
      });
      return;
    }
    default:
      throw new Error("Sugestão não disponível no planejamento.");
  }
}
