import { z } from "zod";
import { distance, label, money } from "../domain/common.ts";
import type { Context, Project, Suggestion, Workspace } from "../domain/types.ts";
import type { Entry } from "../intelligence/model.ts";
import { accounts, active, manualMatches, partyKey, post, reverse, targets } from "./accounting.ts";
import { checkFile, parse, positive, total } from "./contracts.ts";

type Bank = Extract<Suggestion, { kind: "payment" }>;
type Pending = Entry & { original: Bank };
export function pendingBank(p: Project) {
  return p.inbox.entries.filter(
    (entry): entry is Pending =>
      entry.status === "Pendente" && entry.origin === "Saldo" && entry.original.kind === "payment",
  );
}

function pending(ctx: Context, id: string) {
  const entry = pendingBank(ctx.project).find((e) => e.id === id);
  if (
    ctx.actor !== "owner" ||
    !entry ||
    entry.original.sourceId !== entry.ref ||
    entry.original.day !== entry.day ||
    entry.day > ctx.today
  )
    throw Error("Movimento indisponível ou já revisado.");
  if (ctx.workspace.projects.some((p) => p.finance.payments.some((t) => t.sourceId === entry.ref)))
    throw Error("Movimento já conferido nesta empresa.");
  return entry;
}
const ids = z
  .array(label)
  .max(20)
  .refine((a) => new Set(a).size === a.length)
  .default([]);
const request = z.strictObject({
  id: label,
  parts: z
    .array(z.strictObject({ targetId: z.string().trim().max(180), amount: positive }))
    .min(1)
    .max(20),
  fileIds: ids,
  messageRefs: ids,
});

export function reconcile(ctx: Context, input: unknown) {
  const { id, parts, fileIds, messageRefs } = parse(request, input);
  const entry = pending(ctx, id),
    bank = entry.original,
    p = ctx.project;
  if (total(parts.map((m) => m.amount)) !== bank.amount || new Set(parts.map((m) => m.targetId)).size !== parts.length)
    throw Error("Escolha contas diferentes e distribua o valor exato do extrato.");
  if (parts.length > 1 && parts.some((m) => !m.targetId)) throw Error("Escolha cada conta da divisão.");
  if (parts.length > 1 && manualMatches(p, bank).length)
    throw Error("Confira a baixa manual do valor integral antes de dividir.");
  for (const fileId of fileIds) checkFile(p, fileId);
  if (messageRefs.some((ref) => !p.inbox.messages?.some((m) => m.ref === ref && !m.source?.missing)))
    throw Error("Mensagem indisponível nesta obra.");

  // Validate the whole movement on a copy. post checks source uniqueness against
  // the unmodified workspace and each obligation against the staged balances.
  const staged = { ...p, finance: structuredClone(p.finance) };
  const ordered = parts
    .slice()
    .sort(
      (a, b) =>
        manualMatches(p, { ...bank, amount: b.amount }, b.targetId).length -
        manualMatches(p, { ...bank, amount: a.amount }, a.targetId).length,
    );
  for (const part of ordered) {
    post({ ...ctx, project: staged }, { ...bank, ...part }, bank.sourceId);
  }
  const payments = staged.finance.payments.filter((t) => t.sourceId === bank.sourceId);
  if (payments.length !== parts.length || total(payments.map((t) => t.amount)) !== bank.amount)
    throw Error("Confira a divisão do lançamento.");
  const finance = staged.finance;
  finance.reviews ??= [];
  finance.reviews.push({
    sourceId: entry.ref,
    entryId: id,
    when: ctx.now,
    fileIds,
    messages: (p.inbox.messages ?? [])
      .filter((m) => messageRefs.includes(m.ref))
      .map(({ day, author, text, ref }) => ({ day, author, text, ref })),
    paymentIds: payments.map((t) => t.id),
  });
  p.finance = finance;
  entry.suggestion = { ...bank, targetId: payments.length === 1 ? payments[0].targetId : undefined };
  entry.status = "Confirmada";
  entry.decided = ctx.now;
}

// A single bank event cannot be partially reversed. If a linked reimbursement
// prevents one withdrawal, preserve every allocation and its original evidence.
export function reverseMovement(ctx: Context, input: unknown) {
  const { id, reason } = parse(z.object({ id: label, reason: label }), input);
  const review = ctx.project.finance.reviews?.find((r) => r.paymentIds.includes(id));
  if (!review || review.paymentIds.length === 1) return reverse(ctx, input);
  const project = { ...ctx.project, finance: structuredClone(ctx.project.finance) };
  for (const payment of review.paymentIds) reverse({ ...ctx, project }, { id: payment, reason });
  ctx.project.finance = project.finance;
}

export function transferMovement(ctx: Context, input: unknown) {
  const { id, to } = parse(z.strictObject({ id: label, to: label }), input);
  const entry = pending(ctx, id),
    p = ctx.project;
  const destination = ctx.workspace.projects.find((job) => job.id === to && job.id !== p.id);
  if (!destination || destination.inbox.entries.some((e) => e.ref === entry.ref || e.id === id))
    throw Error("Confira a obra de destino e o histórico de importações.");
  const bank = entry.original;
  const possible = targets(destination, bank);
  const suggestion = { ...bank, targetId: possible.length === 1 ? possible[0].id : undefined };
  // Carry only bank facts. Chat text, file IDs and previous project matches stay private.
  destination.inbox.entries.unshift({
    id,
    ref: bank.sourceId,
    created: entry.created,
    day: bank.day,
    status: "Pendente",
    origin: "Saldo",
    author: bank.party,
    text: bank.memo,
    suggestion,
    original: structuredClone(suggestion),
  });
  p.inbox.entries = p.inbox.entries.filter((e) => e.id !== id);
  p.finance.transfers ??= [];
  p.finance.transfers.push({ entryId: id, sourceId: bank.sourceId, to, when: ctx.now });
}

export type Part = { targetId: string; amount: number };
export function compareAccounts(p: Project, bank: Bank) {
  const manual = manualMatches(p, bank);
  const party = partyKey(bank.party);
  const partialManual =
    party && !manual.length
      ? active(p).filter(
          (t) =>
            !t.sourceId &&
            t.amount < bank.amount &&
            t.day === bank.day &&
            t.direction === bank.direction &&
            partyKey(t.party) === party,
        )
      : [];
  const eligible = accounts(p).filter(
    (a) => a.direction === bank.direction && (a.open || [...manual, ...partialManual].some((t) => t.targetId === a.id)),
  );
  const same = eligible.filter((a) => party && party === partyKey(a.party) && a.open);
  const exact = same.filter((a) => a.open === bank.amount);
  const parts: Part[] = [];
  let reason = "Sem correspondência segura";
  const select = (targetId: string) => parts.push({ targetId, amount: bank.amount });
  if (manual.length) {
    reason = manual.length === 1 ? "Baixa manual já registrada" : "Várias baixas manuais";
    if (manual.length === 1) select(manual[0].targetId);
  } else if (partialManual.length) {
    const combined = [
      ...partialManual.map((t) => ({ targetId: t.targetId, amount: t.amount })),
      ...same.map((a) => ({ targetId: a.id, amount: a.open })),
    ];
    if (
      combined.length <= 20 &&
      new Set(combined.map((t) => t.targetId)).size === combined.length &&
      total(combined.map((t) => t.amount)) === bank.amount
    ) {
      parts.push(...combined);
      reason = "Divisão com baixa manual compatível";
    } else reason = "Confira valores já registrados";
  } else if (exact.length === 1) {
    select(exact[0].id);
    reason = "Valor e contraparte coincidem";
  } else if (same.length === 1 && same[0].open > bank.amount) {
    select(same[0].id);
    reason = "Pagamento parcial possível";
  } else if (same.length > 1 && same.length <= 20 && total(same.map((a) => a.open)) === bank.amount) {
    parts.push(...same.map((a) => ({ targetId: a.id, amount: a.open })));
    reason = "Soma de contas da mesma contraparte";
  } else if (same.length > 1) reason = "Várias contas possíveis";
  return { parts, reason, eligible, manual, partialManual };
}

export function otherProjects(workspace: Workspace, p: Project, bank: Bank) {
  const party = partyKey(bank.party);
  if (!party) return [];
  return workspace.projects.filter(
    (other) =>
      other.id !== p.id &&
      (manualMatches(other, bank).length ||
        accounts(other).some((a) => a.direction === bank.direction && a.open && partyKey(a.party) === party)),
  );
}

function containsAmount(text: string, amount: number) {
  for (const match of text.matchAll(/R\$\s*([\d.]+(?:,\d{1,2})?)/gi)) {
    try {
      if (money(match[1].replace(/\.$/, "")) === amount) return true;
    } catch {
      /* Read the next explicit currency amount. */
    }
  }
  return false;
}

export function pendingInvoices(p: Project) {
  const used = new Set([
    ...p.finance.bills.filter((b) => !b.cancelled).map((b) => b.fileId),
    ...active(p).map((t) => t.fileId),
    ...(p.finance.reviews ?? []).flatMap((r) => r.fileIds),
  ]);
  return p.files.filter((file) => file.intake?.category === "Nota fiscal" && !file.intake.linked && !used.has(file.id));
}

export function invoiceMatches(p: Project, fileId: string) {
  const meta = p.files.find((f) => f.id === fileId)?.intake;
  if (!meta || !partyKey(meta.party)) return [];
  const key = partyKey(meta.party);
  return accounts(p).filter(
    (a) => a.direction === "out" && partyKey(a.party) === key && (a.amount === meta.amount || a.open === meta.amount),
  );
}

export function matchEvidence(p: Project, bank: Bank) {
  const party = partyKey(bank.party);
  const files = p.files
    .flatMap((file) => {
      const meta = file.intake;
      if (!meta) return [];
      const sameParty = !!party && partyKey(meta.party) === party;
      const sameAmount = meta.amount === bank.amount;
      const linked =
        !!bank.targetId &&
        ((!!meta.linked && (meta.linked === bank.targetId || `cost:${meta.linked}` === bank.targetId)) ||
          p.finance.bills.some((b) => b.fileId === file.id && `cost:${b.id}` === bank.targetId));
      const days = Math.abs(distance(file.day, bank.day));
      if (!linked && !sameParty && !(sameAmount && days <= 31)) return [];
      const conflict = (!!party && !!meta.party && !sameParty) || (meta.amount !== null && !sameAmount);
      const score = (linked ? 4 : 0) + (sameParty ? 2 : 0) + (sameAmount ? 2 : 0) + (days <= 7 ? 1 : 0);
      const reasons = [
        linked && "vínculo da conta",
        sameParty && "contraparte",
        sameAmount && "valor",
        conflict && "dados divergentes",
      ].filter(Boolean);
      return [{ file, score, conflict, reason: reasons.join(" · ") }];
    })
    .sort((a, b) => b.score - a.score || b.file.day.localeCompare(a.file.day));
  const refs = new Set(files.flatMap((f) => f.file.intake?.refs ?? []));
  const messages = (p.inbox.messages ?? [])
    .flatMap((message) => {
      if (message.source?.missing) return [];
      const days = Math.abs(distance(message.day, bank.day));
      if (refs.has(message.ref)) return [{ message, days, reason: "Origem do arquivo" }];
      if (days > 7) return [];
      if (containsAmount(message.text, bank.amount)) return [{ message, days, reason: "Valor citado" }];
      if (
        party &&
        partyKey(message.author) === party &&
        /\b(pix|pagamento|paguei|recebi|comprovante|transferi)\b/i.test(message.text)
      )
        return [{ message, days, reason: "Mensagem da contraparte" }];
      return [];
    })
    .sort((a, b) => a.days - b.days);
  return { files, messages };
}
