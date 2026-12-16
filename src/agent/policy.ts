import { createHash } from "node:crypto";
import { instantsOf, jobTimeZone } from "../../vendor/work-ledger/src/core/days.ts";
import { conversationEvidence, deliveryEvidence, progressEvidence } from "../application/evidence.ts";
import { checkLinks, initial } from "../automation/model.ts";
import { shift } from "../domain/common.ts";
import type { Project, Workspace } from "../domain/types.ts";
import { accounts } from "../finance/accounting.ts";
import { normalized } from "../inbox/local.ts";
import type { Candidate } from "../inbox/schema.ts";
import { Refusal } from "../server/storage.ts";
import type { Settings, Task } from "./contracts.ts";

export const policyVersion = "pi-v1";
export const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const thread = (id: string) => createHash("sha256").update(id).digest("hex");

export function sourceScope(p: Project) {
  const rules = p.automation?.rules;
  if (!rules || (!rules.chats.length && !rules.account)) throw new Refusal("Salve as fontes em Automação desta obra.");
  checkLinks(p, rules);
  return digest([policyVersion, p.id, p.connections, rules]);
}

// Automatic dispatch uses the same local classification as the inbox. One task
// per primary source. Additional records require owner selection in ambiguous chats.
export function selections(p: Project, settings: Settings) {
  const result: { task: Task; refs: string[] }[] = [];
  const queue = p.automation?.queue ?? [];
  for (const item of queue) {
    if (item.source?.missing) continue;
    // A supplier can name a delivered quantity without repeating the material
    // name. Let the scoped order lookup resolve it within that supplier's DM.
    const supplier = p.connections?.chats.some(
      (c) => c.kind === "dm" && c.person.startsWith("supplier:") && thread(c.id) === item.source?.thread,
    );
    const text = normalized(item.text);
    const kind =
      item.origin === "WhatsApp" &&
      !item.source?.owner &&
      supplier &&
      settings.tasks.includes("delivery") &&
      /\b(entreguei|entregamos|entregue|entregues)\s+\d/.test(text)
        ? "delivery"
        : item.suggestion.kind;
    if (kind === "delivery" && (!supplier || item.source?.owner)) continue;
    if (kind === "payment" && item.origin === "Saldo" && settings.tasks.includes(kind)) {
      // Only correlate messages when there is a single thread with an explicit payment cue.
      const matching = queue.filter(
        (m) =>
          m.origin === "WhatsApp" &&
          !m.source?.missing &&
          m.day === item.day &&
          /\b(pix|paguei|depositei|transferi|pagamento|recebi o sinal)\b/.test(normalized(m.text)),
      );
      const context =
        matching.length <= 10 && new Set(matching.map((m) => m.source?.thread)).size === 1 ? matching : [];
      result.push({ task: kind, refs: [item.ref, ...context.map((c) => c.ref)] });
    } else if (
      item.origin === "WhatsApp" &&
      (kind === "delivery" || kind === "progress" || kind === "followup") &&
      settings.tasks.includes(kind)
    ) {
      const replies = queue.filter(
        (m) => m.source?.thread === item.source?.thread && m.source?.reply === item.ref && !m.source?.missing,
      );
      if (replies.length <= 9) result.push({ task: kind, refs: [item.ref, ...replies.map((c) => c.ref)] });
    }
  }
  return result;
}

export function snapshot(w: Workspace, p: Project, settings: Settings, task: Task, refs: string[], today: string) {
  const a = p.automation;
  if (!a?.rules || !settings.tasks.includes(task) || !settings.enabled || settings.scope !== sourceScope(p))
    throw new Refusal("Ative a investigação para esta obra e confira as fontes.", 403);
  const chats = new Set(a.rules.chats.map(thread));
  const items: Candidate[] = [];
  let expires = Infinity;
  const invalid = "Confira as fontes, a seleção e a validade dos registros.";
  if (!refs.length || refs.length > (task === "payment" ? 11 : 10) || new Set(refs).size !== refs.length)
    throw new Refusal(invalid);
  for (const [i, ref] of refs.entries()) {
    const item = a.queue?.find((c) => c.ref === ref);
    if (
      !item ||
      item.source?.missing ||
      item.day > today ||
      p.inbox.entries.some((e) => e.ref === ref || e.supporting?.includes(ref)) ||
      p.inbox.messages?.some((m) => m.ref === ref)
    )
      throw new Refusal(invalid, 409);
    if (i === 0 && task === "payment") {
      if (
        !a.rules.account ||
        item.origin !== "Saldo" ||
        item.suggestion.kind !== "payment" ||
        item.suggestion.sourceId !== ref ||
        w.projects.some(
          (q) =>
            q.finance.payments.some((t) => t.sourceId === ref) ||
            q.inbox.entries.some((e) => e.origin === "Saldo" && e.ref === ref && e.status !== "Recusada"),
        )
      )
        throw new Refusal(invalid, 409);
    } else if (
      item.origin !== "WhatsApp" ||
      !item.source?.thread ||
      !chats.has(item.source.thread) ||
      items.some((c) => c.source?.thread && c.source.thread !== item.source?.thread)
    ) {
      throw new Refusal(invalid);
    }
    const end = shift(item.day, (w.defaults ?? initial).retention - 1);
    if (end < today) throw new Refusal(invalid, 409);
    const bounds = instantsOf({ from: item.day, to: end }, jobTimeZone);
    if (!bounds.ok) throw new Refusal(invalid);
    expires = Math.min(expires, Date.parse(bounds.value.to));
    items.push(item);
  }
  // Include decision-relevant data, never sync timestamps or workspace revisions.
  const context =
    task === "payment"
      ? [
          accounts(p).filter((b) => {
            const s = items[0].suggestion;
            return s.kind === "payment" && b.direction === s.direction && b.open >= s.amount;
          }),
          p.finance.payments.filter((t) => {
            const s = items[0].suggestion;
            return s.kind === "payment" && t.amount === s.amount;
          }),
        ]
      : task === "progress"
        ? progressEvidence(p, conversationEvidence(p, items)).listTasks()
        : task === "delivery"
          ? Array.from(deliveryEvidence(p, items[0], conversationEvidence(p, items)).orders.values())
          : undefined;
  // An unselected correction must invalidate an old finding, without sending
  // the reply to the provider. Include replies to replies in the local digest.
  const affected = new Set(refs);
  const replies = [];
  let added = true;
  while (added) {
    added = false;
    for (const c of a.queue ?? []) {
      if (c.source?.reply && affected.has(c.source.reply) && !affected.has(c.ref)) {
        affected.add(c.ref);
        replies.push(c);
        added = true;
      }
    }
  }
  const fingerprint = digest([settings.scope, settings.identity, task, items, replies, context]);
  // Suppress automatic rebilling for unchanged primary evidence even if an
  // unrelated bill, label, policy or selected supporting message later changes.
  const { ref, day, text, author, source, suggestion } = items[0];
  const movement =
    suggestion.kind === "payment"
      ? [suggestion.direction, suggestion.amount, suggestion.party, suggestion.memo]
      : undefined;
  const evidenceKey = "evidence:" + digest([p.id, task, ref, day, text, author, source, movement]);
  return { items, fingerprint, expires, evidenceKey };
}
