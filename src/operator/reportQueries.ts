import { z } from "zod";
import { distance, shift } from "../domain/common.ts";
import { portal } from "../domain/portal.ts";
import { expenses } from "../finance/accounting.ts";
import { quoteTotals, total } from "../finance/contracts.ts";
import { phases } from "../planning/calendar.ts";
import type { OperatorScope } from "./lookups.ts";

type Label = (text: string) => string;
type Enabled = (key: string) => boolean;
type Handle = (kind: string, id: string) => string;

const event = z.object({
  rev: z.int(),
  actor: z.enum(["owner", "agent", "client", "system"]),
  project: z.string(),
  kind: z.string().regex(/^[a-zA-Z.]+$/),
  created: z.iso.datetime(),
});

// Only emit decision metadata. Prior prompts, model responses, transaction
// references and evidence are outside a new run's source selection.
export function history({ p, events = [], runs = [] }: OperatorScope, enabled: Enabled) {
  const entries: (Record<string, unknown> & { at: string })[] = [];
  for (const value of events) {
    const checked = event.safeParse(value);
    if (!checked.success || checked.data.project !== p.id) continue;
    const { created, actor, rev, kind } = checked.data;
    entries.push({ at: created, actor, revision: rev, action: kind });
  }
  for (const run of runs) {
    if (run.projectId !== p.id || run.status === "running") continue;
    entries.push({
      at: run.updated,
      kind: "operator",
      status: run.status,
      scheduled: run.scheduled,
      automatic: run.automatic,
      policyVersion: run.version,
      operations: run.operations.slice(0, 10).map((o) => o.key),
      decisions: run.decisions.slice(0, 10).map((d) => d.decision),
    });
  }
  if (enabled("inbox.read"))
    for (const item of p.inbox.entries) {
      if (item.decided)
        entries.push({
          at: item.decided,
          kind: "inbox",
          origin: item.origin,
          proposal: item.suggestion.kind,
          status: item.status,
        });
    }
  for (const [key, rows] of [
    ["budget.read", p.finance.proposals],
    ["changes.read", p.finance.changes],
  ] as const) {
    if (!enabled(key)) continue;
    for (const row of rows)
      if (row.decision)
        entries.push({
          at: row.decision.when,
          actor: row.decision.who,
          kind: key === "budget.read" ? "proposal" : "amendment",
          status: row.status,
          version: row.version,
        });
  }
  return entries.sort((a, b) => b.at.localeCompare(a.at));
}

// A weekly update may quote published notes only. Filtering the owner diary by
// date alone would leak private text or evidence from the same week.
export function clientReport({ p, w, today }: OperatorScope, label: Label, enabled: Enabled) {
  const view = portal(p, w.business);
  const from = shift(today, -6);
  const through = shift(today, 7);
  const { price, received, receivable, proposal, changes } = view.finance;
  return [
    {
      status: view.status,
      start: view.start,
      end: view.end,
      progress: view.progress,
      handover: view.handover,
      from,
      today,
      through,
      publishedNotes: view.notes.length,
      publishedWarranties: view.warranties.length,
      sharedFiles: view.files.length,
      pendingProposal: proposal?.version,
      pendingChanges: changes.filter((t) => t.pending).length,
      ...(enabled("finance.read") ? { price, received, receivable } : {}),
    },
    ...view.notes
      .filter((t) => t.day >= from && t.day <= today)
      .map((t) => ({
        kind: "publishedThisWeek",
        day: t.day,
        text: label(t.text),
        next: label(t.next),
        attachments: t.files.length,
      })),
    ...view.phases
      .filter((t) => t.progress < 100 && t.start <= through && t.end >= today)
      .map((t) => ({ kind: "nextWeek", name: label(t.name), start: t.start, end: t.end, progress: t.progress })),
    ...changes
      .filter((t) => t.pending)
      .map((t) => ({ kind: "clientDecision", title: label(t.title), version: t.version, days: t.days })),
    ...view.warranties.map((t) => ({
      kind: "publishedWarranty",
      title: label(t.title),
      until: t.until,
      reminder: t.reminder,
    })),
    ...view.phases.map((t) => ({
      kind: "publishedPhase",
      name: label(t.name),
      start: t.start,
      end: t.end,
      progress: t.progress,
    })),
    ...view.notes
      .filter((t) => t.day < from)
      .map((t) => ({ kind: "olderNote", day: t.day, text: label(t.text), next: label(t.next) })),
  ];
}

// Compare only reviewed rows of an applied import. Imported dates remain
// distinct from live dates, and signed prices from recorded internal costs.
export function contractRows({ p, contracts = [], refs }: OperatorScope, label: Label, enabled: Enabled, h: Handle) {
  if (!enabled("documents.read")) return [];
  const selected = (id: string, digest: string) =>
    refs.includes(id) && p.files.some((f) => f.id === id && (!f.hash || f.hash === digest));
  const calendar = enabled("phases.read") ? phases(p) : [];
  const prices = enabled("budget.read");
  const financial = enabled("finance.read");
  const costs = financial ? expenses(p).filter((c) => !c.reimbursable) : [];
  const rows: object[] = [];
  for (const draft of contracts) {
    const r = draft.receipt;
    if (
      !r ||
      draft.projectId !== p.id ||
      r.projectId !== p.id ||
      draft.fileId !== r.fileId ||
      !selected(r.fileId, draft.hash)
    )
      continue;
    const ref = h("source", r.fileId);
    if (draft.annexes?.some((a) => !selected(a.fileId, a.hash))) {
      rows.push({ ref, missingAnnexConsent: true });
      continue;
    }
    rows.push({
      kind: "import",
      ref,
      revision: r.revision,
      applied: r.now,
      signed: r.accepted?.signed,
      acceptedVersion: r.accepted?.version,
      amendment: !!r.changeId,
      ...(prices ? { documentPrice: draft.data.total, budgetImported: r.lineIds.length > 0 } : {}),
      ...(enabled("schedule.read")
        ? {
            importStart: draft.data.project.start,
            importEnd: draft.data.project.end,
            currentStart: p.start,
            currentEnd: p.end,
          }
        : {}),
    });
    if (r.changeId || !enabled("phases.read")) continue;
    let i = 0;
    for (const row of draft.data.phases) {
      if (row.skip) continue;
      const phaseId = r.phaseIds[i++];
      const current = calendar.find((t) => t.id === phaseId);
      const lines = p.finance.lines.filter((line) => line.phaseId === phaseId);
      const amounts = costs.filter((c) => c.phaseId === phaseId);
      const match = draft.original.phases.find(
        (t) => t.name === row.name && t.start === row.start && t.end === row.end,
      );
      rows.push({
        kind: "importedPhase",
        ref,
        name: label(row.name),
        page: match?.page,
        importStart: row.start,
        importEnd: row.end,
        ...(current
          ? {
              currentStart: current.start,
              currentEnd: current.end,
              progress: current.progress,
              finishShiftDays: distance(row.end, current.end),
            }
          : { unlinked: true }),
        ...(prices
          ? {
              documentPrice: row.price,
              currentPrice: lines.length ? quoteTotals(lines).price : null,
              importCost: row.cost,
            }
          : {}),
        ...(financial
          ? { actualCost: total(amounts.map((c) => c.actual)), committedCost: total(amounts.map((c) => c.committed)) }
          : {}),
      });
    }
  }
  return rows;
}
