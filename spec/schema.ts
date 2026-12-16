import { z } from "zod";

const text = z.string().trim().min(1);
const key = z.string().regex(/^[a-z][a-zA-Z0-9._-]*$/);
const ids = z.array(key).min(1);
const actor = z.enum(["owner", "operator", "system", "client"]);
const effect = z.enum(["read", "temporary", "private", "workspace", "client", "external"]);
const evidence = z.tuple([z.string().regex(/^(?:tests\/[\w./-]+\.test|e2e\/[\w./-]+\.spec)\.ts$/), text]);

const transition = z.strictObject({
  id: key,
  from: text,
  event: text,
  to: text,
  actor,
  authorizer: actor,
  trigger: z.enum(["manual", "scheduled", "both", "lifecycle"]),
  capabilities: z.array(text),
  routes: z.array(text),
  handler: z.string().regex(/^src\/[\w/-]+\.tsx?$/),
  guard: text,
  outcome: text,
  failure: text,
  effects: z.array(effect).min(1),
  external: text.optional(),
  ui: text,
});
const requirement = z.strictObject({
  id: z.string().regex(/^[A-Z]{2,8}-\d{3,}$/),
  rule: text,
  transitions: ids,
  success: ids,
  rejection: ids,
  browser: ids.optional(),
});
export const workflowSchema = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/),
  title: text,
  entities: ids,
  initial: text,
  states: ids,
  terminals: z.array(text),
  transitions: z.array(transition).min(1),
  requirements: z.array(requirement).min(1),
  cases: z.record(key, evidence),
});
export type Actor = z.infer<typeof actor>;
export type Effect = z.infer<typeof effect>;
export type Evidence = z.infer<typeof evidence>;
export type Requirement = z.infer<typeof requirement>;
export type Transition = z.infer<typeof transition>;
export type Workflow = z.infer<typeof workflowSchema>;
