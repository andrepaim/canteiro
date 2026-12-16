import type { Context, Workspace } from "../domain/types.ts";
import { applyOwner, getProject } from "../domain/workspace.ts";

// Both the owner route and authorized operator batches use this boundary.
// Preview callers supply an inert revocation handler.
export function executeOwner(
  workspace: Workspace,
  projectId: string,
  type: string,
  data: unknown,
  clock: Pick<Context, "id" | "today" | "now">,
  revoke: (project: string) => void,
) {
  const previous = type === "project.edit" ? getProject(workspace, projectId).client : undefined;
  const result = applyOwner(workspace, projectId, type, data, clock);
  if (previous !== undefined && previous !== getProject(workspace, projectId).client) revoke(projectId);
  return result;
}
