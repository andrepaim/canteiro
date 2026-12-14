import { describe, expect, it } from "vitest";
import { shift } from "../src/domain/common.ts";
import { portal } from "../src/domain/portal.ts";
import type { Suggestion } from "../src/domain/types.ts";
import { analyze } from "../src/intelligence/analyze.ts";
import { fromMessage, fromMovement } from "../src/intelligence/intake.ts";
import { apply, openFollowups, suggestInbox } from "../src/intelligence/model.ts";
import { diaryDraft, previewDelay } from "../src/intelligence/operations.ts";
import { applyPlan, apply as plan } from "../src/planning/model.ts";
import { inventory } from "../src/planning/resources.ts";
import { apply as site } from "../src/site/model.ts";
import { fixture } from "./fixture.ts";

function setup() {
  const ctx = fixture(),
    p = ctx.project,
    day = ctx.today;
  const material = { name: "Cerâmica", unit: "caixa", quantity: 10, unitCost: 9500 };
  plan(ctx, "plan.material.save", material);
  const m = p.planning.materials[0];
  const materialId = m.id;
  plan(ctx, "plan.supplier.save", { name: "Azulejaria" });
  const supplierId = p.planning.suppliers[0].id;
  plan(ctx, "plan.quote.request", { materialId, supplierId });
  const quoteId = m.quotes[0].id;
  const expected = shift(day, 1);
  const quote = { kind: "quote" as const, materialId, quoteId, unitCost: 8200, expected };
  function confirm(suggestion: Suggestion) {
    suggestInbox(ctx, suggestion, "Registro de teste");
    const entry = p.inbox.entries[0];
    apply(ctx, "ai.confirm", { id: entry.id, suggestion });
  }
  function order() {
    confirm(quote);
    plan(ctx, "plan.order.create", { materialId, quoteId, expected, due: expected });
  }
  const message = (text: string, author = "Fornecedor") =>
    fromMessage(p, { origin: "WhatsApp", day, text, author, ref: "mensagem" });
  return { ctx, p, m, materialId, day, quote, confirm, order, message };
}

describe("Operações por evidência", () => {
  it("mantém cotação separada do pedido e exige quantidade para entregas e devoluções", () => {
    const { p, m, day, materialId, quote, confirm, message, ctx } = setup();
    confirm(quote);
    expect(m.order).toBeNull();
    expect(m.quotes[0].unitCost).toBe(8200);
    plan(ctx, "plan.order.create", {
      materialId,
      quoteId: quote.quoteId,
      expected: quote.expected,
      due: quote.expected,
    });
    expect(() => confirm({ ...quote, unitCost: 42 })).toThrow(/pedido/);
    const missing = message("A cerâmica chegou.").suggestion;
    expect(missing).toMatchObject({ kind: "delivery", quantity: null });
    expect(() => confirm(missing)).toThrow(/quantidade/);
    expect(message("Chegaram 8 m² de cerâmica").suggestion).toMatchObject({ quantity: null });
    const item = message("Recebemos 6 de 10 caixas de cerâmica.");
    expect(item.suggestion).toMatchObject({ kind: "delivery", quantity: 6 });
    confirm(item.suggestion);
    expect(inventory(m)).toMatchObject({ available: 6, remaining: 4 });
    expect(() => confirm({ kind: "delivery", materialId, quantity: 5, day })).toThrow(/saldo/);
    confirm(message("Devolvi 2 caixas de cerâmica.").suggestion);
    expect(inventory(m)).toMatchObject({ available: 4, returned: 2, remaining: 4 });
    expect(p.finance.payments).toHaveLength(0);
  });
  it("preserva decisões anteriores e exige classificação explícita para retirar bloqueios da entrega", () => {
    const { ctx, p, day, message, confirm } = setup();
    const routine = message("Acompanhar aprovação da planta").suggestion;
    expect(routine).toMatchObject({ kind: "followup", category: "Decisão" });
    confirm(routine);
    confirm({ kind: "issue", title: "Piso", detail: "Aguardando a definição do acabamento." });
    const issue = p.site.issues[0];
    const complete = () => site(ctx, "site.handover", { day, evidence: "Vistoria e assinatura" });
    expect(complete).toThrow(/pendências/);
    const payload = { id: issue.id, suggestion: { ...routine, title: "Confirmar acabamento" } };
    apply(ctx, "ai.reclassify", payload);
    expect(() => apply(ctx, "ai.reclassify", payload)).toThrow();
    expect(p.inbox.entries[0].original.kind).toBe("issue");
    expect(issue.resolution).toContain("Reclassificada");
    expect(openFollowups(p)).toHaveLength(2);
    complete();
    apply(ctx, "ai.finish", { id: openFollowups(p)[0].id });
    expect(openFollowups(p)).toHaveLength(1);
  });
  it("permite classificar uma ocorrência antes de confirmar e não altera a evidência original", () => {
    const { ctx, p } = setup();
    suggestInbox(ctx, { kind: "issue", title: "Agendar", detail: "Agendar reunião." }, "Dados originais");
    const entry = p.inbox.entries[0];
    apply(ctx, "ai.confirm", {
      id: entry.id,
      suggestion: {
        kind: "followup",
        category: "Providência",
        title: "Agendar",
        detail: "Definir data",
        owner: "Rui",
        due: ctx.today,
      },
    });
    expect(entry.original.kind).toBe("issue");
    expect(p.site.issues).toEqual([]);
    expect(openFollowups(p)[0].entryId).toBe(entry.id);
  });
  it("compara dependências antes da aprovação sem alterar a obra", () => {
    const { ctx, p } = setup();
    applyPlan(ctx, {
      phases: [
        { name: "Base", days: 3, tasks: ["Nivelar"] },
        { name: "Acabamento", days: 2, tasks: ["Assentar"] },
      ],
      materials: [],
      workers: [],
    });
    const before = structuredClone(p);
    const task = p.planning.tasks[0];
    const result = previewDelay(p, ctx.workspace, task.id, shift(task.end, 4));
    expect(result.changed[1].end).toBe(shift(p.planning.tasks[1].end, 4));
    expect(p).toEqual(before);
  });
  it("o diário separa fatos confirmados de relatos e preserva arquivos privados em garantias", () => {
    const { ctx, p, day, message, confirm, order } = setup();
    order();
    confirm(message("Chegaram 3 caixas de cerâmica.").suggestion);
    plan(ctx, "plan.worker.save", {
      name: "Ana",
      role: "Pintura",
      kind: "Equipe",
      basis: "Hora",
      unit: "hora",
      quantity: 36,
      rate: 1200,
      due: day,
    });
    const work = message("Trabalhei 7,5 horas", "Ana").suggestion;
    expect(work.kind).toBe("work");
    confirm(work);
    expect(() => confirm(work)).toThrow(/apontamento/);
    expect(p.planning.workers[0].logs[0].value).toBe(9000);
    const fileId = "foto";
    p.files.push({ id: fileId, name: "foto.jpg", day, size: 123, mime: "image/jpeg" });
    const draft = diaryDraft(p, day);
    expect(draft.text).toContain("Ana · 7,5 h");
    expect(draft.text).toContain("3 caixa");
    expect(draft.photos[0].id).toBe(fileId);
    confirm({ kind: "diary", text: draft.text, day, next: "Conferir lote" });
    const suggestion = {
      kind: "warranty",
      title: "Revestimento",
      provider: "Loja",
      until: shift(day, 365),
      reminder: shift(day, 355),
    };
    apply(ctx, "ai.import", { items: [{ ...message("Garantia do piso"), origin: "Campo", fileId, suggestion }] });
    apply(ctx, "ai.confirm", { id: p.inbox.entries[0].id, suggestion });
    expect(p.site.warranties[0].files).toEqual([fileId]);
    expect(portal(p, "Empresa")).toMatchObject({ notes: [], files: [], warranties: [] });
  });
  it("não aceita mudança de contraparte ou descrição do Saldo ao confirmar", () => {
    const { p, ctx, day } = setup();
    const item = fromMovement(p, "s1", { day, party: "Ana", memo: "Extrato", amount: 150, direction: "out" });
    apply(ctx, "ai.import", { items: [item] });
    for (const change of [{ party: "Outra" }, { memo: "Outra" }])
      expect(() =>
        apply(ctx, "ai.confirm", { id: p.inbox.entries[0].id, suggestion: { ...item.suggestion, ...change } }),
      ).toThrow(/extrato/);
    expect(p.finance.payments).toHaveLength(0);
  });
  it("resolve apenas códigos de cotação e profissional da obra e omite os nomes na análise", async () => {
    const { p, ctx, day, message, quote } = setup();
    plan(ctx, "plan.worker.save", {
      name: "Antônio",
      role: "Pintura",
      kind: "Equipe",
      basis: "Hora",
      unit: "hora",
      quantity: 36,
      rate: 1200,
      due: day,
    });
    async function run(proposal: unknown) {
      return analyze(
        p,
        day,
        [message("Trabalhei 5 horas", "Antônio")],
        {
          model: "teste",
          plan: async (body) => {
            const input = JSON.parse(body).input[0].content[0].text;
            expect(input).not.toMatch(/Antônio|Azulejaria/);
            const data = JSON.parse(input);
            expect(data.workers[0].party).toBe(data.rows[0].author);
            const rows = [
              { row: "R1", supporting: [], uncertain: false, related: null, rationale: "Dados explícitos", proposal },
            ];
            return {
              status: "completed",
              output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ rows }) }] }],
            };
          },
        },
        "triage",
      );
    }
    const work = { kind: "work", workerId: "W1", day, quantity: 5, note: "" };
    expect((await run(work))[0].suggestion).toMatchObject({ workerId: p.planning.workers[0].id });
    expect((await run({ ...quote, materialId: "M1", quoteId: "Q1" }))[0].suggestion).toEqual(quote);
    await expect(run({ ...work, workerId: "W99" })).rejects.toThrow(/prévia/);
    await expect(run({ ...quote, materialId: "M9", quoteId: "Q1" })).rejects.toThrow(/prévia/);
  });
});

it("mantém entregas antigas pendentes até que a pessoa informe a quantidade", () => {
  const { ctx, p, materialId, m, day, order, message } = setup();
  order();
  const item = message("Cerâmica chegou");
  apply(ctx, "ai.import", { items: [item] });
  const entry = p.inbox.entries[0];
  // Snapshots created before counted deliveries stored neither field.
  Reflect.deleteProperty(entry.original, "quantity");
  Reflect.deleteProperty(entry.suggestion, "quantity");
  expect(() => apply(ctx, "ai.confirm", { id: entry.id, suggestion: entry.suggestion })).toThrow();
  expect(inventory(m).remaining).toBe(10);
  apply(ctx, "ai.confirm", { id: entry.id, suggestion: { kind: "delivery", materialId, day, quantity: 3 } });
  expect(inventory(m).remaining).toBe(7);
  expect(entry.original).not.toHaveProperty("quantity");
});

it("anexa somente evidências escolhidas e vinculadas ao relato", () => {
  const { ctx, p, day, message } = setup();
  p.files.push(...["foto", "outra"].map((id) => ({ id, name: id + ".jpg", day, mime: "image/jpeg", size: 120 })));
  const suggestion = { kind: "diary", day, text: "Chegada da equipe", next: "" };
  apply(ctx, "ai.import", { items: [{ ...message("Equipe"), origin: "Campo", fileId: "foto", suggestion }] });
  const id = p.inbox.entries[0].id;
  expect(() => apply(ctx, "ai.confirm", { id, suggestion, linkedFiles: ["outra"] })).toThrow(/anexos/);
  expect(p.site.notes).toEqual([]);
  apply(ctx, "ai.confirm", { id, suggestion, linkedFiles: [] });
  expect(p.site.notes[0]).toMatchObject({ published: false, files: [] });
  expect(p.inbox.entries[0].fileId).toBe("foto");
});
