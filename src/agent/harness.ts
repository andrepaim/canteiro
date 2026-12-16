import type { Project, Workspace } from "../domain/types.ts";
import { getProject } from "../domain/workspace.ts";
import type { Options } from "../intelligence/openai.ts";
import { type Archive, Refusal } from "../server/storage.ts";
import type { Run, Settings, Usage } from "./contracts.ts";
import { digest, snapshot, sourceScope } from "./policy.ts";
import { provider } from "./providers.ts";
import { scheduledAllowed } from "./schedule.ts";
import { prepare } from "./tools.ts";

export type Dependencies = {
  db: Archive;
  demo: boolean;
  time: () => number;
  today: () => string;
  ai: () => Options;
  providerLabel: () => string;
  options: () => { WhatsApp: boolean; Saldo: boolean; model: boolean };
};
export const stale = () => new Refusal("Dados alterados. Atualize a obra e confira os registros.", 409);

export function harness(d: Dependencies) {
  const repo = d.db.agent;
  const available = () => !d.demo && process.env.CANTEIRO_AGENT === "1";
  const scheduledAvailable = () => available() && process.env.CANTEIRO_AGENT_SCHEDULED === "1";
  function connection(p: Project) {
    if (!available()) throw new Refusal("Agente desativado neste servidor.", 403);
    const scope = sourceScope(p);
    const rules = p.automation?.rules;
    const options = d.options();
    if (!rules || !options.model || (rules.account && !options.Saldo) || (rules.chats.length && !options.WhatsApp))
      throw new Refusal("Ative a OpenAI e as fontes da obra em Integrações.", 403);
    const source = provider(d.ai);
    const binding = digest([source.identity, scope]);
    return { source, scope, binding };
  }
  function authorized(p: Project) {
    const settings = repo.settings(p.id);
    if (!settings?.enabled) return;
    try {
      const { source, scope } = connection(p);
      if (source.identity === settings.identity && source.model === settings.model && scope === settings.scope)
        return settings;
    } catch {
      // A disconnected account cannot retain grants for later reconnection.
    }
    repo.invalidate(p.id, d.time());
    return undefined;
  }
  function canSchedule(w: Workspace, p: Project, settings: Settings) {
    return settings.scheduled && scheduledAvailable() && scheduledAllowed(w, p, d.time());
  }
  function verify(w: Workspace, run: Run) {
    const p = getProject(w, run.project);
    const grant = authorized(p);
    if (!grant || run.expires <= d.time() || (run.trigger === "scheduled" && !canSchedule(w, p, grant))) throw stale();
    const selection = snapshot(w, p, grant, run.task, run.refs, d.today());
    if (selection.fingerprint !== run.fingerprint) throw stale();
    return { p, ...selection };
  }
  async function execute(run: Run, signal: AbortSignal, session?: string) {
    const usage: Usage = { calls: 0, tools: 0, input: 0, output: 0 };
    let changed = false;
    function guard() {
      signal.throwIfAborted();
      const w = d.db.read();
      if (
        repo.get(run.project, run.id)?.status !== "running" ||
        (run.trigger === "manual" && (!session || !d.db.valid(session, d.time()))) ||
        w.revision !== run.revision
      ) {
        changed = true;
        throw stale();
      }
      try {
        return verify(w, run);
      } catch {
        changed = true;
        throw stale();
      }
    }
    try {
      const { p, items } = guard();
      const task = prepare(p, run.task, items, d.today());
      const { investigate } = await import("./runtime/pi.ts");
      const result = await investigate(connection(p).source, task, signal, guard, usage);
      guard();
      const finding = task.validate(result);
      repo.finish(run.project, run.id, finding, d.time(), usage);
    } catch {
      repo.stop(run.project, run.id, changed ? "stale" : signal.aborted ? "cancelled" : "failed", d.time(), usage);
    }
  }
  return { connection, available, scheduledAvailable, authorized, canSchedule, verify, execute };
}
