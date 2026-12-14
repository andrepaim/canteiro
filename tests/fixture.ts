import type { Context } from "../src/domain/types.ts";
import { createWorkspace } from "../src/domain/workspace.ts";
export function fixture(seed = false): Context {
  const today = "2026-04-21";
  let seq = 0;
  const id = () => `test-${++seq}`;
  const ws = createWorkspace(today, id, seed, true);
  return { workspace: ws, project: ws.projects[0], today, id, actor: "owner", now: today + "T12:00:00Z" };
}
