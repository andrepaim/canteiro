import { z } from "zod";
import { cents, isoDate, label, shift } from "../domain/common.ts";
import type { Context, Project, Suggestion } from "../domain/types.ts";
import { costs, phases } from "../planning/model.ts";
import { active, addMilestone, paidFor, post, summary } from "./accounting.ts";
import {
  baseline,
  billSchema,
  changeSchema,
  checkFile,
  decisionSchema,
  extension,
  type Finance,
  type Line,
  lineSchema,
  milestoneSchema,
  multiply,
  parse,
  proposalSchema,
  quoteHeader,
  quoteTotals,
  requireItem,
  total,
  visibleLines,
} from "./contracts.ts";
import { invoiceMatches, pendingInvoices, reconcile, reverseMovement, transferMovement } from "./reconcile.ts";

export { accounts, paidFor, summary, targets } from "./accounting.ts";
export type { Finance } from "./contracts.ts";
export { alerts, cashflow, forecast } from "./insights.ts";

export function empty(): Finance {
  return { lines: [], proposals: [], changes: [], bills: [], payments: [], milestones: [] };
}
function checkPhase(p: Project, id: string) {
  if (id && !phases(p).some((t) => t.id === id)) throw new Error("Etapa ausente nesta obra.");
}
function editable(p: Project) {
  if (baseline(p)) throw new Error("O orçamento aprovado é permanente. Registre uma alteração de escopo.");
}
function updateDraft(p: Project, lines: Line[]) {
  editable(p);
  const totals = quoteTotals(lines);
  if (lines.length > 1000 || ![totals.price, totals.cost, totals.pass].every((n) => cents.safeParse(n).success))
    throw new Error("Limite do orçamento excedido.");
  const pending = p.finance.proposals.find((q) => q.status === "Aguardando");
  if (pending) pending.status = "Substituída";
  p.finance.lines = lines;
}
function importCosts(ctx: Context, data: unknown) {
  const { markup, source, only } = parse(
    z.object({ markup: z.number().int().min(0).max(500), source: label, only: z.array(label).max(1000).optional() }),
    data,
  );
  const p = ctx.project;
  const lines = p.finance.lines;
  const linked = new Set(lines.map((l) => l.costId));
  const additional: Line[] = [];
  const rates = new Map([
    ...p.planning.materials.map((m) => [m.id, m.unitCost] as const),
    ...p.planning.workers.map((w) => [w.id, w.rate] as const),
  ]);
  for (const cost of costs(p)) {
    if (linked.has(cost.id) || (only && !only.includes(cost.id))) continue;
    const quantity = cost.quantity;
    const unitCost = requireItem(rates.get(cost.id), "Preço de origem indisponível.");
    const mode = cost.reimbursable ? "pass" : cost.kind === "labor" ? "labor" : "unit";
    const unitPrice = cost.reimbursable ? 0 : multiply(unitCost, 100 + markup, 100);
    const item = parse(lineSchema, {
      name: cost.name,
      quantity,
      unit: cost.unit,
      mode,
      unitCost,
      unitPrice,
      source,
      phaseId: cost.phaseId,
      costId: cost.id,
    });
    additional.push({ ...item, id: ctx.id() });
  }
  if (additional.length) updateDraft(p, [...lines, ...additional]);
}
function saveLine(ctx: Context, type: string, data: unknown) {
  const p = ctx.project;
  const lines = p.finance.lines.slice();
  const add = type === "finance.line.add";
  const id = add ? ctx.id() : parse(z.object({ id: label }), data).id;
  const index = lines.findIndex((l) => l.id === id);
  if (!add && index < 0) throw new Error("Item não encontrado.");
  if (type === "finance.line.remove") lines.splice(index, 1);
  else {
    const line = parse(lineSchema, data);
    checkPhase(p, line.phaseId);
    if (line.costUnknown && (line.mode !== "fixed" || line.unitCost || line.costId))
      throw Error("Informe o custo da linha de orçamento.");
    if (line.costId) {
      const origin = costs(p).find((c) => c.id === line.costId);
      if (!origin || lines.some((l) => l.id !== id && l.costId === line.costId))
        throw new Error("Vínculo inválido ou já orçado.");
      if ((line.mode === "pass") !== origin.reimbursable)
        throw new Error("Confira o tipo de reembolso no planejamento.");
    }
    if (line.mode === "admin" && !line.rate) throw new Error("Informe a taxa de administração.");
    const { price, cost } = extension(line);
    if (!price && !cost) throw new Error("Informe o preço ou custo do item.");
    lines[add ? lines.length : index] = { ...line, id };
  }
  updateDraft(p, lines);
}
function decideQuote(ctx: Context, version: number, yes: boolean, proof: string) {
  const p = ctx.project;
  editable(p);
  const pending = p.finance.proposals.at(-1);
  if (pending?.status !== "Aguardando" || pending.version !== version)
    throw new Error("Proposta indisponível ou versão desatualizada.");
  pending.status = yes ? "Aprovada" : "Recusada";
  pending.decision = { who: ctx.actor, when: ctx.now, proof };
  if (yes && p.status === "Orçamento") p.status = "Em andamento";
}
export function clientQuote(ctx: Context, version: number, approved: boolean) {
  const input = parse(z.object({ version: z.number().int().positive(), approved: z.boolean() }), { version, approved });
  decideQuote(ctx, input.version, input.approved, "Portal do cliente");
}
const revision = z.object({ id: label, version: z.number().int().positive() });
function latest(p: Project, id: string, version: number) {
  const item = p.finance.changes.findLast((c) => c.id === id);
  if (!item || item.version !== version) throw new Error("Versão desatualizada. Consulte a alteração vigente.");
  return item;
}
function decideChange(ctx: Context, id: string, version: number, yes: boolean, proof: string) {
  const item = latest(ctx.project, id, version);
  if (item.status !== "Aguardando") throw new Error("A alteração não está aguardando resposta.");
  if (yes && item.days) ctx.project.end = parse(isoDate, shift(ctx.project.end, item.days));
  item.status = yes ? "Aprovada" : "Recusada";
  item.decision = { who: ctx.actor, when: ctx.now, proof };
}
export function clientDecision(ctx: Context, id: string, version: number, approved: boolean) {
  const input = parse(revision.extend({ approved: z.boolean() }), { id, version, approved });
  decideChange(ctx, input.id, input.version, input.approved, "Portal do cliente");
}

export function apply(ctx: Context, type: string, data: unknown) {
  const p = ctx.project;
  const f = p.finance;
  if (ctx.actor !== "owner") throw new Error("Acesso restrito à empresa.");
  switch (type) {
    case "finance.line.add":
    case "finance.line.edit":
    case "finance.line.remove":
      return saveLine(ctx, type, data);
    case "finance.import":
      return importCosts(ctx, data);
    case "finance.propose": {
      editable(p);
      const input = parse(proposalSchema, data);
      if (!f.lines.length) throw new Error("Inclua itens no orçamento antes de enviar.");
      if (!quoteTotals(f.lines).price && f.lines.some((l) => l.mode !== "pass"))
        throw new Error("Confira o preço de venda.");
      if (f.proposals.some((q) => q.status === "Aguardando")) throw new Error("Já há uma proposta em análise.");
      f.proposals.push({
        ...input,
        header: quoteHeader(p, ctx.workspace.business),
        lines: structuredClone(f.lines),
        version: f.proposals.length + 1,
        status: "Aguardando",
        created: ctx.now,
      });
      return;
    }
    case "finance.approve":
    case "finance.reject": {
      const { version, evidence } = parse(decisionSchema, data);
      return decideQuote(ctx, version, type === "finance.approve", evidence);
    }
    case "finance.change.add":
    case "finance.change.edit": {
      const change = parse(changeSchema, data);
      checkFile(p, change.fileId);
      let id = ctx.id(),
        version = 1;
      if (type === "finance.change.edit") {
        const prev = parse(revision, data);
        const item = latest(p, prev.id, prev.version);
        if (item.status === "Aprovada") throw new Error("Esta alteração já faz parte do contrato.");
        if (item.status !== "Recusada") item.status = "Substituída";
        id = item.id;
        version = item.version + 1;
      }
      f.changes.push({ ...change, id, version, created: ctx.now, status: "Rascunho" });
      return;
    }
    case "finance.change.publish": {
      const { id, version } = parse(revision, data);
      const change = latest(p, id, version);
      if (!baseline(p)) throw new Error("Aprove a proposta original antes de publicar alterações.");
      if (change.status !== "Rascunho") throw new Error("Apenas rascunhos podem ser publicados.");
      change.status = "Aguardando";
      return;
    }
    case "finance.change.decide": {
      const { id, version, approved, evidence } = parse(
        revision.extend({ approved: z.boolean(), evidence: label }),
        data,
      );
      return decideChange(ctx, id, version, approved, evidence);
    }
    case "finance.invoice.link": {
      const input = parse(z.strictObject({ fileId: label, targetId: label }), data);
      const file = pendingInvoices(p).find((f) => f.id === input.fileId);
      if (!file?.intake || !invoiceMatches(p, input.fileId).some((a) => a.id === input.targetId))
        throw Error("Confira a nota fiscal e a conta desta obra.");
      file.intake.linked = input.targetId;
      return;
    }
    case "finance.bill.add": {
      const bill = parse(billSchema, data);
      checkFile(p, bill.fileId);
      if (
        p.files.some((file) => file.id === bill.fileId && file.intake?.category === "Nota fiscal") &&
        !pendingInvoices(p).some((file) => file.id === bill.fileId)
      )
        throw Error("Esta nota fiscal já está vinculada. Confira a conta existente.");
      checkPhase(p, bill.phaseId);
      f.bills.push({ ...bill, id: ctx.id() });
      return;
    }
    case "finance.bill.incurred":
    case "finance.bill.cancel": {
      const { id } = parse(z.object({ id: label }), data);
      const bill = requireItem(
        f.bills.find((b) => b.id === id && !b.cancelled),
        "Conta não encontrada.",
      );
      if (type === "finance.bill.incurred") bill.incurred = true;
      else {
        if (paidFor(p, id)) throw new Error("Estorne as baixas vinculadas primeiro.");
        bill.cancelled = parse(z.object({ reason: label }), data).reason;
      }
      return;
    }
    case "finance.milestone":
      return addMilestone(ctx, parse(milestoneSchema, data));
    case "finance.milestone.cancel": {
      const { id } = parse(z.object({ id: label }), data);
      if (!f.milestones.some((m) => m.id === id) || active(p).some((t) => t.targetId === `part:${id}`))
        throw new Error("Parcela inválida ou com recebimentos.");
      f.milestones = f.milestones.filter((m) => m.id !== id);
      return;
    }
    case "finance.payment":
      return post(ctx, data);
    case "finance.reconcile":
      return reconcile(ctx, data);
    case "finance.transfer":
      return transferMovement(ctx, data);
    case "finance.reverse":
      return reverseMovement(ctx, data);
    default:
      throw new Error("Ação financeira desconhecida.");
  }
}
export function suggest(ctx: Context, s: Suggestion) {
  if (ctx.actor !== "owner") throw new Error("Acesso restrito à empresa.");
  if (s.kind === "payment") return post(ctx, s, parse(z.string().trim().min(1).max(512), s.sourceId));
  if (s.kind === "change")
    return apply(ctx, "finance.change.add", {
      title: s.title,
      price: s.price,
      cost: s.cost,
      days: s.days,
      evidence: "Sugestão revisada na caixa de entrada",
    });
  throw new Error("Sugestão financeira inválida.");
}

export function clientFinance(p: Project) {
  const f = p.finance;
  const base = baseline(p);
  const pending = f.proposals.find((q) => q.status === "Aguardando");
  const s = summary(p);
  const payments = active(p)
    .filter((t) => t.direction === "in")
    .map((t) => ({ day: t.day, amount: t.amount, memo: t.targetId.startsWith("refund:") ? "Reembolso" : "Contrato" }));
  const reimbursementReceived = total(payments.filter((t) => t.memo === "Reembolso").map((t) => t.amount));
  const received = s.received - reimbursementReceived;
  return {
    price: s.price,
    received,
    receivable: s.receivable,
    reimbursementOpen: s.advanced,
    reimbursementReceived,
    advanceCredit: s.clientCredit,
    lines: visibleLines(base?.lines ?? []),
    reimbursables: (base?.lines ?? []).filter((l) => l.mode === "pass").map((l) => l.name),
    proposal: pending
      ? {
          version: pending.version,
          due: pending.due,
          reimbursables: pending.lines.filter((l) => l.mode === "pass").map((l) => l.name),
          terms: pending.terms,
          price: quoteTotals(pending.lines).price,
          lines: visibleLines(pending.lines),
        }
      : null,
    changes: f.changes
      .filter((c) => ["Aguardando", "Aprovada", "Recusada"].includes(c.status))
      .map(({ id, title, price, days, status, version }) => ({
        id,
        title,
        price,
        days,
        status,
        version,
        pending: status === "Aguardando",
      })),
    payments,
  };
}

export function seed(ctx: Context) {
  const p = ctx.project;
  const done = p.status === "Entregue";
  const run = (type: string, data: unknown) => apply(ctx, `finance.${type}`, data);
  run("import", { markup: done ? 31 : 39, source: "Levantamento da equipe · visita técnica" });
  if (!p.finance.lines.length)
    run("line.add", {
      name: "Reforma completa",
      quantity: 1,
      unit: "obra",
      unitCost: 9590000,
      unitPrice: 13200000,
      mode: "fixed",
    });
  run("propose", {
    terms: "Execução conforme o memorial. Materiais reembolsáveis cobrados mediante comprovante.",
    due: p.end,
  });
  run("approve", { version: 1, evidence: "Proposta assinada na visita inicial" });
  const receive = (amount: number, memo: string, targetId = "contract") =>
    run("payment", { amount, party: p.client, direction: "in", day: shift(ctx.today, -15), memo, targetId });
  const price = summary(p).price;
  if (price) receive(done ? price : Math.round(price * 0.4), "Entrada na assinatura");
  if (!done && price >= 100) {
    run("milestone", { name: "Segunda medição", amount: Math.round(price * 0.3), due: shift(ctx.today, 12) });
    run("change.add", {
      title: "Nicho iluminado no banheiro",
      price: 285000,
      cost: 174000,
      days: 3,
      evidence: "Pedido na visita de acompanhamento",
    });
    const last = p.finance.changes.at(-1);
    if (last) run("change.publish", { id: last.id, version: 1 });
  }
  for (const cost of costs(p)) {
    const amount = done
      ? Math.max(cost.committed, cost.actual)
      : cost.kind === "labor"
        ? Math.round(cost.actual * 0.7)
        : cost.actual;
    if (!amount) continue;
    run("payment", {
      amount,
      direction: "out",
      targetId: `cost:${cost.id}`,
      party: cost.party || cost.name,
      day: shift(ctx.today, -2),
      memo: cost.kind === "labor" ? "Acerto semanal" : "Pagamento ao fornecedor",
    });
    if (done && cost.reimbursable) receive(amount, "Reembolso de material", `refund:${cost.id}`);
  }
}
