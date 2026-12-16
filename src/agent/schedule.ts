import { eligibleForAutomaticAnalysis } from "../automation/model.ts";
import type { Project, Workspace } from "../domain/types.ts";

export function scheduledAllowed(w: Workspace, p: Project, now: number) {
  const a = p.automation;
  const rules = a?.rules;
  if (
    !a ||
    !rules?.interval ||
    !rules.ai ||
    w.defaults?.paused ||
    p.status === "Pausada" ||
    p.status === "Entregue" ||
    !a.sources?.length ||
    a.sources.length !== rules.chats.length + Number(!!rules.account) ||
    !a.lastRead ||
    a.attempted !== a.lastRead ||
    a.lastError ||
    ![a.lastRead, ...a.sources.map((s) => s.syncedAt)].every((when) => {
      const age = now - Date.parse(when);
      return age >= 0 && age <= 48 * 3600000;
    })
  )
    return false;
  return eligibleForAutomaticAnalysis(w, p, rules, a.queue ?? []);
}
