import { distance, shift } from "../domain/common.ts";
import type { Project, Workspace } from "../domain/types.ts";
import { conflicts, schedule } from "../planning/calendar.ts";
import { normalized } from "../planning/rules.ts";

export function previewDelay(p: Project, ws: Workspace, taskId: string, end: string) {
  const planning = structuredClone(p.planning);
  const task = planning.tasks.find((t) => t.id === taskId);
  if (!task || task.progress === 100 || end <= task.end)
    throw Error("Informe uma data posterior para uma tarefa em aberto.");
  task.end = end;
  schedule(planning);
  const original = new Map(p.planning.tasks.map((t) => [t.id, t]));
  const changed = planning.tasks.flatMap((t, i) => {
    const previous = p.planning.tasks[i];
    if (t.end === previous.end) return [];
    const idle = previous.dependencies.reduce((gap, id) => {
      const before = original.get(id);
      return before ? Math.min(gap, distance(before.end, previous.start) - 1) : gap;
    }, Infinity);
    return [{ ...t, previous, absorbed: Number.isFinite(idle) ? Math.max(0, idle) : 0 }];
  });
  const projected = { ...p, planning };
  const collisions = conflicts(projected, ws);
  const alternatives = changed
    .filter((t) => t.workerId && t.progress < 100 && t.id !== taskId)
    .flatMap((task) => {
      const name = normalized(planning.workers.find((w) => w.id === task.workerId)?.name ?? "");
      if (!name) return [];
      const busy = ws.projects
        .filter((job) => job.id !== p.id && job.status !== "Entregue")
        .flatMap((job) => {
          const worker = job.planning.workers.find((w) => normalized(w.name) === name);
          return worker ? job.planning.tasks.filter((t) => t.workerId === worker.id && t.progress < 100) : [];
        })
        .sort((a, b) => a.start.localeCompare(b.start));
      let start = task.start;
      const days = distance(start, task.end);
      for (const interval of busy)
        if (interval.start <= shift(start, days) && interval.end >= start) start = shift(interval.end, 1);
      return start === task.start ? [] : [{ name: task.name, start }];
    });
  return { changed, collisions, alternatives };
}

export function diaryDraft(p: Project, date: string) {
  const logs = p.planning.workers.flatMap((w) =>
    w.logs.filter((l) => l.day === date).map((l) => `${w.name} · ${l.quantity.toLocaleString("pt-BR")} ${w.unit}`),
  );
  const movements = p.planning.materials.flatMap((m) =>
    m.movements
      .filter((v) => v.day === date)
      .map((v) => `${v.kind} · ${m.name} · ${v.quantity.toLocaleString("pt-BR")} ${m.unit}`),
  );
  const progress = p.inbox.entries
    .filter((e) => e.day === date && e.status === "Confirmada")
    .flatMap((e) => {
      const s = e.suggestion;
      if (s.kind !== "progress") return [];
      const task = p.planning.tasks.find((t) => t.id === s.taskId);
      return task ? [`${task.name} · ${s.progress}%`] : [];
    });
  const messages = p.inbox.messages?.filter((m) => m.day === date && !m.source?.missing) ?? [];
  const photos = p.files.filter((f) => f.day === date && f.mime.startsWith("image/"));
  const items = [...progress, ...logs, ...movements];
  const next = p.planning.tasks
    .filter((t) => t.start > date && t.start <= shift(date, 7) && t.progress < 100)
    .sort((a, b) => a.start.localeCompare(b.start))
    .slice(0, 4)
    .map((t) => t.name)
    .join(" · ");
  return { text: items.length ? ["Registros confirmados", ...items].join("\n") : "", next, messages, photos };
}
