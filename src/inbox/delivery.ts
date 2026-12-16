import type { Project } from "../domain/types.ts";
import { materials } from "../planning/model.ts";
import { inventory } from "../planning/resources.ts";
import type { Candidate } from "./schema.ts";

// The contractor can request a separate, editable reminder on the same import.
// No date or received quantity is ever inferred from a delivery promise.
export function pendingRemainder(p: Project, candidate: Candidate) {
  const s = candidate.suggestion;
  if (s.kind !== "delivery" || !s.quantity || !/\b(restante|resto|faltam?|saldo)\b/i.test(candidate.text)) return;
  const material = materials(p).find((m) => m.id === s.materialId);
  if (!material?.order || inventory(material).remaining <= s.quantity) return;
  return ("Conferir entrega restante de " + material.name).slice(0, 150);
}

// Corrections can arrive after a human has confirmed a delivery. Keep the old
// decision immutable and show the source of the new discrepancy separately.
export function deliveryReplies(p: Project) {
  const deliveries = new Map(
    p.inbox.entries
      .filter((e) => e.origin === "WhatsApp" && e.suggestion.kind === "delivery" && e.status !== "Recusada")
      .map((e) => [e.ref, e]),
  );
  return (p.automation?.queue ?? []).flatMap((item) => {
    const reply = item.source?.reply;
    const entry = reply && deliveries.get(reply);
    if (!entry || item.origin !== "WhatsApp" || entry.source?.thread !== item.source?.thread) return [];
    return [{ entry, item }];
  });
}
