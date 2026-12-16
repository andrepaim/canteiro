import type { Portal } from "../domain/portal.ts";
import type { Extraction } from "./pdfTypes.ts";

export type ContractRow = {
  name: string;
  start: string;
  end: string;
  price: number | null;
  cost: number | null;
  ceiling?: number | null;
  items?: { name: string; price: number; cost: number | null }[];
  phaseId: string; // '' to add, otherwise link existing with same dates
  skip: boolean;
  tasks?: { name: string; start: string; end: string; dependencies: string[] }[]; // prior task names
};
export type ContractData = {
  project: { name: string; client: string; address: string; start: string; end: string };
  updateDates: boolean; // change dates of existing project
  phases: ContractRow[];
  budget: boolean;
  total: number | null;
  terms: string;
  amendment?: { title: string; price: number; cost: number; days: number }; // approved baseline only, draft change instead of schedule/budget
};
export type ContractReceipt = {
  projectId: string;
  fileId: string;
  revision: number;
  now: string;
  phaseIds: string[];
  lineIds: string[];
  taskIds: string[];
  changeId?: string;
  agreementHash?: string;
  accepted?: { version: number; signed: string; proof: string };
};
export type ContractPreview = {
  revision: number;
  digest: string;
  warnings: string[];
  errors: string[];
  effects: string[];
  visible: boolean; // requires ack
  before: Portal | null;
  after: Portal | null;
  price: number;
};
export type ContractDraft = {
  id: string;
  projectId: string; // '' until new project created
  fileId: string;
  filename: string;
  hash: string;
  version: number;
  expires: number;
  original: Extraction;
  annexes?: { fileId: string; filename: string; hash: string; offset: number }[];
  previous?: string;
  data: ContractData;
  installments?: { name: string; amount: number; due: string; term: string }[];
  preview?: ContractPreview;
  receipt?: ContractReceipt;
};
