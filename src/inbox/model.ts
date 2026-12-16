import { z } from "zod";
import { cents, label } from "../domain/common.ts";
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
  followupSchema,
  type MessageEvidence,
  reviewSchema,
  triageImport,
} from "./schema.ts";

export type Entry = Candidate & {
  id: string;
  created: string;
  status: "Pendente" | "Confirmada" | "Recusada";
  decided?: string;
  original: Suggestion;
  preparedBy?: "agent";
  relatedMessages?: string[];
  linkedFiles?: string[];
};
type Followup = z.infer<typeof followupSchema> & {
  id: string;
  created: string;
  done?: string;
  entryId?: string;
  issueId?: string;
  files: string[];
};
export function openFollowups(p: Project) {
  return (p.inbox.followups ?? []).filter((f) => !f.done);
}
export interface Inbox {
  followups?: Followup[];
  entries: Entry[];
  messages?: MessageEvidence[];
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

export function replaceable(p: Project, messages: MessageEvidence[]) {
  const available = new Set(messages.filter((m) => !m.source?.missing).map((m) => m.ref));
  return p.inbox.entries.filter(
    (e) =>
      e.origin === "WhatsApp" &&
      e.status === "Pendente" &&
      [e.ref, ...(e.supporting ?? [])].every((ref) => available.has(ref)),
  );
}

export function overlaps(entry: Candidate, others: Entry[]) {
  const ids = new Set([entry.ref, ...(entry.supporting ?? [])]);
  return others.some(
    (other) => other.origin === entry.origin && [other.ref, ...(other.supporting ?? [])].some((ref) => ids.has(ref)),
  );
}

function importReview(ctx: Context, data: unknown) {
  const { messages, items, replace } = triageImport.parse(data);
  const inbox = ctx.project.inbox;
  const allowed = replaceable(ctx.project, messages);
  const input = new Map(messages.map((m) => [m.ref, m]));
  if (
    input.size !== messages.length ||
    messages.some((m) => m.day > ctx.today) ||
    replace.some((id) => !allowed.some((e) => e.id === id))
  )
    throw Error("Confira as mensagens e as sugestões pendentes que deseja substituir.");
  const kept = inbox.entries.filter((e) => !replace.includes(e.id));
  const used = new Set<string>();
  for (const item of items) {
    if (item.origin === "Saldo") continue;
    const m = input.get(item.ref);
    if (
      item.origin !== "WhatsApp" ||
      !m ||
      item.fileId ||
      m.source?.missing ||
      m.text !== item.text ||
      m.day !== item.day ||
      m.author !== item.author ||
      JSON.stringify(m.source) !== JSON.stringify(item.source) ||
      used.has(item.ref) ||
      overlaps(item, kept) ||
      item.supporting?.some((ref) => {
        const other = input.get(ref);
        return !other || other === m || other.source?.missing || other.source?.thread !== m.source?.thread;
      })
    )
      throw Error("Confira a evidência da sugestão ou a decisão anterior.");
    used.add(item.ref);
  }
  const saved = new Map(inbox.messages?.map((m) => [m.ref, m]));
  // Re-reading an edited message must not rewrite the evidence of an existing decision.
  const retained = new Set(
    kept.filter((e) => e.origin === "WhatsApp").flatMap((e) => [e.ref, ...(e.supporting ?? [])]),
  );
  for (const m of messages) if (!saved.has(m.ref) || (!m.source?.missing && !retained.has(m.ref))) saved.set(m.ref, m);
  inbox.messages = [...saved.values()].sort((a, b) => (a.source?.at ?? a.day).localeCompare(b.source?.at ?? b.day));
  inbox.entries = kept;
  for (const item of items) enqueue(ctx, item);
}

type Payment = Extract<Suggestion, { kind: "payment" }>;
export function sameMovement(a: Payment, b: Payment, fromStatement: boolean) {
  return (
    a.sourceId === b.sourceId &&
    a.day === b.day &&
    a.amount === b.amount &&
    a.direction === b.direction &&
    (!fromStatement || (a.memo === b.memo && a.party === b.party))
  );
}

function enqueue(ctx: Context, item: Candidate) {
  const s = item.suggestion;
  if (item.source?.missing) throw Error("Anexo sem conteúdo para revisão.");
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

export function relatedFiles(p: Project, e: Entry) {
  const refs = new Set([e.ref, ...(e.supporting ?? [])]);
  return p.files.filter(
    (f) => f.id === e.fileId || (e.origin === "WhatsApp" && f.intake?.refs.some((ref) => refs.has(ref))),
  );
}
function accept(ctx: Context, s: Suggestion, entry: Entry, linkedFiles?: string[]) {
  const files = linkedFiles ?? (entry.fileId ? [entry.fileId] : []);
  if (linkedFiles) {
    const allowed = relatedFiles(ctx.project, entry);
    if (
      !["issue", "diary", "warranty", "followup"].includes(s.kind) ||
      files.some((id) => !allowed.some((f) => f.id === id)) ||
      new Set(files).size !== files.length
    )
      throw Error("Confira os anexos selecionados nesta obra.");
  }
  switch (s.kind) {
    case "followup":
      ctx.project.inbox.followups ??= [];
      ctx.project.inbox.followups.push({ ...s, files, id: ctx.id(), created: ctx.now, entryId: entry.id });
      break;
    case "diary":
      siteApply(ctx, "site.note", { day: s.day, text: s.text, next: s.next, files, published: false });
      break;
    case "warranty":
      siteApply(ctx, "site.warranty", { ...s, files, published: false });
      break;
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
      siteApply(ctx, "site.issue", { title: s.title, detail: s.detail, files });
      break;
    default:
      planning.suggest(ctx, s);
  }
}

function applyCommand(ctx: Context, type: string, data: unknown) {
  switch (type) {
    case "ai.reclassify": {
      const { id, suggestion } = z.strictObject({ id: label, suggestion: followupSchema }).parse(data);
      const issue = ctx.project.site.issues.find((i) => i.id === id && !i.resolved);
      if (!issue) throw Error("Pendência indisponível ou já resolvida.");
      siteApply(ctx, "site.resolve", { id, resolution: "Reclassificada para acompanhamento • " + suggestion.title });
      ctx.project.inbox.followups ??= [];
      ctx.project.inbox.followups.push({
        ...suggestion,
        issueId: id,
        id: ctx.id(),
        created: ctx.now,
        files: [...issue.files],
      });
      break;
    }
    case "ai.finish": {
      const { id } = decisionSchema.parse(data);
      const row = openFollowups(ctx.project).find((f) => f.id === id);
      if (!row) throw Error("Acompanhamento indisponível ou já encerrado.");
      row.done = ctx.now;
      break;
    }
    case "ai.triage":
      importReview(ctx, data);
      break;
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
      const { id, suggestion: s, linkedFiles } = reviewSchema.parse(data);
      const entry = current(ctx, id);
      const original = entry.original;
      const reclassifying =
        (original.kind === "issue" && s.kind === "followup") || (s.kind === "issue" && original.kind === "followup");
      if (!reclassifying && s.kind !== original.kind)
        throw Error("A natureza da sugestão mudou. Recuse e importe novamente.");
      if (s.kind === "payment" && original.kind === "payment" && !sameMovement(original, s, entry.origin === "Saldo"))
        throw Error("Os dados do movimento devem coincidir com o extrato.");
      if (entry.preparedBy === "agent" && s.kind === "payment" && !s.targetId)
        throw Error("Escolha a conta para confirmar a conciliação sugerida.");
      accept(ctx, s, entry, linkedFiles);
      if (linkedFiles) entry.linkedFiles = linkedFiles;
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
