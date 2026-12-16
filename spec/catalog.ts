import type { Effect } from "./schema.ts";

export const effects: Record<Effect, string> = {
  read: "Observe authorized data without a business mutation.",
  temporary: "Hold revocable work such as a preview or a session.",
  private: "Persist restricted data such as evidence, grants or an import draft.",
  workspace: "Change the authoritative business records in the workspace.",
  client: "Read or change a client-facing projection, decision or access link.",
  external: "Send data to, or request data from, another system. Local rollback cannot undo the request.",
};

export type Entity = { source: string; identity: string; parents: string[]; boundary: string };
const planning = "src/planning/rules.ts#";
const finance = "src/finance/contracts.ts#";
const domain = "src/domain/types.ts#";
const storage = "src/server/storage.ts#";
const entity = (source: string, identity: string, parents: string[], boundary: string): Entity => ({
  source,
  identity,
  parents,
  boundary,
});

// The source anchors are checked against TS declarations or actual SQLite tables.
export const catalog: Record<string, Entity> = {
  workspace: entity(
    domain + "Workspace",
    "installation / revision",
    [],
    "One durable owner workspace. Every committed business operation advances its revision.",
  ),
  project: entity(
    domain + "Project",
    "project id",
    ["workspace"],
    "Owner record. Only projected fields pass through a client link.",
  ),
  file: entity(
    domain + "FileRef",
    "project + file id and content hash",
    ["project"],
    "Owner file. Guest retrieval requires a published and shareable reference.",
  ),
  phase: entity(
    planning + "Phase",
    "phase id",
    ["project"],
    "Persistent schedule. Name, bounds and progress may appear in the report.",
  ),
  task: entity(
    planning + "Task",
    "task id",
    ["phase"],
    "Operational record with dependency and assignment references. Changes may affect public progress.",
  ),
  worker: entity(planning + "Worker", "worker id", ["project"], "Private engagement, rates and dated work logs."),
  supplier: entity(planning + "Supplier", "supplier id", ["project"], "Private counterparty referenced by quotes."),
  material: entity(
    planning + "Material",
    "material id",
    ["project"],
    "Private stock and cost history, with optional phase assignment.",
  ),
  order: entity(
    planning + "Order",
    "material + selected quote id",
    ["material", "supplier"],
    "One ordered quote per material with delivery and payment dates.",
  ),
  evidence: entity(
    "src/inbox/schema.ts#Candidate",
    "project + source reference",
    ["project"],
    "Restricted source selection. Availability depends on origin and retention.",
  ),
  inbox: entity(
    "src/inbox/model.ts#Entry",
    "entry id and source reference",
    ["project", "evidence"],
    "Private review record. Retain the disposition separately from transient source data.",
  ),
  grant: entity(
    "src/operator/store.ts#Settings",
    "project + policy version + capability",
    ["project"],
    "Private, versioned and bound to account and source configuration. Removed from backups.",
  ),
  operator: entity(
    "src/operator/types.ts#Draft",
    "run id and digest",
    ["project", "grant"],
    "Owner-only request. Unapplied reviews expire, applied receipts are retained with sensitive inputs stripped on backup.",
  ),
  result: entity(
    "src/operator/types.ts#ResultCard",
    "request + result handle",
    ["operator", "grant"],
    "Temporary calculation tied to a project, revision and authorized inputs. Recheck access before reconstructing it. Never use the handle as write evidence.",
  ),
  investigation: entity(
    "src/agent/contracts.ts#Run",
    "run id and fingerprint",
    ["project", "evidence"],
    "Legacy read-only investigation. Imported findings link to the inbox.",
  ),
  contract: entity(
    "src/operator/contractTypes.ts#ContractDraft",
    "draft id and version",
    ["file", "project"],
    "Private staged PDF until new project creation, or a selected project file. Seven-day draft, permanent applied receipt.",
  ),
  line: entity(
    finance + "Line",
    "line id",
    ["project"],
    "Internal budget row with distinct unit price and cost. Only disclosed amounts appear in customer proposals.",
  ),
  agreement: entity(
    finance + "Proposal",
    "project + proposal version",
    ["project", "line"],
    "Durable commercial snapshot. External acceptance needs private proof.",
  ),
  change: entity(
    finance + "Change",
    "change id and version",
    ["agreement"],
    "Draft remains private until published. Approved changes augment the agreed scope.",
  ),
  expense: entity(
    finance + "Bill",
    "bill id",
    ["project"],
    "Private payable. A bill alone is not proof of settlement.",
  ),
  movement: entity(
    "src/inbox/schema.ts#Candidate",
    "Saldo source and bank reference",
    ["evidence"],
    "Selected bank evidence. Preserve direction and source identity through reconciliation.",
  ),
  payment: entity(
    finance + "Payment",
    "payment id",
    ["project"],
    "Durable posting to an account. Reversal must preserve the audit trail.",
  ),
  diary: entity(
    "src/site/model.ts#Site",
    "project + note id",
    ["project"],
    "Private until published. Linked attachments can affect client access.",
  ),
  warranty: entity(
    "src/site/model.ts#Site",
    "project + warranty id",
    ["project"],
    "Service dates and attachments may be published explicitly.",
  ),
  issue: entity(
    "src/site/model.ts#Site",
    "project + issue id",
    ["project"],
    "Owner tracks resolutions including post-handover issues.",
  ),
  session: entity(
    storage + "sessions",
    "hashed session token",
    ["workspace"],
    "Short-lived owner authentication. Excluded from backup.",
  ),
  link: entity(
    storage + "links",
    "project + hashed link token",
    ["project"],
    "Expiring revocable client access. Excluded from backup.",
  ),
  connection: entity(
    "src/connections/model.ts#Connections",
    "project + chat or account binding",
    ["project"],
    "Private source selection. Credentials are managed outside the workspace.",
  ),
};
