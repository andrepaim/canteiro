import { z } from "zod";
import { cents } from "../domain/common.ts";
import type { Context, Project, Suggestion } from "../domain/types.ts";
import * as finance from "../finance/model.ts";
import * as planning from "../planning/model.ts";
import { apply as siteApply } from "../site/model.ts";
import { estimate } from "./local.ts";
import {
  batchSchema,
  briefingSchema,
  type Candidate,
  candidateSchema,
  decisionSchema,
  reviewSchema,
} from "./schema.ts";

export type Entry = Candidate & {
  id: string;
  created: string;
  status: "Pendente" | "Confirmada" | "Recusada";
  decided?: string;
  original: Suggestion;
};
export interface Inbox {
  entries: Entry[];
  briefs: (z.infer<typeof briefingSchema> & { created: string })[];
}
export function empty(): Inbox {
  return { entries: [], briefs: [] };
}
export function pending(p: Project) {
  return p.inbox.entries.filter((x) => x.status === "Pendente").length;
}

export function duplicate(p: Project, item: Candidate) {
  return p.inbox.entries.some((entry) => entry.origin === item.origin && entry.ref === item.ref);
}

function enqueue(ctx: Context, item: Candidate) {
  const s = item.suggestion;
  if (item.day > ctx.today) throw Error("A data da evidência não pode estar no futuro.");
  if (item.fileId && !ctx.project.files.some((file) => file.id === item.fileId))
    throw Error("Arquivo de outra obra ou indisponível.");
  if (s.kind === "payment") {
    if ((item.origin !== "Saldo" && item.origin !== "Exemplo") || s.sourceId !== item.ref || s.day !== item.day)
      throw Error("Confira a origem e a data do lançamento.");
    if (
      ctx.workspace.projects.some((p) =>
        p.inbox.entries.some(
          (e) => e.suggestion.kind === "payment" && e.suggestion.sourceId === s.sourceId && e.status !== "Recusada",
        ),
      )
    )
      return;
  } else if (item.origin === "Saldo") throw Error("O extrato só aceita lançamentos financeiros.");
  if (duplicate(ctx.project, item)) return;
  ctx.project.inbox.entries.unshift({
    ...item,
    id: ctx.id(),
    created: ctx.now,
    status: "Pendente",
    original: structuredClone(s),
  });
}

export function suggestInbox(ctx: Context, s: Suggestion, source: string) {
  if (ctx.actor !== "owner") throw Error("Somente o responsável pode importar.");
  enqueue(
    ctx,
    candidateSchema.parse({
      origin: s.kind === "payment" ? "Saldo" : "Campo",
      ref: s.kind === "payment" ? s.sourceId : ctx.id(),
      day: s.kind === "payment" ? s.day : ctx.today,
      author: "Registro manual",
      text: source,
      suggestion: s,
    }),
  );
}
function current(ctx: Context, id: string) {
  const entry = ctx.project.inbox.entries.find((e) => e.id === id);
  if (entry?.status !== "Pendente") throw Error("Esta sugestão já foi revisada ou não existe.");
  return entry;
}

function accept(ctx: Context, s: Suggestion, entry: Entry) {
  switch (s.kind) {
    case "payment":
      finance.suggest(ctx, s);
      break;
    case "change":
      finance.apply(ctx, "finance.change.add", {
        ...s,
        fileId: entry.fileId,
        evidence: `${entry.origin} · ${entry.ref} · ${entry.text}`.slice(0, 2000),
      });
      break;
    case "issue":
      siteApply(ctx, "site.issue", { title: s.title, detail: s.detail, files: entry.fileId ? [entry.fileId] : [] });
      break;
    default:
      planning.suggest(ctx, s);
  }
}

function applyCommand(ctx: Context, type: string, data: unknown) {
  switch (type) {
    case "ai.import": {
      for (const item of batchSchema.parse(data).items) enqueue(ctx, item);
      break;
    }
    case "ai.reject": {
      const entry = current(ctx, decisionSchema.parse(data).id);
      entry.status = "Recusada";
      entry.decided = ctx.now;
      break;
    }
    case "ai.confirm": {
      const { id, suggestion: s } = reviewSchema.parse(data);
      const entry = current(ctx, id);
      const original = entry.original;
      if (s.kind !== original.kind) throw Error("A natureza da sugestão mudou. Recuse e importe novamente.");
      if (
        s.kind === "payment" &&
        original.kind === "payment" &&
        (s.day !== original.day ||
          s.amount !== original.amount ||
          s.direction !== original.direction ||
          s.sourceId !== original.sourceId)
      )
        throw Error("Valor, data, sentido e identificação devem coincidir com o extrato.");
      accept(ctx, s, entry);
      entry.status = "Confirmada";
      entry.suggestion = s;
      entry.decided = ctx.now;
      break;
    }
    case "ai.plan": {
      const brief = briefingSchema.parse(data);
      if (brief.plan.phases.reduce((sum, phase) => sum + phase.days, 0) > 3650)
        throw Error("O plano excede 3.650 dias.");
      const total = estimate(brief.plan);
      cents.parse(total);
      cents.parse(estimate(brief.plan, brief.markup));
      const before = new Set(planning.costs(ctx.project).map((c) => c.id));
      planning.applyPlan(ctx, brief.plan);
      if (ctx.project.finance.proposals.some((q) => q.status === "Aprovada")) {
        finance.apply(ctx, "finance.change.add", {
          title: brief.description.slice(0, 160),
          price: estimate(brief.plan, brief.markup),
          cost: total,
          days: brief.plan.phases.reduce((sum, q) => sum + q.days, 0),
          evidence: `Plano revisado • ${brief.method}`,
        });
      } else {
        const only = planning
          .costs(ctx.project)
          .filter((c) => !before.has(c.id))
          .map((c) => c.id);
        finance.apply(ctx, "finance.import", {
          only,
          markup: brief.markup,
          source: `Plano revisado • ${brief.method}`,
        });
      }
      ctx.project.inbox.briefs.unshift({ ...brief, created: ctx.now });
      break;
    }
    default:
      throw Error("Ação desconhecida na caixa de entrada.");
  }
}

export function apply(ctx: Context, type: string, data: unknown) {
  if (ctx.actor !== "owner") throw Error("Somente o responsável pode revisar sugestões.");
  try {
    applyCommand(ctx, type, data);
  } catch (error) {
    if (error instanceof z.ZodError)
      throw Error("Confira os campos, datas, quantidades, limites e a validação da proposta.");
    throw error;
  }
}
export function seed(ctx: Context) {
  const task = planning.tasks(ctx.project).find((x) => x.name === "Instalar pontos de luz");
  if (task)
    enqueue(ctx, {
      origin: "Exemplo",
      ref: "pontos",
      day: ctx.today,
      author: "Rafael • WhatsApp",
      text: "Já instalamos 80% dos pontos de luz. Amanhã termino.",
      suggestion: { kind: "progress", taskId: task.id, progress: 80 },
    });
  enqueue(ctx, {
    origin: "Exemplo",
    ref: "bancada",
    day: ctx.today,
    author: "Helena • WhatsApp",
    text: "Quero incluir uma prateleira acima da bancada. Pode preparar o adicional?",
    suggestion: { kind: "change", title: "Prateleira sobre a bancada", cost: 0, price: 0, days: 0 },
  });
}
