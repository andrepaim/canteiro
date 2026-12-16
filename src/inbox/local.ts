import { type Intent, identify } from "../application/assistant/intents.ts";
import { calculate } from "../application/assistant/owner.ts";
import { type Answer, present } from "../application/assistant/present.ts";
import type { Project, Workspace } from "../domain/types.ts";

export { estimate, localDraft } from "../application/assistant/brief.ts";
export { normalized, shortcuts } from "../application/assistant/intents.ts";
export type { Facts } from "../application/assistant/owner.ts";
export { type Answer, calculate, type Intent, identify, present };

// Preserve the public owner API while allowing shortcuts to skip text recognition.
export function answer(question: string | Intent, p: Project, workspace: Workspace, today: string): Answer {
  return present(calculate(typeof question === "string" ? identify(question) : question, p, workspace, today));
}
