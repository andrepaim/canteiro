import type { Workflow } from "./schema.ts";
import { workflows as contracts } from "./workflows/contracts.ts";
import { workflows as operator } from "./workflows/operator.ts";

export const workflows: Workflow[] = [...contracts, ...operator];
export const enforceComplete = false;
