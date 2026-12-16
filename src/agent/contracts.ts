import type { Candidate } from "../inbox/schema.ts";

export const tasks = ["payment", "delivery", "progress", "followup"] as const;
export type Task = (typeof tasks)[number];
export type Usage = { calls: number; tools: number; input: number; output: number };
export type ReadTool = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  execute: (args: unknown) => unknown;
};
export type Investigation = { instructions: string; prompt: string; tools: ReadTool[] };
export type Finding = { reason: string; candidate?: Candidate; evidence: string[] };
export type Preferences = { enabled: boolean; scheduled: boolean; tasks: Task[]; dailyLimit: number };
export type Settings = Preferences & { identity: string; model: string; scope: string };
export type RunStatus =
  | "queued"
  | "running"
  | "ready"
  | "needs_review"
  | "imported"
  | "cancelled"
  | "stale"
  | "failed"
  | "expired";
export type Start = {
  project: string;
  revision: number;
  key: string;
  fingerprint: string;
  trigger: "manual" | "scheduled";
  task: Task;
  refs: string[];
  model: string;
  expires: number;
};
export type Run = Start & {
  id: string;
  status: RunStatus;
  created: number;
  updated: number;
  finding?: Finding;
  usage?: Usage;
  entryId?: string;
};
export type AgentView = {
  usedToday: number;
  scheduledAvailable: boolean;
  binding: string;
  available: boolean;
  provider: string;
  configured: boolean;
  settings: Preferences;
  runs: Run[];
};
