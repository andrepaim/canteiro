import fastify from "fastify";
import { describe, expect, it, vi } from "vitest";
import { importFinding } from "../src/application/review.ts";
import { analyzeQueue, merge } from "../src/automation/collect.ts";
import { blankRules, eligibleForAutomaticAnalysis } from "../src/automation/model.ts";
import { registerAutomation } from "../src/automation/routes.ts";
import { portal } from "../src/domain/portal.ts";
import { applyOwner } from "../src/domain/workspace.ts";
import { summary } from "../src/finance/model.ts";
import { deliveryReplies } from "../src/inbox/delivery.ts";
import { fromMessage, fromMovement } from "../src/inbox/intake.ts";
import * as live from "../src/intelligence/live.ts";
import { archive } from "../src/server/storage.ts";
import * as connector from "../vendor/work-ledger/src/connectors/run.ts";
import { fixture } from "./fixture.ts";

function scenario() {
  const ctx = fixture();
  const { project: p, workspace: w, today, now } = ctx;
  const run = (type: string, input: unknown) => applyOwner(w, p.id, type, input, ctx);
  run("finance.bill.add", { name: "Cimento", party: "Loja", amount: 160000, due: today });
  const m = fromMessage(p, {
    ref: "m1",
    origin: "WhatsApp",
    author: "Equipe",
    day: today,
    text: "Acertar a entrega até sexta",
    source: { at: now, thread: "grupo", owner: false },
  });
  const bank = fromMovement(p, "t1", { party: "Loja", amount: 160000, direction: "out", day: today, memo: "PIX" });
  if (bank.suggestion.kind !== "payment" || !bank.suggestion.targetId) throw Error("Vínculo local esperado.");
  const s = bank.suggestion;
  p.connections = {
    chats: [{ id: "grupo", kind: "group", name: "Obra", person: "project" }],
    account: { id: "conta", name: "Banco" },
  };
  const rules = { ...blankRules(w), chats: ["grupo"], account: "conta", interval: 60 as const, ai: true };
  p.automation = { rules, queue: [m, bank] };
  return { ctx, p, w, today, now, run, m, bank, s, rules };
}

describe("contrato da aplicação sem provedor", () => {
  it("preserva duas leituras, o extrato e a visão do cliente até uma única confirmação", () => {
    const { ctx, p, w, run, today, m, bank, s } = scenario();
    const before = portal(p, w.business);
    const replay = () => merge(w, p, [m, bank], today).queue;
    for (let i = 0; i < 2; i++) expect(replay().map((c) => c.ref)).toEqual(["saldo:t1", "m1"]);
    expect(summary(p).paid).toBe(0);
    const id = importFinding(w, p.id, { ...bank, context: "Valor e fornecedor coincidem." }, ctx);
    expect(p.inbox.entries[0].context).toContain("Valor e fornecedor coincidem.");
    expect(portal(p, w.business)).toEqual(before);
    expect(replay()).toEqual([m]);
    expect(p.inbox.entries[0]).toMatchObject({ id, preparedBy: "agent", status: "Pendente" });
    expect(summary(p).paid).toBe(0);
    expect(() => run("ai.confirm", { id, suggestion: { ...s, targetId: undefined } })).toThrow("Escolha a conta");
    expect(() => run("ai.confirm", { id, suggestion: { ...s, amount: 1 } })).toThrow("extrato");
    run("ai.confirm", { id, suggestion: s });
    run("ai.import", { items: [bank] });
    expect(() => importFinding(w, p.id, bank, ctx)).toThrow("mudaram");
    expect(() => run("ai.confirm", { id, suggestion: s })).toThrow("revisada");
    expect(p.finance.payments).toHaveLength(1);
    expect(summary(p).paid).toBe(160000);
    expect(p.inbox.entries).toHaveLength(1);
    expect(JSON.stringify(portal(p, w.business))).not.toContain("saldo:t1");
  });
  it("revalida as evidências e o saldo na importação e na confirmação", () => {
    const { ctx, p, w, run, bank, s } = scenario();
    for (const item of [
      { ...bank, text: "editado" },
      { ...bank, suggestion: { ...s, amount: 1 } },
      { ...bank, suggestion: { ...s, targetId: "contract" } },
      { ...bank, supporting: ["m1"] },
    ])
      expect(() => importFinding(w, p.id, item, ctx)).toThrow("mudaram");
    expect(p.inbox.entries).toHaveLength(0);
    const id = importFinding(w, p.id, bank, ctx);
    run("finance.bill.cancel", { id: p.finance.bills[0].id, reason: "Cancelamento" });
    expect(() => run("ai.confirm", { id, suggestion: s })).toThrow("compatível");
    expect(p.inbox.entries[0].status).toBe("Pendente");
    expect(p.finance.payments).toHaveLength(0);
  });
  it("mantém evidências da mesma conversa e não repõe ocorrências recusadas", () => {
    const { ctx, p, w, m, run, today } = scenario();
    if (!m.source) throw Error("Mensagem sem origem");
    const other = { ...m, ref: "m2", text: "De manhã", source: { ...m.source, thread: "outro" } };
    p.automation?.queue?.push(other);
    const item = {
      ...m,
      supporting: ["m2"],
      suggestion: {
        kind: "followup" as const,
        category: "Providência" as const,
        title: "Conferir entrega",
        detail: "Sexta",
        owner: "",
        due: "",
      },
    };
    expect(() => importFinding(w, p.id, item, ctx)).toThrow("evidência");
    other.source.thread = "grupo";
    const id = importFinding(w, p.id, item, ctx);
    expect(p.inbox.messages?.map((r) => r.ref)).toEqual(["m1", "m2"]);
    expect(p.inbox.followups).toBeUndefined();
    run("ai.reject", { id });
    expect(merge(w, p, [m, other], today).queue.map((r) => r.ref)).toEqual(["saldo:t1"]);
    expect(p.inbox.entries[0].status).toBe("Recusada");
  });
});

it("verifica o lote inteiro antes das exclusões e nunca envia os itens reservados", async () => {
  const { w, p, m, bank, today, rules } = scenario();
  const state = p.automation ?? {};
  const ai = vi.fn(() => {
    throw Error("Não consultar");
  });
  expect(eligibleForAutomaticAnalysis(w, p, rules, [m, bank])).toBe(true);
  expect(eligibleForAutomaticAnalysis(w, p, rules, Array(101).fill(m))).toBe(false);
  const reserved = new Set([m.ref, bank.ref]);
  expect(await analyzeQueue(w, p, today, rules, state, ai, reserved)).toBeUndefined();
  w.projects.push({ ...p, id: "outra", connections: { chats: p.connections?.chats ?? [] } });
  expect(eligibleForAutomaticAnalysis(w, p, rules, [m, bank])).toBe(false);
  expect((await analyzeQueue(w, p, today, rules, state, ai, reserved))?.lastError).toContain("compartilhadas");
  expect(ai).not.toHaveBeenCalled();
});

it("persiste a coleta antes da análise, mesmo com falha externa, e separa o autor do agendamento", async () => {
  const { w, p, m, today, now, rules } = scenario();
  p.automation = { rules: { ...rules, account: "" } };
  const db = archive(":memory:", () => w);
  const app = fastify();
  const afterCollect = vi.fn(),
    afterTick = vi.fn();
  const atAnalysis = vi.fn();
  const ai = () => ({
    model: "teste",
    plan: async () => {
      atAnalysis(db.read().projects[0].automation);
      throw Error("Falha externa");
    },
  });
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  try {
    vi.spyOn(connector, "runner").mockReturnValue(async () => ({ ok: false, refusal: "not-installed" }));
    vi.spyOn(live, "read").mockResolvedValue({ items: [m], syncedAt: now, skipped: 0 });
    registerAutomation(app, {
      db,
      demo: false,
      time: () => Date.parse(now),
      today: () => today,
      get: db.read,
      project: () => p,
      options: () => ({ WhatsApp: true, Saldo: false, model: true }),
      syncSaldo: async () => true,
      syncWhatsApp: async () => true,
      ai,
      owner: () => "teste",
      checked: (fn) => fn(),
      afterCollect,
      afterTick,
    });
    await app.ready();
    await vi.advanceTimersByTimeAsync(60000);
    expect(atAnalysis).toHaveBeenCalledWith(
      expect.objectContaining({ queue: [m], lastRead: new Date(now).toISOString() }),
    );
    expect(db.read().projects[0].automation).toMatchObject({
      queue: [m],
      lastError: expect.stringContaining("Falha na análise"),
    });
    expect(db.events()).toMatchObject([
      { kind: "automation.analysis", actor: "system" },
      { kind: "automation.scheduled", actor: "system" },
    ]);
    expect(afterCollect).not.toHaveBeenCalled();
    expect(afterTick).toHaveBeenCalledOnce();
    const res = await app.inject({
      method: "POST",
      url: "/api/ai/collect",
      payload: { projectId: p.id, revision: db.read().revision },
    });
    expect(res.statusCode).toBe(200);
    expect(db.events()[1]).toMatchObject({ kind: "automation.read", actor: "owner" });
    expect(afterCollect).toHaveBeenCalledWith(p.id);
  } finally {
    await app.close();
    db.close();
    vi.useRealTimers();
    vi.restoreAllMocks();
  }
});

it("mantém o acompanhamento da entrega parcial independente do estoque e exibe respostas posteriores", () => {
  const { ctx, w, p, m, today, run } = scenario();
  p.planning.suppliers.push({ id: "loja", name: "Loja", contact: "" });
  p.planning.materials.push({
    id: "cimento",
    name: "Cimento",
    phaseId: "",
    reimbursable: false,
    unit: "saco",
    quantity: 40,
    unitCost: 500,
    quotes: [{ id: "q", supplierId: "loja", requested: today, unitCost: 500, expected: today }],
    order: { quoteId: "q", unitCost: 500, day: today, due: today, expected: today },
    movements: [],
  });
  if (!p.automation || !m.source) throw Error();
  const message = { ...m, text: "Entreguei 20 dos 40 sacos. O restante chega sexta." };
  p.automation.queue = [message];
  const suggestion = { kind: "delivery" as const, materialId: "cimento", day: today, quantity: 20 };
  const id = importFinding(w, p.id, { ...message, suggestion }, ctx, { followup: true });
  const reminder = p.inbox.entries.find((e) => e.suggestion.kind === "followup");
  expect(reminder).toMatchObject({
    preparedBy: "agent",
    relatedMessages: [m.ref],
    status: "Pendente",
    suggestion: { due: "", kind: "followup" },
  });
  if (!reminder) throw Error();
  run("ai.confirm", { id: reminder.id, suggestion: reminder.suggestion });
  expect(p.inbox.followups).toHaveLength(1);
  expect(p.planning.materials[0].movements).toHaveLength(0);
  run("ai.confirm", { id, suggestion });
  p.automation.queue = [{ ...m, text: "Correção, 18 sacos", ref: "reply", source: { ...m.source, reply: m.ref } }];
  expect(deliveryReplies(p)).toMatchObject([{ entry: { id, status: "Confirmada" }, item: { ref: "reply" } }]);
  expect(p.planning.materials[0].movements).toMatchObject([{ quantity: 20 }]);
  expect(p.finance.payments).toHaveLength(0);
});
