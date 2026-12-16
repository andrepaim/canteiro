import { randomUUID } from "node:crypto";
import { z } from "zod";
import { runner } from "../../vendor/work-ledger/src/connectors/run.ts";
import type { Dependencies } from "../agent/harness.ts";
import { digest } from "../agent/policy.ts";
import { executeOwner } from "../application/execute.ts";
import { download, duplicateFile, fileAttachment, type Preview } from "../automation/attachments.ts";
import { pendingFiles } from "../automation/model.ts";
import { label } from "../domain/common.ts";
import { portal } from "../domain/portal.ts";
import type { Workspace } from "../domain/types.ts";
import { getProject } from "../domain/workspace.ts";
import { proposalSchema } from "../finance/contracts.ts";
import { evidence, followupSchema } from "../inbox/schema.ts";
import { Refusal } from "../server/storage.ts";
import { effectFamily, freshEvidence } from "./authorization.ts";
import { prepareContract } from "./contractRoutes.ts";
import { effects } from "./effects.ts";
import { evaluate } from "./policy.ts";
import { capabilities, type Operation, permission, type Rules } from "./registry.ts";
import type { Store } from "./store.ts";
import type { Draft } from "./types.ts";

export const operationSchema = z.strictObject({
  key: label,
  data: z.record(z.string(), z.unknown()),
  evidence: z.array(label).max(10),
});
const keyOf = (op: Operation) => capabilities.find((c) => c.key === op.key);
const blocked = () => new Refusal("Ação ou evidência fora da permissão desta obra.", 403);
type Staged = { file?: Preview; contract?: { pages: number; save: () => string } };
type Batch = Pick<Draft, "id" | "projectId" | "scheduled" | "operations" | "refs" | "revision" | "version">;
function requireSelected(draft: Batch, ref: unknown) {
  if (typeof ref !== "string" || !draft.refs.includes(ref)) throw blocked();
  return ref;
}
export async function prepareBatch(d: Dependencies, draft: Batch, rules: Rules, guard: () => void) {
  const p = getProject(d.db.read(), draft.projectId);
  const stages: Staged[] = [];
  for (const op of draft.operations) {
    guard();
    const cap = keyOf(op);
    if (!cap || !["review", "auto"].includes(permission(op.key, rules, d.today(), draft.scheduled))) throw blocked();
    for (const ref of op.evidence) requireSelected(draft, ref);
    const stage: Staged = {};
    if (op.key === "contract.draft" || op.key === "plan.draft") {
      const file = requireSelected(draft, op.data.fileId);
      if (!op.evidence.includes(file)) throw blocked();
      stage.contract = await prepareContract(d, p.id, file, draft.id, guard);
    } else if (op.key === "file.archive") {
      const ref = requireSelected(draft, op.data.ref);
      const item = pendingFiles(p).find((m) => m.ref === ref);
      if (!d.options().WhatsApp || !item || !op.evidence.includes(ref)) throw blocked();
      stage.file = await download(p, item, runner("wacli"));
      if (duplicateFile(p, stage.file, d.db)) throw new Refusal("Este arquivo já foi guardado.");
    }
    stages.push(stage);
  }
  guard();
  return stages;
}

function perform(d: Dependencies, w: Workspace, draft: Batch, op: Operation, s: Staged, commit: boolean) {
  const p = getProject(w, draft.projectId);
  const ids: string[] = [];
  const clock = {
    id: () => {
      const id = randomUUID();
      ids.push(id);
      return id;
    },
    today: d.today(),
    now: new Date(d.time()).toISOString(),
  };
  const command = keyOf(op)?.command;
  const { data } = op;
  const run = (type: string, input: unknown) =>
    executeOwner(w, p.id, type, input, clock, commit ? d.db.revoke : () => {});
  if (s.contract) {
    if (commit) ids.push(s.contract.save());
  } else if (s.file) {
    if (commit) ids.push(fileAttachment(p, s.file, s.file.meta, d.db, clock.now));
  } else if (op.key === "proposal.draft") {
    p.draftProposal = proposalSchema.parse(data);
  } else if (op.key === "followup.create" || op.key === "reminder.create") {
    const f = followupSchema.parse({ ...data, kind: "followup" });
    if ((op.key === "reminder.create") !== !!f.due) throw new Refusal("Confira a data e o tipo de acompanhamento.");
    p.inbox.followups ??= [];
    p.inbox.followups.push({ ...f, id: clock.id(), created: clock.now, files: [] });
  } else if (command === "ai.import" || command === "ai.triage") {
    const items = z
      .array(label)
      .min(1)
      .max(10)
      .parse(data.refs)
      .map((ref) => {
        const item = p.automation?.queue?.find((c) => c.ref === requireSelected(draft, ref));
        if (!item) throw blocked();
        return item;
      });
    run(
      command,
      command === "ai.import"
        ? { items }
        : { items, messages: items.filter((c) => c.origin === "WhatsApp").map(evidence), replace: [] },
    );
  } else if (command === "finance.reconcile") {
    const source = p.automation?.queue?.find((c) => c.ref === data.id && c.origin === "Saldo");
    if (source) {
      requireSelected(draft, source.ref);
      run("ai.import", { items: [source] });
    }
    const entry = p.inbox.entries.find((e) => (source ? e.ref === source.ref : e.id === data.id || e.ref === data.id));
    if (!entry || !draft.refs.includes(entry.ref)) throw blocked();
    run(command, { ...data, id: entry.id });
  } else if (command) {
    if (command === "plan.supplier.save" || command === "plan.worker.save") {
      if ("whatsapp" in data) throw blocked();
    }
    if ((command === "site.note" || command === "site.warranty") && data.published) throw blocked();
    if (command === "finance.transfer" || command === "automation.move")
      requireSelected(draft, "project:" + String(data.to ?? data.target));
    run(command, data);
  } else throw blocked();
  return ids;
}

// The applicable rule is determined again on the staged state for every
// operation. A prior item in a batch may change the meaning of a later one.
export function executeBatch(
  d: Dependencies,
  store: Store,
  rules: Rules,
  w: Workspace,
  draft: Batch,
  stages: Staged[],
  commit: boolean,
) {
  const p = getProject(w, draft.projectId);
  const before = portal(p, w.business);
  const diff = effects(p, before);
  const link = d.db.sql.prepare("SELECT hash FROM links WHERE project=? AND expires>?").pluck().get(p.id, d.time());
  const isLive = !!link;
  const day = d.today();
  const meter = new Map<string, { count: number; amount: number }>();
  const pending = new Set<string>();
  const results: string[] = [];
  const contractIds: string[] = [];
  const changes: string[] = [];
  const decisions = draft.operations.map((op, i) => {
    const stage = stages[i];
    const checked = stage.file
      ? { ...op, data: { ref: stage.file.ref, category: stage.file.meta.category, size: stage.file.bytes.length } }
      : stage.contract
        ? { ...op, data: { fileId: op.data.fileId, pages: stage.contract.pages } }
        : op;
    const usage = meter.get(op.key) ?? store.usage(p.id, day, op.key);
    const decision = evaluate(w, p, checked, rules, day, draft.scheduled, usage);
    if (decision.decision === "deny") throw new Refusal(decision.reason, 403);
    if (op.key.startsWith("reconcile.") && draft.operations.length > 1) {
      decision.decision = "review";
      decision.reason = "Confira a conciliação junto com as outras alterações.";
    }
    const family = effectFamily(op.key);
    for (const ref of new Set(op.evidence)) {
      const hash = digest(p.files.find((f) => f.id === ref)?.hash ?? ref);
      if (!freshEvidence(store.seen(p.id, family, hash), pending.has(family + hash)))
        throw new Refusal("Esta evidência já foi usada para esta ação.", 409);
      pending.add(family + hash);
      if (commit) store.record(p.id, family, hash, draft.id);
    }
    const ids = perform(d, w, draft, op, stage, commit);
    results.push(...ids);
    if (stage.contract) contractIds.push(...ids);
    usage.count++;
    usage.amount += decision.amount;
    meter.set(op.key, usage);
    if (commit) store.charge(p.id, day, op.key, decision.amount);
    changes.push(keyOf(op)?.label ?? op.key);
    return decision;
  });
  const after = portal(p, w.business);
  const sections = (Object.keys(after) as (keyof typeof after)[]).filter(
    (key) => digest(before[key] ?? null) !== digest(after[key] ?? null),
  );
  const visible = isLive && !!sections.length;
  changes.push(...diff(after, sections));
  if (visible)
    for (const row of decisions) {
      row.decision = "review";
      row.reason = "Alteração visível em um link ativo do cliente.";
    }
  const fingerprint = digest([
    draft.id,
    draft.revision,
    draft.version,
    draft.operations,
    draft.refs,
    day,
    decisions,
    changes,
    link,
    stages.map((s) => s.file?.hash ?? s.contract?.pages),
  ]);
  return { decisions, changes, visible, digest: fingerprint, results, contractIds };
}
