import { z } from "zod";
import { distance, isoDate, label } from "../domain/common.ts";
import type { Alert, Context, Project, Workspace } from "../domain/types.ts";
import {
  duration,
  get,
  normalized,
  offset,
  type Phase,
  type Planning,
  parse,
  percent,
  period,
  phase,
  room,
  save,
  service,
  type Task,
  task,
  unique,
} from "./rules.ts";

export function tasks(p: Project): (Task & { owner: string })[] {
  const owners = new Map(p.planning.workers.map((w) => [w.id, w.name]));
  return p.planning.tasks.map((t) => ({ ...t, owner: owners.get(t.workerId) ?? "" }));
}

function weighted(list: Task[]): number {
  let done = 0,
    total = 0;
  for (const t of list) {
    const weight = duration(t);
    total += weight;
    done += weight * t.progress;
  }
  if (!total) return 0;
  return done === 100 * total ? 100 : Math.min(99, Math.round(done / total));
}

export function progress(p: Project): number {
  return weighted(p.planning.tasks);
}

export function phases(p: Project): (Phase & { progress: number })[] {
  return p.planning.phases.map((phase) => {
    const list = p.planning.tasks.filter((t) => t.phaseId === phase.id);
    return { ...phase, progress: weighted(list) };
  });
}

export function pendingDependencies(plan: Planning, item: Task): Task[] {
  if (!item.dependencies.length) return [];
  const required = new Set(item.dependencies);
  return plan.tasks.filter((t) => required.has(t.id) && t.progress < 100);
}

// Process each task after its predecessors. User-selected gaps are kept on earlier finishes.
export function schedule(plan: Planning) {
  const byId = new Map(plan.tasks.map((t) => [t.id, t]));
  const remaining = new Map<string, number>();
  const next = new Map<string, Task[]>();
  const queue: Task[] = [];
  for (const t of plan.tasks) {
    if (!t.dependencies.length) queue.push(t);
    if (new Set(t.dependencies).size !== t.dependencies.length) throw new Error("Dependência repetida.");
    remaining.set(t.id, t.dependencies.length);
    for (const id of t.dependencies) {
      if (!byId.has(id)) throw new Error("A tarefa anterior não existe nesta obra.");
      const successors = next.get(id) ?? [];
      successors.push(t);
      next.set(id, successors);
    }
  }
  for (const before of queue) {
    for (const after of next.get(before.id) ?? []) {
      if (after.progress > 0 && before.progress < 100)
        throw new Error(
          "Conclua as tarefas anteriores antes de avançar. Uma tarefa iniciada exige todas as anteriores concluídas.",
        );
      if (after.start <= before.end) {
        const len = duration(after);
        after.start = offset(before.end, 1);
        after.end = offset(after.start, len - 1);
      }
      const count = (remaining.get(after.id) ?? 0) - 1;
      remaining.set(after.id, count);
      if (!count) queue.push(after);
    }
  }
  if (queue.length !== plan.tasks.length) throw new Error("Dependência circular. Revise a sequência das tarefas.");
  // The phase window encompasses all of its scheduled tasks.
  for (const phase of plan.phases) {
    for (const t of plan.tasks) {
      if (t.phaseId === phase.id) {
        if (t.start < phase.start) phase.start = t.start;
        if (t.end > phase.end) phase.end = t.end;
      }
    }
    period(phase);
  }
}

export function saveTask(ctx: Context, data: unknown): Task {
  const plan = ctx.project.planning;
  const item = parse(task, data);
  period(item);
  get(plan.phases, item.phaseId);
  if (item.serviceId) {
    const s = get(plan.services, item.serviceId);
    if (s.phaseId !== item.phaseId) throw new Error("Este serviço pertence a outra etapa.");
    if (s.roomId && item.roomId && s.roomId !== item.roomId)
      throw new Error("O ambiente deve coincidir com o do serviço.");
    if (s.roomId) item.roomId = s.roomId;
  }
  if (item.roomId) get(plan.rooms, item.roomId);
  if (item.workerId) get(plan.workers, item.workerId);
  const saved = save(ctx, plan.tasks, item, 1000);
  schedule(plan);
  return saved;
}

export function applyCalendar(ctx: Context, type: string, data: unknown): void {
  const plan = ctx.project.planning;
  switch (type) {
    case "plan.room.save": {
      const item = parse(room, data);
      unique(plan.rooms, item);
      save(ctx, plan.rooms, item, 200);
      return;
    }
    case "plan.phase.save": {
      const item = parse(phase, data);
      period(item);
      if (item.id) {
        const previous = get(plan.phases, item.id);
        const shiftBy = distance(previous.start, item.start);
        for (const t of plan.tasks.filter((t) => t.phaseId === item.id)) {
          t.start = offset(t.start, shiftBy);
          t.end = offset(t.end, shiftBy);
        }
      }
      save(ctx, plan.phases, item, 100);
      schedule(plan);
      return;
    }
    case "plan.service.save": {
      const item = parse(service, data);
      get(plan.phases, item.phaseId);
      if (item.roomId) get(plan.rooms, item.roomId);
      for (const t of plan.tasks.filter((t) => t.serviceId === item.id)) {
        t.phaseId = item.phaseId;
        if (item.roomId) t.roomId = item.roomId;
      }
      save(ctx, plan.services, item, 500);
      schedule(plan);
      return;
    }
    case "plan.task.save":
      saveTask(ctx, data);
      return;
    case "plan.task.progress": {
      const input = parse(z.strictObject({ taskId: label, progress: percent }), data);
      get(plan.tasks, input.taskId).progress = input.progress;
      schedule(plan);
      return;
    }
    case "plan.task.delay": {
      const input = parse(z.strictObject({ taskId: label, end: isoDate }), data);
      const t = get(plan.tasks, input.taskId);
      if (t.progress === 100 || input.end <= t.end)
        throw new Error("Informe uma data posterior para uma tarefa em aberto.");
      t.end = input.end;
      period(t);
      schedule(plan);
      return;
    }
    default:
      throw new Error("Ação de planejamento desconhecida.");
  }
}

export function conflicts(p: Project, ws: Workspace): { name: string; project: Project; start: string; end: string }[] {
  if (p.status === "Entregue") return [];
  const own = tasks(p).filter((t) => t.owner && t.progress < 100);
  const results = [];
  for (const project of ws.projects) {
    if (project.id === p.id || project.status === "Entregue") continue;
    const occupied = new Map<string, Task[]>();
    for (const t of tasks(project)) {
      if (!t.owner || t.progress === 100) continue;
      const key = normalized(t.owner);
      const list = occupied.get(key) ?? [];
      list.push(t);
      occupied.set(key, list);
    }
    const checked = new Set<string>();
    for (const t of own) {
      if (checked.has(t.workerId)) continue;
      const other = occupied.get(normalized(t.owner))?.find((o) => o.start <= t.end && t.start <= o.end);
      if (other) {
        checked.add(t.workerId);
        results.push({
          name: t.owner,
          project,
          start: t.start.localeCompare(other.start) > 0 ? t.start : other.start,
          end: t.end.localeCompare(other.end) < 0 ? t.end : other.end,
        });
      }
    }
  }
  return results;
}

export function calendarAlerts(p: Project, ws: Workspace, today: string): Alert[] {
  const results: Alert[] = [];
  for (const t of tasks(p)) {
    if (t.progress < 100 && t.end < today) {
      const days = distance(t.end, today);
      results.push({
        title: t.name,
        detail: `Tarefa atrasada há ${days} ${days === 1 ? "dia" : "dias"}${t.owner ? ` · ${t.owner}` : ""}`,
        page: "schedule",
        tone: "danger",
      });
    } else if (t.progress < 100 && t.start <= today && pendingDependencies(p.planning, t).length)
      results.push({ title: t.name, detail: "Aguardando conclusão da tarefa anterior", page: "plan", tone: "warn" });
  }
  if (p.planning.phases.some((f) => f.end > p.end))
    results.push({
      title: "Cronograma além da entrega",
      detail: "Revise o fim das etapas ou a data de entrega da obra.",
      page: "schedule",
      tone: "warn",
    });
  for (const item of conflicts(p, ws))
    results.push({
      title: `Conflito de agenda · ${item.name}`,
      detail: `Também alocado em ${item.project.name}`,
      page: "team",
      tone: "warn",
    });
  return results;
}
