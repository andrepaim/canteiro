import { describe, expect, it } from "vitest";
import { shift } from "../src/domain/common.ts";
import { portal } from "../src/domain/portal.ts";
import type { Context } from "../src/domain/types.ts";
import { createWorkspace } from "../src/domain/workspace.ts";
import { changeImpact, historical } from "../src/finance/insights.ts";
import { accounts, apply, summary } from "../src/finance/model.ts";
import {
  compareAccounts,
  invoiceMatches,
  matchEvidence,
  otherProjects,
  pendingBank,
  pendingInvoices,
} from "../src/finance/reconcile.ts";
import { fromMovement } from "../src/intelligence/intake.ts";
import { apply as inbox } from "../src/intelligence/model.ts";
import { fixture } from "./fixture.ts";

function bill(ctx: Context, amount: number, party = "Loja de Tintas", reimbursable = false) {
  apply(ctx, "finance.bill.add", { name: "Tinta", party, due: ctx.today, amount, reimbursable });
  return `cost:${ctx.project.finance.bills.at(-1)?.id}`;
}
function pending(ctx: Context, amount: number, source = "123") {
  const item = fromMovement(ctx.project, source, {
    amount,
    party: "Loja de Tintas",
    direction: "out",
    day: ctx.today,
    memo: "PIX de teste",
  });
  inbox(ctx, "ai.import", { items: [item] });
  return pendingBank(ctx.project)[0];
}
function sample() {
  const ctx = fixture();
  const a = bill(ctx, 3000),
    b = bill(ctx, 5000, "Loja de Tintas", true);
  const entry = pending(ctx, 8000);
  const parts = [
    { targetId: a, amount: 3000 },
    { targetId: b, amount: 5000 },
  ];
  const payload = { id: entry.id, parts };
  return { ctx, p: ctx.project, a, b, entry, parts, payload };
}

describe("Conciliação por evidências", () => {
  it("identifica o conjunto, alimenta cada saldo uma vez e estorna o movimento inteiro", () => {
    const { ctx, p, parts, payload, entry } = sample();
    const before = structuredClone(entry.original);
    expect(compareAccounts(p, entry.original).parts).toEqual(parts);
    apply(ctx, "finance.reconcile", payload);
    expect(entry.original).toEqual(before);
    expect(entry.status).toBe("Confirmada");
    expect(summary(p)).toMatchObject({ paid: 8000, payable: 0, advanced: 5000 });
    expect(p.finance.payments.map((t) => [t.amount, t.sourceId, t.party, t.day])).toEqual(
      parts.map((t) => [t.amount, entry.ref, entry.original.party, ctx.today]),
    );
    expect(() => apply(ctx, "finance.reconcile", payload)).toThrow();
    expect(() => inbox(ctx, "ai.confirm", { id: entry.id, suggestion: entry.original })).toThrow();
    apply(ctx, "finance.reverse", { id: p.finance.payments[1].id, reason: "Corrigir" });
    expect(summary(p)).toMatchObject({ paid: 0, payable: 8000, advanced: 0 });
    expect(p.finance.payments.every((t) => t.reversal?.reason === "Corrigir")).toBe(true);
    expect(() => apply(ctx, "finance.reverse", { id: p.finance.payments[0].id, reason: "Duplicado" })).toThrow();
  });
  it("não desfaz só uma parte quando o reembolso vinculado impede o estorno", () => {
    const { ctx, p, payload, b } = sample();
    apply(ctx, "finance.reconcile", payload);
    apply(ctx, "finance.payment", {
      amount: 5000,
      targetId: b.replace("cost:", "refund:"),
      direction: "in",
      party: p.client,
      day: ctx.today,
    });
    const before = structuredClone(p);
    expect(() => apply(ctx, "finance.reverse", { id: p.finance.payments[0].id, reason: "Erro" })).toThrow(/reembolso/);
    expect(p).toEqual(before);
  });
  it("rejeita somas, duplicações, evidências externas e adulteração sem gravar nenhuma parcela", () => {
    const { ctx, p, payload, a, b, parts } = sample();
    const before = structuredClone(p);
    for (const change of [
      { amount: 8000 },
      { party: "Outro" },
      { day: ctx.today },
      { direction: "in" },
      { sourceId: "novo" },
      { parts: [parts[0], { targetId: b, amount: 4999 }] },
      { parts: [parts[0], { targetId: a, amount: 5000 }] },
      {
        parts: [
          { targetId: a, amount: 2999 },
          { targetId: b, amount: 5001 },
        ],
      },
      { parts: [parts[0], { targetId: "cost:outra", amount: 5000 }] },
      { parts: [parts[0], { targetId: "", amount: 5000 }] },
      { fileIds: ["outra-obra"] },
      { messageRefs: ["outra-mensagem"] },
    ]) {
      expect(() => apply(ctx, "finance.reconcile", { ...payload, ...change })).toThrow();
      expect(p).toEqual(before);
    }
    expect(() => apply({ ...ctx, actor: "client" }, "finance.reconcile", payload)).toThrow();
  });
  it("preserva a baixa manual existente em uma alocação e detecta duplicata do movimento inteiro", () => {
    const { ctx, p, payload, a } = sample();
    apply(ctx, "finance.payment", {
      day: ctx.today,
      amount: 3000,
      targetId: a,
      direction: "out",
      party: "Loja de Tintas",
    });
    expect(compareAccounts(p, pendingBank(p)[0].original).parts).toEqual(payload.parts);
    const first = p.finance.payments[0].id;
    apply(ctx, "finance.reconcile", payload);
    expect(p.finance.payments).toHaveLength(2);
    expect(p.finance.payments[0]).toMatchObject({ id: first, sourceId: "saldo:123" });
    const other = sample();
    apply(other.ctx, "finance.payment", {
      day: other.ctx.today,
      amount: 8000,
      direction: "out",
      party: "Loja de Tintas",
    });
    expect(() => apply(other.ctx, "finance.reconcile", other.payload)).toThrow(/manual/);
    expect(summary(other.p).paid).toBe(8000);
  });
  it("compara valor, contraparte e mensagens sem publicar os dados privados", () => {
    const { ctx, p, payload, entry } = sample();
    const intake = {
      category: "Nota fiscal",
      hash: "hash",
      description: "Dados privados",
      party: "Loja de Tintas",
      amount: 8000,
      refs: ["wa:1"],
      version: 1,
      original: "nota.pdf",
      authors: ["Pessoa"],
      saved: ctx.now,
    };
    const file = { id: "nota", name: "nota.pdf", day: ctx.today, size: 123, mime: "application/pdf", intake };
    p.files.push(file, { ...file, id: "antiga", intake: { ...intake, amount: 7000 } });
    p.inbox.messages = ["Entrega de latas", "Paguei R$ 80,00", "Bom dia", "Paguei R$ 80,00"].map((text, i) => ({
      day: i === 3 ? shift(ctx.today, -45) : ctx.today,
      text,
      ref: `wa:${i + 1}`,
      author: "Outra pessoa",
      origin: "WhatsApp",
    }));
    const matches = matchEvidence(p, entry.original);
    expect(matches.files.map((f) => [f.file.id, f.conflict])).toEqual([
      ["nota", false],
      ["antiga", true],
    ]);
    expect(matches.messages.map((m) => m.message.ref)).toEqual(["wa:1", "wa:2"]);
    apply(ctx, "finance.reconcile", { ...payload, fileIds: ["nota"], messageRefs: ["wa:2"] });
    expect(p.finance.reviews?.[0]).toMatchObject({ fileIds: ["nota"], messages: [{ ref: "wa:2" }] });
    expect(JSON.stringify(portal(p, "Empresa"))).not.toMatch(/nota.pdf|Dados privados|wa:|Paguei|saldo:123/);
  });
  it("detecta pagamento parcial e várias contas sem escolher silenciosamente um destino", () => {
    const ctx = fixture();
    const targetId = bill(ctx, 9500);
    const { original } = pending(ctx, 8900);
    expect(compareAccounts(ctx.project, original).parts).toEqual([{ targetId, amount: 8900 }]);
    bill(ctx, 9500);
    expect(compareAccounts(ctx.project, original).parts).toEqual([]);
  });
  it("move só o movimento pendente entre obras e remove a associação e os anexos da origem", () => {
    const { ctx, p, entry, payload } = sample();
    const job = { ...fixture().project, id: "outra" };
    ctx.workspace.projects.push(job);
    const account = bill({ ...ctx, project: job }, 8000);
    expect(otherProjects(ctx.workspace, p, entry.original)).toEqual([job]);
    entry.context = "Texto privado";
    entry.fileId = "arquivo-privado";
    apply(ctx, "finance.transfer", { id: entry.id, to: job.id });
    expect(pendingBank(p)).toEqual([]);
    expect(pendingBank(job)[0].original.targetId).toBe(account);
    expect(JSON.stringify(job.inbox)).not.toMatch(/Texto privado|arquivo-privado/);
    expect(() => apply(ctx, "finance.reconcile", payload)).toThrow();
    apply({ ...ctx, project: job }, "finance.reconcile", {
      id: entry.id,
      parts: [{ targetId: account, amount: 8000 }],
    });
    expect(accounts(job).find((a) => a.id === account)?.open).toBe(0);
    expect(summary(p).paid).toBe(0);
  });
});

it("compara o custo de obras concluídas por mediana, data, unidade e tamanho de amostra", () => {
  const { today, id } = fixture();
  const workspace = createWorkspace(today, id, true);
  const completed = workspace.projects.find((p) => p.status === "Entregue");
  if (!completed) throw Error("Sem obra entregue");
  const copy = structuredClone(completed);
  copy.id = "outra";
  copy.site.handoverDay = shift(completed.site.handoverDay, 1);
  for (const w of copy.planning.workers) for (const work of w.logs) work.value *= 2;
  workspace.projects.push(copy);
  const row = historical(workspace).prices.find((t) => t.name === "Pedreiro");
  expect(row).toMatchObject({ sample: 2, median: 67500, min: 45000, max: 90000 });
  expect(row?.points[0]).toMatchObject({ id: copy.id, day: copy.site.handoverDay, price: 90000 });
});

it("compara a revisão com o contrato e com a versão anterior sem alterar a obra", () => {
  const { project: p } = fixture(true);
  const change = p.finance.changes[0];
  const before = structuredClone(p);
  const draft = { ...change, title: p.finance.proposals[0].lines[0].name, version: 2, cost: 0, days: 2, price: 10000 };
  const impact = changeImpact(p, draft);
  expect(impact.lines.length).toBeGreaterThan(0);
  expect(impact.previous).toEqual(change);
  expect(impact.questions.some((q) => q.includes("frete"))).toBe(true);
  expect(impact.proposedPrice).toBe(summary(p).price + 10000);
  expect(impact.proposedEnd).toBe(shift(p.end, 2));
  expect(p).toEqual(before);
});

it("associa uma nota ao compromisso existente sem duplicar a despesa ou registrar pagamento", () => {
  const { ctx, p, a, b } = sample();
  const fileId = "nota-1",
    party = "Loja de Tintas";
  p.files.push({
    id: fileId,
    name: "NF-1.pdf",
    day: ctx.today,
    size: 20,
    mime: "application/pdf",
    intake: {
      hash: "hash-1",
      category: "Nota fiscal",
      description: "Compra de tinta",
      amount: 3000,
      party,
      refs: [],
      version: 1,
      original: "nf.pdf",
      authors: [party],
      saved: ctx.now,
    },
  });
  const before = summary(p);
  expect(pendingInvoices(p)).toHaveLength(1);
  expect(invoiceMatches(p, fileId).map((t) => t.id)).toEqual([a]);
  expect(() => apply(ctx, "finance.invoice.link", { fileId, targetId: b })).toThrow();
  apply(ctx, "finance.invoice.link", { fileId, targetId: a });
  expect(p.files[0].intake?.linked).toBe(a);
  expect(pendingInvoices(p)).toHaveLength(0);
  expect(() =>
    apply(ctx, "finance.bill.add", { name: "Duplicação", amount: 3000, due: ctx.today, party, fileId }),
  ).toThrow(/já está vinculada/);
  expect(summary(p)).toEqual(before);
});
