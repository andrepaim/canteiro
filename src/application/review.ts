import type { Context, Workspace } from "../domain/types.ts";
import { applyOwner, getProject } from "../domain/workspace.ts";
import { accounts, manualMatches } from "../finance/accounting.ts";
import { pendingRemainder } from "../inbox/delivery.ts";
import { overlaps, sameMovement } from "../inbox/model.ts";
import { type Candidate, candidateSchema, evidence } from "../inbox/schema.ts";
import { materials, tasks } from "../planning/model.ts";
import { inventory } from "../planning/resources.ts";

const stale = "Os dados da investigação mudaram. Atualize a fila e confira as evidências.";

// The authenticated owner invokes this inside the workspace transaction.
// Keep the original source fields in the queue authoritative. A finding can
// select a target or describe work, but cannot create or edit a bank movement.
export function importFinding(
  w: Workspace,
  id: string,
  candidate: Candidate,
  clock: Pick<Context, "id" | "today" | "now">,
  options: { followup?: boolean; evidence?: string[] } = {},
): string {
  const p = getProject(w, id);
  const queue = p.automation?.queue ?? [];
  const selected = candidateSchema.parse(candidate);
  const s = selected.suggestion;
  const source = queue.find((c) => c.ref === selected.ref && c.origin === selected.origin);
  if (
    !source ||
    source.source?.missing ||
    selected.fileId ||
    source.text !== selected.text ||
    source.author !== selected.author ||
    source.day !== selected.day ||
    JSON.stringify(candidateSchema.parse(source).source) !== JSON.stringify(selected.source) ||
    overlaps(selected, p.inbox.entries)
  )
    throw Error(stale);
  if (source.origin === "Saldo") {
    const bank = source.suggestion;
    if (
      bank.kind !== "payment" ||
      s.kind !== "payment" ||
      !sameMovement(bank, s, true) ||
      selected.supporting?.length ||
      !s.targetId ||
      !accounts(p).some((a) => a.id === s.targetId && a.direction === bank.direction && a.open >= bank.amount) ||
      manualMatches(p, bank).length ||
      w.projects.some(
        (q) =>
          q.finance.payments.some((t) => t.sourceId === source.ref) ||
          q.inbox.entries.some(
            (entry) => entry.origin === "Saldo" && entry.ref === source.ref && entry.status !== "Recusada",
          ),
      )
    )
      throw Error(stale);
    const item = { ...source, suggestion: { ...bank, targetId: s.targetId } };
    applyOwner(w, id, "ai.import", { items: [item] }, clock);
  } else {
    if (source.origin !== "WhatsApp") throw Error(stale);
    if (s.kind === "delivery") {
      const material = materials(p).find((m) => m.id === s.materialId);
      if (
        !material?.order ||
        s.day !== source.day ||
        material.order.day > s.day ||
        !s.quantity ||
        s.quantity > inventory(material).remaining
      )
        throw Error(stale);
    } else if (s.kind === "progress") {
      if (!tasks(p).some((t) => t.id === s.taskId && t.progress < s.progress)) throw Error(stale);
    } else if (s.kind !== "followup") throw Error(stale);
    const messages = [source.ref, ...(selected.supporting ?? [])].map((ref) => {
      const message = queue.find((c) => c.origin === "WhatsApp" && c.ref === ref);
      if (!message) throw Error(stale);
      return evidence(message);
    });
    const item = { ...source, suggestion: s, supporting: selected.supporting };
    applyOwner(w, id, "ai.triage", { messages, items: [item], replace: [] }, clock);
  }
  const entry = p.inbox.entries.find((e) => e.origin === source.origin && e.ref === source.ref);
  if (entry?.status !== "Pendente") throw Error(stale);
  entry.preparedBy = "agent";
  if (s.kind === "payment") {
    // Keep references, not a second permanent copy of conversation text.
    entry.relatedMessages = queue
      .filter((m) => m.origin === "WhatsApp" && options.evidence?.includes(m.ref))
      .map((m) => m.ref);
  }
  if (options.followup) {
    const title = pendingRemainder(p, { ...source, suggestion: s });
    if (!title) throw Error(stale);
    const ref = "restante:" + entry.id;
    const reminder: Candidate = {
      ref,
      origin: "Campo",
      author: source.author,
      text: source.text,
      day: source.day,
      context: "Acompanhamento da entrega parcial",
      suggestion: {
        kind: "followup",
        category: "Providência",
        title,
        detail: source.text.slice(0, 1000),
        owner: "",
        due: "",
      },
    };
    applyOwner(w, id, "ai.import", { items: [reminder] }, clock);
    const draft = p.inbox.entries.find((e) => e.origin === "Campo" && e.ref === ref);
    if (!draft) throw Error(stale);
    draft.relatedMessages = [entry.ref];
    draft.preparedBy = "agent";
  }
  if (selected.context && selected.context !== source.context) {
    entry.context = [`Agente • ${selected.context}`, source.context].filter(Boolean).join("\n").slice(0, 2000);
  }
  return entry.id;
}
