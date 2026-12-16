import { z } from "zod";
import { cents, label } from "../domain/common.ts";
import type { Project, Workspace } from "../domain/types.ts";
import { fromMovement, probableProject } from "../inbox/intake.ts";
import type { Candidate, MessageEvidence } from "../inbox/schema.ts";

export const categories = [
  "Cotação",
  "Nota fiscal",
  "Comprovante",
  "Foto da obra",
  "Projeto",
  "Contrato",
  "Garantia",
  "Manual",
  "Áudio",
  "Outro",
] as const;
export const lineDetails = z.strictObject({
  lines: z
    .array(
      z.strictObject({
        name: label,
        unit: z.string().trim().max(30),
        quantity: z.number().positive().max(1000000).nullable(),
        unitCost: cents.nullable(),
      }),
    )
    .max(60),
  freight: cents.nullable(),
  validUntil: z.iso.date().nullable(),
  delivery: z.iso.date().nullable(),
});
export const metadata = z.strictObject({
  name: z.string().trim().min(1).max(150),
  category: z.enum(categories),
  description: z.string().trim().max(600),
  amount: cents.nullable(),
  party: z.string().trim().max(180),
  details: lineDetails.optional(),
  linked: z.string().trim().max(180).optional(),
});
export type Metadata = z.infer<typeof metadata>;
export type Intake = Omit<Metadata, "name" | "category"> & {
  category: string;
  hash: string;
  refs: string[];
  version: number;
  original: string;
  authors: string[];
  saved: string;
};
export const defaultsSchema = z.strictObject({
  paused: z.boolean(),
  retention: z.int().min(1).max(90),
  interval: z.union([z.literal(0), z.literal(60), z.literal(360), z.literal(1440)]),
  kinds: z.array(z.enum(["image", "document", "audio"])).max(3),
});
export const initial: z.infer<typeof defaultsSchema> = {
  paused: false,
  retention: 14,
  interval: 0,
  kinds: ["document", "image", "audio"],
};
export const ruleSchema = defaultsSchema.omit({ paused: true, retention: true }).extend({
  chats: z.array(label).max(30),
  account: z.string().max(180),
  sync: z.boolean(),
  voice: z.boolean(),
  ai: z.boolean(),
  autoSupplier: z.string().max(180),
});
export type Rules = z.infer<typeof ruleSchema>;
export interface Automation {
  rules?: Rules;
  lastRead?: string;
  lastError?: string;
  attempted?: string;
  through?: string;
  queue?: Candidate[];
  proposals?: Candidate[];
  sources?: { name: string; syncedAt: string; rows: number }[];
  skipped?: { ref: string; day: string }[];
  dismissedFiles?: string[];
}
export function blankRules(w: Workspace): Rules {
  const { interval, kinds } = w.defaults ?? initial;
  return { interval, kinds, chats: [], account: "", sync: false, ai: false, voice: false, autoSupplier: "" };
}
export function checkLinks(p: Project, r: Rules) {
  const links = p.connections?.chats ?? [];
  if (
    new Set(r.chats).size !== r.chats.length ||
    r.chats.some((id) => !links.some((c) => c.id === id && c.kind !== "contact")) ||
    (r.account && p.connections?.account?.id !== r.account)
  )
    throw Error("Confira as fontes desta obra e salve novamente as regras.");
  if (!r.chats.length && !r.account && r.interval) throw Error("Selecione ao menos uma fonte para agendar.");
  if (
    r.autoSupplier &&
    (!r.kinds.includes("document") ||
      !r.chats.includes(r.autoSupplier) ||
      !links.some(
        (c) =>
          c.id === r.autoSupplier &&
          c.kind === "dm" &&
          c.person.startsWith("supplier:") &&
          p.planning.suppliers.some((s) => c.person === "supplier:" + s.id),
      ))
  )
    throw Error("Escolha uma conversa direta de fornecedor e habilite documentos.");
}
export function shared(w: Workspace, p: Project, rules: Rules) {
  return !!rules.account && w.projects.some((q) => q.id !== p.id && q.connections?.account?.id === rules.account);
}

// Check the whole collected set, before filtering missing media or reserving
// candidates for a different analysis path. Ambiguity requires owner selection.
export function eligibleForAutomaticAnalysis(w: Workspace, p: Project, rules: Rules, queue: Candidate[]) {
  return (
    queue.length <= 100 &&
    !shared(w, p, rules) &&
    !rules.chats.some((id) => w.projects.some((q) => q.id !== p.id && q.connections?.chats.some((c) => c.id === id))) &&
    !queue.some((c) => (probableProject(w, c) ?? p).id !== p.id)
  );
}
export function media(p: Project) {
  const all = new Map<string, MessageEvidence>();
  for (const m of [...(p.automation?.queue ?? []), ...(p.inbox.messages ?? [])]) {
    if (m.origin === "WhatsApp" && m.source?.media) all.set(m.ref, m as MessageEvidence);
  }
  return [...all.values()].sort((a, b) => b.day.localeCompare(a.day));
}
export function pendingFiles(p: Project) {
  const saved = new Set([...(p.automation?.dismissedFiles ?? []), ...p.files.flatMap((f) => f.intake?.refs ?? [])]);
  return media(p).filter((m) => !saved.has(m.ref));
}
export function applyAutomation(p: Project, type: string, data: unknown) {
  p.automation ??= {};
  const a = p.automation;
  if (type === "automation.rules") {
    const rules = ruleSchema.parse(data);
    checkLinks(p, rules);
    if (JSON.stringify(a.rules) !== JSON.stringify(rules)) {
      delete a.through;
      delete a.attempted;
      delete a.lastError;
      delete a.proposals;
    }
    if (
      a.rules &&
      (JSON.stringify(a.rules.chats) !== JSON.stringify(rules.chats) ||
        a.rules.account !== rules.account ||
        JSON.stringify(a.rules.kinds) !== JSON.stringify(rules.kinds) ||
        a.rules.voice !== rules.voice)
    ) {
      delete a.queue;
    }
    a.rules = rules;
  } else if (type === "automation.reset") {
    delete a.through;
    delete a.attempted;
    delete a.lastError;
  } else if (type === "automation.dismiss") {
    const { ref, undo } = z.strictObject({ ref: label, undo: z.boolean() }).parse(data);
    if (!media(p).some((m) => m.ref === ref)) throw Error("Arquivo de outra obra.");
    const ignored = new Set(a.dismissedFiles);
    if (undo) ignored.delete(ref);
    else ignored.add(ref);
    a.dismissedFiles = [...ignored];
  } else if (type === "automation.skip") {
    const { refs } = z.strictObject({ refs: z.array(label).min(1).max(100) }).parse(data);
    const skipped = (a.queue ?? []).filter((m) => refs.includes(m.ref));
    a.skipped = [...(a.skipped ?? []), ...skipped.map(({ ref, day }) => ({ ref, day }))];
    a.queue = a.queue?.filter((m) => !refs.includes(m.ref));
    delete a.proposals;
  } else throw Error("Ação desconhecida.");
}
export function clearReviewed(w: Workspace, p: Project) {
  const bank = new Set(
    w.projects.flatMap((job) =>
      job.inbox.entries.filter((e) => e.origin === "Saldo" && e.status !== "Recusada").map((e) => e.ref),
    ),
  );
  for (const job of w.projects) {
    const a = job.automation;
    if (!a?.queue) continue;
    const seen = new Set([...job.inbox.entries.map((e) => e.ref), ...(job.inbox.messages ?? []).map((m) => m.ref)]);
    const before = a.queue.length;
    a.queue = a.queue.filter((m) => !(job === p && seen.has(m.ref)) && !bank.has(m.ref));
    if (a.queue.length !== before) delete a.proposals;
  }
}

export function moveTransaction(w: Workspace, p: Project, data: unknown) {
  const { ref, target } = z.strictObject({ ref: label, target: label }).parse(data);
  const a = p.automation;
  const m = a?.queue?.find((c) => c.ref === ref && c.origin === "Saldo");
  const q = w.projects.find((q) => q.id === target);
  const id = a?.rules?.account;
  if (
    !id ||
    !a ||
    id !== p.connections?.account?.id ||
    !m ||
    m.suggestion.kind !== "payment" ||
    !q ||
    q === p ||
    q.connections?.account?.id !== id ||
    q.automation?.rules?.account !== id ||
    w.projects.some((job) =>
      job.inbox.entries.some((e) => e.origin === "Saldo" && e.ref === ref && e.status !== "Recusada"),
    ) ||
    q.inbox.entries.some((e) => e.origin === "Saldo" && e.ref === ref)
  )
    throw Error(
      "Selecione outra obra com a mesma conta ativa nas regras e confira se o movimento ainda está disponível.",
    );
  const next = fromMovement(q, ref.replace(/^saldo:/, ""), {
    day: m.day,
    direction: m.suggestion.direction,
    amount: m.suggestion.amount,
    memo: m.suggestion.memo,
    party: m.suggestion.party,
  });
  const dest = q.automation;
  if (!dest) throw Error("Ative as regras da obra de destino.");
  dest.queue = [...(dest.queue ?? []).filter((c) => c.ref !== ref), next];
  a.queue = a.queue?.filter((c) => c.ref !== ref);
  a.skipped = [...(a.skipped ?? []), { ref, day: m.day }];
  delete a.proposals;
  delete dest.proposals;
}
