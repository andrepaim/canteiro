import type { Workflow } from "./schema.ts";
import { assistant } from "./workflows/assistant.ts";
import { workflows as commercial } from "./workflows/commercial.ts";
import { workflows as contracts } from "./workflows/contracts.ts";
import { workflows as field } from "./workflows/field.ts";
import { workflows as finance } from "./workflows/finance.ts";
import { workflows as operator } from "./workflows/operator.ts";

export const workflows: Workflow[] = [...contracts, ...operator, assistant, ...field, ...finance, ...commercial];
