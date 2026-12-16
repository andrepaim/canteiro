import type { Automation, Intake, initial } from "../automation/model.ts";
import type { Connections } from "../connections/model.ts";
import type { Finance } from "../finance/model.ts";
import type { Inbox } from "../inbox/model.ts";
import type { Planning } from "../planning/model.ts";
import type { Site } from "../site/model.ts";
export interface Project {
  automation?: Automation;
  connections?: Connections;
  id: string;
  name: string;
  client: string;
  address: string;
  start: string;
  end: string;
  status: "Orçamento" | "Em andamento" | "Pausada" | "Entregue";
  description: string;
  planning: Planning;
  finance: Finance;
  draftProposal?: { terms: string; due: string };
  inbox: Inbox;
  site: Site;
  files: FileRef[];
}
export interface FileRef {
  intake?: Intake;
  hash?: string;
  id: string;
  name: string;
  mime: string;
  size: number;
  day: string;
}
export interface Workspace {
  defaults?: typeof initial;
  revision: number;
  business: string;
  opening: number;
  projects: Project[];
}
export type Page =
  | "portfolio"
  | "summary"
  | "plan"
  | "schedule"
  | "budget"
  | "materials"
  | "team"
  | "finance"
  | "changes"
  | "diary"
  | "handover"
  | "inbox"
  | "assistant"
  | "reports"
  | "history"
  | "documents"
  | "connections"
  | "settings";
export type Send = (type: string, data?: unknown) => Promise<boolean>;
export interface ModuleProps {
  project: Project;
  workspace: Workspace;
  page: Page;
  today: string;
  send: Send;
  go: (page: Page, projectId?: string) => void;
}
export interface Context {
  workspace: Workspace;
  project: Project;
  today: string;
  id: () => string;
  actor: "owner" | "client";
  now: string;
}
export type Alert = { title: string; detail: string; page: Page; tone: "danger" | "warn" | "info" };
export type Cost = {
  id: string;
  name: string;
  party: string;
  phaseId: string;
  estimated: number;
  committed: number;
  actual: number;
  due: string;
  reimbursable: boolean;
  kind: "material" | "labor" | "other";
};
export type BriefPlan = {
  phases: { name: string; days: number; tasks: string[] }[];
  materials: { name: string; unit: string; quantity: number; unitCost: number }[];
  workers: { name: string; days: number; dailyRate: number }[];
};
export type Suggestion =
  | { kind: "progress"; taskId: string; progress: number }
  | { kind: "material"; name: string; unit: string; quantity: number; unitCost: number }
  | { kind: "delay"; taskId: string; end: string }
  | { kind: "delivery"; materialId: string; day: string; quantity: number | null }
  | { kind: "return"; materialId: string; day: string; quantity: number }
  | { kind: "quote"; materialId: string; quoteId: string; unitCost: number; expected: string }
  | { kind: "work"; workerId: string; day: string; quantity: number; note: string }
  | { kind: "diary"; day: string; text: string; next: string }
  | { kind: "warranty"; title: string; provider: string; until: string; reminder: string }
  | {
      kind: "followup";
      category: "Providência" | "Decisão" | "Informação";
      title: string;
      detail: string;
      owner: string;
      due: string;
    }
  | { kind: "worker"; name: string; dailyRate: number }
  | { kind: "issue"; title: string; detail: string }
  | { kind: "change"; title: string; price: number; cost: number; days: number }
  | {
      kind: "payment";
      direction: "in" | "out";
      amount: number;
      day: string;
      party: string;
      memo: string;
      sourceId: string;
      targetId?: string;
    };
