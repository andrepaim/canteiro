import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { shift } from "../src/domain/common.ts";
import type { BriefPlan, Context, Project } from "../src/domain/types.ts";
import { conflicts, pendingDependencies } from "../src/planning/calendar.ts";
import {
  alerts,
  apply,
  applyPlan,
  costs,
  empty,
  phases,
  progress,
  seed,
  suggest,
  tasks,
} from "../src/planning/model.ts";
import { duration } from "../src/planning/rules.ts";
import { fixture } from "./fixture.ts";

const brief: BriefPlan = {
  phases: [
    { name: "Demolição", days: 2, tasks: ["Retirar piso", "Limpar entulho"] },
    { name: "Pisos", days: 6, tasks: ["Assentar porcelanato"] },
  ],
  workers: [{ name: "Patrícia Silva", days: 5, dailyRate: 35000 }],
  materials: [{ name: "Argamassa", quantity: 1.5, unit: "saco", unitCost: 5501 }],
};

function setup() {
  const ctx = fixture();
  applyPlan(ctx, brief);
  const plan = ctx.project.planning;
  return { ctx, p: ctx.project, plan, a: plan.tasks[0], b: plan.tasks[1], c: plan.tasks[2] };
}

function draft(ctx: Context): Context {
  return { ...ctx, project: structuredClone(ctx.project) };
}

describe("planejamento da obra", () => {
  it("separa o projeto ativo do entregue e da instalação vazia", () => {
    const ctx = fixture();
    expect(progress(ctx.project)).toBe(0);
    expect(phases(ctx.project)).toEqual([]);
    seed(ctx);
    expect(progress(ctx.project)).toBe(42);
    expect(phases(ctx.project).map((f) => f.progress)).toEqual([100, 100, 75, 75, 0, 0]);
    expect(costs(ctx.project).reduce((sum, c) => sum + c.estimated, 0)).toBe(9632000);
    expect(alerts(ctx.project, ctx.workspace, ctx.today)).toContainEqual(
      expect.objectContaining({ page: "materials", tone: "danger" }),
    );
    const other: Project = { ...ctx.project, id: "other", planning: empty(), status: "Entregue" };
    seed({ ...ctx, project: other });
    expect(progress(other)).toBe(100);
    expect(alerts(other, ctx.workspace, ctx.today)).toEqual([]);
    expect(progress(ctx.project)).toBe(42);
  });

  it("distribui o briefing entre etapas e calcula avanço pelos dias corridos", () => {
    const { ctx, p, a, b, c } = setup();
    expect(a.start).toBe(p.start);
    expect(b.start).toBe(shift(p.start, 1));
    expect(c.dependencies).toEqual([a.id, b.id]);
    expect(duration(c)).toBe(6);
    expect(costs(p).map((x) => x.estimated)).toEqual([8252, 175000]);
    suggest(ctx, { kind: "progress", taskId: a.id, progress: 100 });
    expect(progress(p)).toBe(13);
    expect(pendingDependencies(p.planning, c)).toEqual([b]);
    suggest(ctx, { kind: "progress", taskId: b.id, progress: 100 });
    apply(ctx, "plan.task.progress", { taskId: c.id, progress: 50 });
    expect(progress(p)).toBe(63);
    expect(phases(p).map((f) => f.progress)).toEqual([100, 50]);
    suggest(ctx, { kind: "material", name: "Extra", quantity: 2, unit: "un", unitCost: 10000000 });
    expect(progress(p)).toBe(63);
    apply(ctx, "plan.task.progress", { taskId: c.id, progress: 100 });
    expect(progress(p)).toBe(100);
    expect(() => suggest(draft(ctx), { kind: "progress", taskId: a.id, progress: 99 })).toThrow(/anteriores/);
  });

  it("não exibe 100% enquanto houver trabalho pendente", () => {
    const { ctx, p, a, b, c } = setup();
    apply(ctx, "plan.task.save", { ...c, end: shift(c.start, 1500), dependencies: [], progress: 100 });
    expect(progress(p)).toBe(99);
    expect([a.progress, b.progress]).toEqual([0, 0]);
  });

  it("vincula ambiente, serviço e responsável sem perder referências na edição", () => {
    const { ctx, p, plan, a } = setup();
    const phaseId = a.phaseId;
    apply(ctx, "plan.room.save", { name: "Cozinha" });
    const roomId = plan.rooms[0].id;
    apply(ctx, "plan.service.save", { name: "Instalação", phaseId, roomId });
    const serviceId = plan.services[0].id;
    apply(ctx, "plan.task.save", { ...a, serviceId, workerId: plan.workers[0].id });
    expect(tasks(p)[0]).toMatchObject({ id: a.id, owner: "Patrícia Silva", roomId });
    apply(ctx, "plan.room.save", { name: "Cozinha americana", id: roomId });
    expect(plan.rooms).toEqual([{ name: "Cozinha americana", id: roomId }]);
    apply(ctx, "plan.service.save", { id: serviceId, name: "Luz", phaseId: plan.phases[1].id });
    expect(a.phaseId).toBe(plan.phases[1].id);
    expect(plan.tasks).toHaveLength(3);
    expect(() => apply(ctx, "plan.room.save", { name: "cozinha  américana" })).toThrow(/já está/);
    expect(() => apply(ctx, "plan.task.save", { ...a, workerId: "outra obra" })).toThrow(/não encontrado/);
    expect(() => apply(ctx, "plan.task.save", { ...a, phaseId })).toThrow(/outra etapa/);
  });

  it("detecta ciclos indiretos e referências ausentes, duplicadas ou bloqueadas", () => {
    const { ctx, a, b, c } = setup();
    apply(ctx, "plan.task.save", { ...b, dependencies: [a.id] });
    expect(() => apply(draft(ctx), "plan.task.save", { ...a, dependencies: [c.id] })).toThrow(/circular/);
    expect(() => apply(draft(ctx), "plan.task.save", { ...a, dependencies: [a.id] })).toThrow(/circular/);
    expect(() => apply(draft(ctx), "plan.task.save", { ...a, dependencies: ["estranha"] })).toThrow(/anterior/);
    expect(() => apply(draft(ctx), "plan.task.save", { ...b, dependencies: [a.id, a.id] })).toThrow(/repetida/);
    expect(() => apply(draft(ctx), "plan.task.progress", { taskId: c.id, progress: 1 })).toThrow(/anteriores/);
    expect(() => apply(draft(ctx), "plan.task.save", { ...c, progress: 100 })).toThrow(/anteriores/);
  });

  it("propaga atrasos e preserva durações e folgas", () => {
    const { ctx, p, a, b, c } = setup();
    apply(ctx, "plan.task.save", { ...b, dependencies: [a.id] });
    suggest(ctx, { kind: "delay", taskId: a.id, end: shift(a.start, 3) });
    expect(b.start).toBe(shift(p.start, 4));
    expect(c.start).toBe(shift(p.start, 5));
    expect(duration(c)).toBe(6);
    expect(phases(p)[1].end).toBe(c.end);
    expect(() => suggest(ctx, { kind: "delay", taskId: a.id, end: a.end })).toThrow(/posterior/);
    apply(ctx, "plan.task.save", { ...a, end: a.start });
    expect(b.start).toBe(shift(p.start, 4));
    const first = p.planning.phases[0];
    apply(ctx, "plan.phase.save", { ...first, start: shift(first.start, 1), end: shift(first.end, 1) });
    expect(b.start).toBe(shift(p.start, 5));
    expect(c.start).toBe(shift(p.start, 6));
  });

  it("gera alertas de atraso, bloqueio e prazo da obra", () => {
    const { ctx, p, a, c } = setup();
    p.end = c.start;
    const items = alerts(p, ctx.workspace, c.start);
    expect(items.map((x) => x.page)).toContain("plan");
    expect(items.find((x) => x.title === a.name)?.tone).toBe("danger");
    expect(items.some((x) => x.title.includes("entrega"))).toBe(true);
  });

  it("detecta dupla alocação apenas em conflitos reais de datas e nomes", () => {
    const { ctx, p, a, plan } = setup();
    apply(ctx, "plan.task.save", { ...a, workerId: plan.workers[0].id });
    const other = structuredClone(p);
    other.id = ctx.id();
    other.name = "Outra reforma";
    other.planning.workers[0].name = "PATRICIA   siLVA";
    ctx.workspace.projects.push(other);
    expect(conflicts(p, ctx.workspace)).toHaveLength(1);
    expect(alerts(p, ctx.workspace, ctx.today).some((a) => a.page === "team")).toBe(true);
    other.planning.tasks[0].start = shift(a.end, 1);
    other.planning.tasks[0].end = shift(a.end, 2);
    expect(conflicts(p, ctx.workspace)).toEqual([]);
    other.planning.tasks[0].start = a.end;
    expect(conflicts(p, ctx.workspace)).toHaveLength(1);
    other.planning.tasks[0].progress = 100;
    expect(conflicts(p, ctx.workspace)).toEqual([]);
    other.status = "Entregue";
    other.planning.tasks[0].progress = 0;
    expect(conflicts(p, ctx.workspace)).toEqual([]);
  });

  it("protege o cronograma depois da entrega e separa as permissões", () => {
    const { ctx, p, a } = setup();
    const client: Context = { ...ctx, actor: "client" };
    expect(() => apply(client, "plan.room.save", { name: "Sala" })).toThrow(/restrito/);
    expect(() => suggest(client, { kind: "worker", name: "Ana", dailyRate: 12 })).toThrow(/restrito/);
    expect(() => applyPlan(client, brief)).toThrow(/restrito/);
    p.status = "Entregue";
    expect(() => applyPlan(ctx, brief)).toThrow(/encerrado/);
    expect(() => apply(ctx, "plan.task.save", a)).toThrow(/encerrado/);
    expect(() => suggest(ctx, { kind: "progress", taskId: a.id, progress: 0 })).toThrow(/encerrado/);
  });

  it("rejeita comandos, datas, nomes e avanços inválidos", () => {
    const { ctx, a } = setup();
    for (const attrs of [
      { progress: -1 },
      { progress: 101 },
      { progress: 0.9 },
      { start: "2025-02-29" },
      { end: shift(a.start, -1) },
      { end: shift(a.start, 3650) },
      { name: " " },
      { extra: true },
    ]) {
      expect(() => apply(draft(ctx), "plan.task.save", { ...a, ...attrs })).toThrow();
    }
    expect(() => apply(ctx, "plan.task.vazio", {})).toThrow(/desconhecida/);
    expect(() => apply(ctx, "plan.vazio", {})).toThrow(/desconhecida/);
    expect(() => suggest(ctx, { kind: "issue", title: "Texto", detail: "X" })).toThrow();
    expect(() => applyPlan(ctx, { ...brief, phases: [] })).toThrow();
  });

  it("mantém durações válidas mesmo com tarefas paralelas em etapas curtas", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 55 }), fc.integer({ min: 1, max: 15 }), (days, count) => {
        const ctx = fixture();
        applyPlan(ctx, {
          phases: [{ name: "Etapa", days, tasks: Array.from({ length: count }, (_, i) => String(i)) }],
          workers: [],
          materials: [],
        });
        const f = phases(ctx.project)[0];
        const list = tasks(ctx.project);
        expect(list.every((t) => duration(t) > 0 && t.start >= f.start && t.end <= f.end)).toBe(true);
        expect(list[0].start).toBe(f.start);
        expect(list.at(-1)?.end).toBe(f.end);
        expect(duration(f)).toBe(days);
      }),
    );
  });
});
