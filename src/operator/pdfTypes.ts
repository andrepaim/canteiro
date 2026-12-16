export type ContractPage = {
  page: number;
  text: string;
  method: "text" | "ocr" | "manual";
};
export type ExtractedPhase = {
  name: string;
  start: string;
  end: string;
  price: number | null;
  items?: { name: string; price: number; cost: number | null }[];
  ceiling?: number | null;
  tasks?: { name: string; start: string; end: string; dependencies: string[] }[];
  page: number;
  excerpt: string;
};
export type Extraction = {
  pageCount: number;
  pages: ContractPage[];
  phases: ExtractedPhase[];
  total: number | null;
  terms: { text: string; page: number }[];
  warnings: string[];
  fields?: {
    field: "client" | "address" | "start" | "end" | "total" | "price" | "task" | "item" | "ceiling";
    page: number;
    excerpt: string;
  }[];
  client?: string;
  address?: string;
  start?: string;
  end?: string;
};
