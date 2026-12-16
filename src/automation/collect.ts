import { createHash } from "node:crypto";
import { runner } from "../../vendor/work-ledger/src/connectors/run.ts";
import { distance, shift } from "../domain/common.ts";
import type { Project, Workspace } from "../domain/types.ts";
import { probableProject } from "../inbox/intake.ts";
import type { Candidate } from "../inbox/schema.ts";
import { analyze } from "../intelligence/analyze.ts";
import { read } from "../intelligence/live.ts";
import type { Options } from "../intelligence/openai.ts";
import { download, type Preview } from "./attachments.ts";
import { type Automation, checkLinks, eligibleForAutomaticAnalysis, initial, type Rules } from "./model.ts";

type Sources = {
  options: () => { WhatsApp: boolean; Saldo: boolean; model: boolean };
  ai: () => Options;
  syncWhatsApp: () => Promise<unknown>;
  syncSaldo: () => Promise<unknown>;
  active: () => boolean;
};
export function due(w: Workspace, p: Project, time: number) {
  const rules = p.automation?.rules;
  return (
    !!rules?.interval &&
    !w.defaults?.paused &&
    time - Date.parse(p.automation?.attempted ?? "1970-01-01") >= rules.interval * 60000
  );
}
export function merge(w: Workspace, p: Project, items: Candidate[], today: string) {
  const a = p.automation ?? {};
  const keep = shift(today, 1 - (w.defaults ?? initial).retention);
  const skipped = (a.skipped ?? []).filter((s) => s.day >= shift(today, -31));
  const seen = new Set([...skipped, ...p.inbox.entries, ...(p.inbox.messages ?? [])].map((s) => s.ref));
  for (const q of w.projects)
    for (const e of q.inbox.entries) if (e.origin === "Saldo" && e.status !== "Recusada") seen.add(e.ref);
  const pool = new Map<string, Candidate>();
  for (const m of [...(a.queue ?? []), ...items]) {
    if (m.day < keep || seen.has(m.ref)) continue;
    if (m.source?.missing && pool.has(m.ref)) continue;
    pool.set(m.ref, m);
  }
  if (pool.size > 500) throw Error("A fila excede 500 registros. Revise a caixa e tente novamente.");
  return {
    skipped,
    queue: [...pool.values()].sort((a, b) => (a.source?.at ?? a.day).localeCompare(b.source?.at ?? b.day)),
  };
}

export { shared } from "./model.ts";

// No model access is required to collect or file documents.
export async function readSources(
  w: Workspace,
  p: Project,
  today: string,
  now: string,
  rules: Rules,
  deps: Omit<Sources, "ai">,
  load = read,
  fetchDocument = download,
) {
  checkLinks(p, rules);
  if (!rules.chats.length && !rules.account) throw Error("Escolha as fontes da obra em Integrações.");
  function guard() {
    const flags = deps.options();
    if (!deps.active() || (rules.chats.length && !flags.WhatsApp) || (rules.account && !flags.Saldo))
      throw Error("Confira a ativação das fontes e as regras da obra.");
  }
  guard();
  const max = Math.min((w.defaults ?? initial).retention, 31);
  const since = p.automation?.through;
  if (since && distance(since, today) > max)
    throw Error("Há uma lacuna na leitura. Confira o período anterior e reinicie a busca em Integrações.");
  const from = shift(today, 1 - Math.min(max, since ? Math.max(2, distance(since, today) + 2) : 7));
  if (rules.sync) {
    if (rules.chats.length) await deps.syncWhatsApp();
    guard();
    if (rules.account) await deps.syncSaldo();
  }
  const items: Candidate[] = [];
  const sources: NonNullable<Automation["sources"]> = [];
  for (const id of [...rules.chats, ...(rules.account ? [null] : [])]) {
    guard();
    const input = {
      projectId: p.id,
      from,
      to: today,
      ...(id
        ? { source: "WhatsApp" as const, chat: id, audio: rules.voice && rules.kinds.includes("audio") }
        : { source: "Saldo" as const, account: rules.account }),
    };
    const connector = runner(id ? "wacli" : "saldo");
    async function chunk(start: string, end: string): Promise<Awaited<ReturnType<typeof read>>> {
      guard();
      try {
        return await load(p, today, { ...input, from: start, to: end }, connector);
      } catch (e) {
        if (
          start === end ||
          !(e instanceof Error) ||
          !/^(Mais de 100 registros|Selecione até 30 áudios)/.test(e.message)
        )
          throw e;
        const midpoint = shift(start, Math.floor(distance(start, end) / 2));
        const left = await chunk(start, midpoint),
          right = await chunk(shift(midpoint, 1), end);
        if (left.syncedAt !== right.syncedAt) throw Error("Fonte mudou durante a leitura.");
        return {
          items: [...left.items, ...right.items],
          skipped: left.skipped + right.skipped,
          syncedAt: right.syncedAt,
        };
      }
    }
    const r = await chunk(from, today);
    sources.push({
      name: id ? (p.connections?.chats.find((c) => c.id === id)?.name ?? "WhatsApp") : "Saldo",
      rows: r.items.length,
      syncedAt: r.syncedAt,
    });
    for (const item of r.items) {
      const kind = item.source?.media;
      if (!kind || rules.kinds.some((k) => k === kind)) items.push(item);
    }
  }
  const { queue, skipped } = merge(w, p, items, today);
  const errors: string[] = [];
  const files: Preview[] = [];
  if (rules.autoSupplier) {
    const thread = createHash("sha256").update(rules.autoSupplier).digest("hex");
    const supplier = p.connections?.chats.find((c) => c.id === rules.autoSupplier);
    const ambiguous = w.projects.some((q) => q !== p && q.connections?.chats.some((c) => c.id === supplier?.id));
    if (ambiguous) errors.push("Fornecedor em várias obras. Arquive os PDFs manualmente.");
    else {
      const pending = queue.filter(
        (m) =>
          m.source?.thread === thread &&
          m.source.media === "document" &&
          !m.source.owner &&
          m.source.mime?.split(";")[0] === "application/pdf" &&
          !p.files.some((f) => f.intake?.refs.includes(m.ref)) &&
          !p.automation?.dismissedFiles?.includes(m.ref),
      );
      for (const m of pending.slice(0, 5)) {
        guard();
        try {
          if (m.origin !== "WhatsApp" || (probableProject(w, m)?.id && probableProject(w, m)?.id !== p.id)) continue;
          const file = await fetchDocument(p, { ...m, origin: "WhatsApp" }, runner("wacli"));
          if (file.mime === "application/pdf") files.push(file);
        } catch {
          errors.push("PDF indisponível. Tente novamente em Arquivos.");
        }
      }
      if (pending.length > 5) errors.push("Mais PDFs aguardam a próxima busca.");
    }
  }
  const state: Automation = { ...p.automation, attempted: now, lastRead: now, through: today, queue, skipped, sources };
  const changed = JSON.stringify(queue) !== JSON.stringify(p.automation?.queue);
  if (changed) delete state.proposals;
  guard();
  state.lastError = [...new Set(errors)].join(" ");
  return { state, files };
}

export async function analyzeQueue(
  w: Workspace,
  p: Project,
  today: string,
  rules: Rules,
  state: Automation,
  ai: Sources["ai"],
  excludes?: ReadonlySet<string>,
): Promise<Pick<Automation, "proposals" | "lastError"> | undefined> {
  const queue = state.queue ?? [];
  if (!rules.ai || !queue.length || state.proposals) return;
  const warning = (message: string) => ({ lastError: [state.lastError, message].filter(Boolean).join(" ") });
  if (!eligibleForAutomaticAnalysis(w, p, rules, queue))
    return warning(
      "Fontes compartilhadas, outra obra provável ou fila grande. Selecione manualmente os registros para análise.",
    );
  const valid = queue.filter((c) => !c.source?.missing && !excludes?.has(c.ref));
  if (!valid.length) return;
  try {
    return { proposals: await analyze(p, today, valid, ai(), "triage") };
  } catch {
    return warning("Falha na análise. As fontes locais continuam disponíveis.");
  }
}

// Retain the standalone, in-memory API for local callers and fixture replays.
// The server commits the source snapshot before requesting any analysis.
export async function collect(
  w: Workspace,
  p: Project,
  today: string,
  now: string,
  rules: Rules,
  deps: Sources,
  load = read,
  fetchDocument = download,
) {
  const result = await readSources(w, p, today, now, rules, deps, load, fetchDocument);
  const analysis = await analyzeQueue(w, p, today, rules, result.state, deps.ai);
  if (!deps.active()) throw Error("Confira a ativação das fontes e as regras da obra.");
  Object.assign(result.state, analysis);
  return result;
}
