import type { Workflow } from "./schema.ts";
import { workflows as contracts } from "./workflows/contracts.ts";

export const workflows: Workflow[] = [...contracts];
export const enforceComplete = false;
