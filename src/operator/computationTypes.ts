import type { z } from "zod";
import type { Page, Project } from "../domain/types.ts";
import type { Draft } from "../inbox/schema.ts";
import type { lookups, OperatorScope } from "./lookups.ts";

export type ComputeContext = {
  scope: OperatorScope & { goal: string };
  reads: ReturnType<typeof lookups>;
  sections: string[];
  targets: Project[];
  enabled: (key: string) => boolean;
};
export type Computed = {
  title: string;
  page: Page;
  rows: { line: string; facts: object; page?: Page }[];
  summary?: object;
  plan?: Draft;
  description?: string;
  markup?: number;
  delay?: { taskId: string; end: string };
  diaryDate?: string;
};
export type Computation = {
  schema: z.ZodType;
  run: (ctx: ComputeContext, args: unknown) => Computed;
};

export function computation<S extends z.ZodType>(
  schema: S,
  run: (ctx: ComputeContext, args: z.output<S>) => Computed,
): Computation {
  return { schema, run: (ctx, args) => run(ctx, schema.parse(args)) };
}
