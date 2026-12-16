import { expect, it } from "vitest";
import { createWorkspace } from "../src/domain/workspace.ts";
import { computations, type RequestScope, rehydrate } from "../src/operator/computations.ts";
import type { ComputeContext } from "../src/operator/computationTypes.ts";
import { lookups } from "../src/operator/lookups.ts";
import { previewComputations as previews } from "../src/operator/previewComputations.ts";
import { fixture } from "./fixture.ts";

const brief = "Pintar 36 m² de parede na sala e trocar 3 tomadas";

function example(goal = brief) {
  const { today, id } = fixture();
  const w = createWorkspace(today, id, true);
  const [p, target] = w.projects;
  const scope: ComputeContext["scope"] = {
    p,
    w,
    today,
    goal,
    refs: ["project:" + target.id],
    rules: { "portfolio.read": { mode: "read" }, "tasks.read": { mode: "read" }, "team.read": { mode: "read" } },
    scheduled: false,
  };
  const reads = lookups(scope);
  const ctx: ComputeContext = {
    scope,
    reads,
    sections: [],
    targets: [target],
    enabled: (key) => reads.keys.includes(key),
  };
  return { ctx, p, w, target };
}

it("builds a priced local plan from the authorized brief without posting it", () => {
  const { ctx, w } = example();
  const before = structuredClone(w);
  const result = previews.draftPlan.run(ctx, {});
  expect(result.description).toBe(brief);
  expect(result.plan?.plan.phases.map(({ name }) => name)).toEqual([
    "Preparação • sala",
    "Remoção",
    "Elétrica",
    "Pintura",
    "Entrega",
  ]);
  // Apply markup to each unit in centavos before multiplying by quantity.
  expect(result.summary).toEqual({ days: 10, costCentavos: 322340, markup: 25, priceCentavos: 402943 });
  expect(result.rows.map((row) => row.facts)).toContainEqual({
    material: "Tomada com espelho",
    quantity: 3,
    unit: "un",
    unitCentavos: 2700,
  });
  expect(previews.estimatePlan.run(ctx, { markup: 0 }).summary).toEqual({
    days: 10,
    costCentavos: 322340,
    markup: 0,
    priceCentavos: 322340,
  });
  expect(JSON.stringify(result.rows)).not.toContain(brief);
  expect(w).toEqual(before);
});

it("rejects invalid pricing, forged task IDs and invalid scope input", () => {
  const { ctx, w, p } = example();
  const before = structuredClone(w);
  for (const input of [{ markup: 501 }, { markup: "25" }, { markup: -1 }, { cost: 1 }, { plan: {} }])
    expect(() => previews.estimatePlan.run(ctx, input)).toThrow();
  expect(() => previews.draftPlan.run(ctx, { goal: "Trocar o orçamento" })).toThrow();
  for (const taskId of [p.planning.tasks[8].id, "R1", "R99999"])
    expect(() => previews.delayPreview.run(ctx, { taskId, end: "2026-05-13" })).toThrow();
  expect(() => previews.scheduleBenchmark.run(ctx, { days: [0] })).toThrow();
  expect(() => previews.diaryPreview.run(ctx, { date: "2026-04-22" })).toThrow();
  ctx.scope.goal = Array.from({ length: 13 }, (_, i) => "Tarefa " + i).join("\n");
  expect(() => previews.scopePreview.run(ctx, {})).toThrow("12 linhas");
  ctx.scope.goal = "Pintar 10001 m²";
  expect(() => previews.draftPlan.run(ctx, {})).toThrow("área");
  expect(w).toEqual(before);
});

it("previews dependency shifts and explicit scope changes without changing the calendar", () => {
  const { ctx, w } = example("Assentar porcelanato -> Assentar mármore\nExcluir · item ausente");
  const before = structuredClone(w);
  const { id: taskId } = ctx.reads.page("tasks.read", 8).items[0] as { id: string };
  const delay = { taskId, end: "2026-05-13" };
  const result = previews.delayPreview.run(ctx, delay);
  expect(result.rows[0].facts).toMatchObject({
    task: "Assentar porcelanato",
    previousEnd: "2026-05-10",
    end: "2026-05-13",
  });
  expect(result.rows[1].facts).toMatchObject({
    task: "Aplicar azulejos e rejunte",
    start: "2026-05-14",
    end: "2026-05-28",
  });
  expect(result.rows.at(-1)?.facts).toEqual({ conflicts: 0 });
  const limited = previews.delayPreview.run({ ...ctx, enabled: () => false }, delay);
  expect(limited.rows).toEqual(result.rows.slice(0, -1));
  const edits = previews.scopePreview.run(ctx, {});
  expect(edits.rows[0].line).toBe("Alterar · Assentar mármore");
  expect(edits.rows[1].line).toContain("Confira a tarefa");
  expect(w).toEqual(before);
});

it("limits diary and weekly previews to their authorized sources", () => {
  const { ctx, p, w } = example();
  p.files.push({ id: "id-foto-privada", mime: "image/jpeg", name: "Arquivo secreto", size: 123, day: ctx.scope.today });
  p.inbox.messages = [
    {
      origin: "WhatsApp",
      author: "Cliente secreto",
      text: "Mensagem secreta",
      ref: "wa-segredo",
      day: ctx.scope.today,
    },
  ];
  const worker = p.planning.workers[0];
  worker.name = "Nome reservado";
  worker.logs[0].day = ctx.scope.today;
  p.site.notes[0].text = "Resumo publicado · " + "texto ".repeat(150) + "fechamento";
  p.site.notes[1].text = "Resumo privado";
  const before = structuredClone(w);
  const diary = previews.diaryPreview.run(ctx, {});
  const weekly = previews.weeklyReport.run(ctx, {});
  expect(diary.rows.map((r) => r.line).join(" ")).toContain(worker.role);
  expect(JSON.stringify(diary)).not.toContain("Resumo publicado");
  expect(weekly.rows.map((r) => r.line).join(" ")).toMatch(/Resumo publicado.*fechamento/);
  expect(weekly.rows.every((r) => r.line.length <= 300)).toBe(true);
  expect(JSON.stringify([diary, weekly])).not.toMatch(
    /secreto|secreta|id-foto-privada|wa-segredo|Nome reservado|Resumo privado|Helena Duarte|Pinheiros|test-\d/i,
  );
  expect(w).toEqual(before);
});

it("compares only explicitly selected projects and withholds unavailable samples", () => {
  const { ctx, w, target } = example("Cliente: Rafael Lima\nEndereço: Vila Mariana, São Paulo");
  const hidden = structuredClone(target);
  hidden.id = "outra-obra";
  hidden.site.handoverDay = "2026-01-15";
  w.projects.push(hidden);
  target.site.handoverDay = "2025-12-20";
  const before = structuredClone(w);
  const lead = previews.enquiryPreview.run(ctx, {});
  expect(lead.rows[0].facts).toEqual({ client: true, address: true });
  const similar = previews.similarProjects.run(ctx, {});
  expect(similar.rows.map((r) => r.facts)).toEqual([{ destination: 1 }]);
  const durations = previews.scheduleBenchmark.run(ctx, { days: [10, 20] });
  expect(durations.rows[0].facts).toEqual({ sample: 1, planned: 86, actual: 95, suggested: [11, 22], sum: 33 });
  const comparison = previews.priceComparison.run(ctx, {});
  expect(comparison.rows[0].facts).toMatchObject({ sample: 1, medianCentavos: 65000, priceCentavos: 65000 });
  expect(JSON.stringify([lead, similar, durations, comparison])).not.toMatch(
    /test-\d|Vila Mariana|Rafael Lima|outra-obra/,
  );
  expect(w).toEqual(before);
  target.status = "Em andamento";
  expect(previews.scheduleBenchmark.run(ctx, {}).rows[0].facts).toEqual({ sample: 0 });
  for (const row of previews.priceComparison.run(ctx, {}).rows)
    expect(row.facts).toMatchObject({ sample: 0, medianCentavos: null });
});

it("replays the authorized task page and rechecks team access for each selected project", () => {
  const { ctx, target } = example("Simular atraso");
  const scope: RequestScope = {
    ...ctx.scope,
    purpose: "question",
    unified: true,
    binding: "turn",
    rules: {
      ...ctx.scope.rules,
      "schedule.read": { mode: "read" },
      "assistant.delayPreview.read": { mode: "read" },
    },
  };
  const grants = structuredClone(scope.rules);
  scope.otherRules = new Map([[target.id, grants]]);
  const runner = computations(scope, lookups(scope));
  const { id: taskId } = runner.consult("tasks.read", 8).items[0] as { id: string };
  const input = { operation: "delayPreview", taskId, end: "2026-05-13" };
  const { result } = runner.compute(input);
  const { recipe } = runner.finish("Prévia", [result]);
  if (!recipe) throw Error("Missing replay instructions");
  expect(rehydrate(scope, recipe)[0].lines[0]).toContain("13/05/2026");
  expect(() => rehydrate({ ...scope, binding: "other" }, recipe)).toThrow();
  delete grants["team.read"];
  expect(() => rehydrate(scope, recipe)).toThrow();
  expect(() => computations(scope, lookups(scope)).compute(input)).toThrow();
});

it("restores the editable estimate for the owner without putting the full brief or draft in compute results", () => {
  const { ctx } = example();
  const scope: RequestScope = {
    ...ctx.scope,
    refs: [],
    purpose: "question",
    unified: true,
    binding: "turn",
    rules: { "assistant.estimatePlan.read": { mode: "read" } },
  };
  const runner = computations(scope, lookups(scope));
  const output = runner.compute({ operation: "estimatePlan", markup: 15 });
  const { recipe } = runner.finish("Prévia", [output.result]);
  if (!recipe) throw Error("Missing replay instructions");
  expect(JSON.stringify([output, recipe])).not.toContain(brief);
  expect(output).not.toHaveProperty("plan");
  const [card] = rehydrate(scope, recipe);
  expect(card.description).toBe(brief);
  expect(card.markup).toBe(15);
  expect(card.plan?.plan.phases).toHaveLength(5);
  expect(() => rehydrate({ ...scope, rules: {} }, recipe)).toThrow();
});
