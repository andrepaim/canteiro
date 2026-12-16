import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { extractContract, localContract } from "../src/operator/extract.ts";

const contract = readFileSync(new URL("../e2e/fixtures/contract.pdf", import.meta.url));
const scan = readFileSync(new URL("../e2e/fixtures/contract-scan.pdf", import.meta.url));

it("reads the original Portuguese contract including overlapping dates, gaps and cited amounts", async () => {
  const onProgress = vi.fn();
  const data = await extractContract(contract, { onProgress });
  expect(onProgress.mock.calls).toEqual([
    [1, 3],
    [2, 3],
    [3, 3],
  ]);
  expect(data).toMatchObject({
    warnings: [],
    pageCount: 3,
    total: 8000000,
    start: "2026-09-01",
    end: "2026-09-30",
    phases: [
      { name: "Demolição", start: "2026-09-01", end: "2026-09-05", price: 1200000, page: 2 },
      { name: "Instalações", start: "2026-09-04", end: "2026-09-18", price: 2850000, page: 2 },
      { name: "Acabamento", start: "2026-09-21", end: "2026-09-30", price: 3950000, page: 2 },
    ],
  });
  expect(data.terms).toContainEqual({ page: 3, text: "Sinal de 20% com vencimento em 01/09/2026." });
  for (const phase of data.phases) expect(data.pages[1].text).toContain(phase.excerpt);
});

it("uses only selected pages, flags missing context and supports manual entry", async () => {
  const data = await extractContract(contract, { pages: [2] });
  expect(data.warnings.join(" ")).toMatch(/parcial/);
  expect(data.pages).toHaveLength(1);
  expect(data).not.toHaveProperty("start");
  expect(data.terms).toEqual([]);
  const manual = await extractContract(contract, { manual: true, pages: [1] });
  expect(manual.pages).toEqual([{ page: 1, method: "manual", text: "" }]);
  expect(manual.total).toBeNull();
  expect(manual.phases).toHaveLength(0);
});

it("detects a rotated image-only PDF and reads it locally with OCR only on request", async () => {
  const blank = await extractContract(scan);
  expect(blank.warnings.join(" ")).toContain("sem texto");
  const ocr = await extractContract(scan, { ocr: true });
  expect(ocr.pages[0].method).toBe("ocr");
  expect(ocr.pages[0].text).toContain("Pintura");
  expect(ocr.warnings.join(" ")).toMatch(/OCR/);
});

it("rejects malformed PDFs, excessive size, invalid selections and cancellation", async () => {
  const encrypted = readFileSync(new URL("../e2e/fixtures/contract-protected.pdf", import.meta.url));
  await expect(extractContract(encrypted)).rejects.toThrow(/protegido/);
  await expect(extractContract(Buffer.from("%PDF-1.5\ninvalid\n%%EOF"))).rejects.toThrow(/PDF/);
  await expect(extractContract(Buffer.alloc(12 * 1024 * 1024 + 1))).rejects.toThrow(/12 MB/);
  for (const pages of [[], [0], [1, 1], [4], [1.5]])
    await expect(extractContract(contract, { pages })).rejects.toThrow(/páginas/);
  const controller = new AbortController();
  const ai = { plan: vi.fn(), model: "fixture" };
  await expect(
    extractContract(contract, { signal: controller.signal, ai, consent: true, onProgress: () => controller.abort() }),
  ).rejects.toThrow();
  expect(ai.plan).not.toHaveBeenCalled();
});

function parse(text: string) {
  return localContract([{ text, page: 1, method: "text" }], 1);
}

it("keeps uncertain values unresolved and flags conflicting clauses and adjustments", () => {
  const parsed = parse(
    "Contratante: Lar Fictício\nEndereço da obra: Rua 2\nEtapa Início Fim Preço\nSondagem\n29/02/2024 01/03/2024\nR$ 12.344,55\nEtapa Início Fim Preço\nPisos 31/02/2026 04/03/2026 USD 123,45\nCusto 01/03/2026 02/03/2026 R$ 60,00\nA partir da ordem de serviço, 20 dias úteis\nDesconto R$ 30,00\nSubtotal R$ 90,00\nTotal R$ 12.250,00\nTotal R$ 12.251,00",
  );
  expect(parsed.client).toBe("Lar Fictício");
  expect(parsed.address).toBe("Rua 2");
  expect(parsed.phases).toMatchObject([
    { name: "Sondagem", start: "2024-02-29", price: 1234455 },
    { name: "Pisos", start: "", price: null },
    { name: "Custo", price: null },
  ]);
  expect(parsed.warnings.join(" ")).toMatch(/inválido/);
  expect(parsed.warnings.join(" ")).toMatch(/ajuste/);
  expect(parsed.warnings.join(" ")).toMatch(/divergentes/);
  expect(parsed.terms[0].text).toContain("dias úteis");
  expect(parsed.total).toBeNull();
});

const completed = (data: unknown) => ({
  status: "completed",
  output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(data) }] }],
});
const phase = {
  name: "Demolição",
  start: "01/09/2026",
  end: "05/09/2026",
  price: "12.000,00",
  page: 2,
  excerpt: "Demolição 01/09/2026 05/09/2026 R$ 12.000,00",
};

it("requires consent and sends only selected text without tools, file bytes or hidden pages", async () => {
  const ai = {
    model: "fixture",
    plan: vi.fn(async (_body: string) => completed({ phases: [phase], total: null, terms: [] })),
  };
  await expect(extractContract(contract, { ai })).rejects.toThrow(/Autorize/);
  await expect(extractContract(contract, { ai, manual: true, consent: true })).rejects.toThrow(/Autorize/);
  expect(ai.plan).not.toHaveBeenCalled();
  const selected = await extractContract(contract, { ai, consent: true, pages: [2] });
  expect(selected.phases).toHaveLength(3);
  expect(ai.plan).toHaveBeenCalledOnce();
  const body = JSON.parse(ai.plan.mock.calls[0][0]);
  expect(body.store).toBe(false);
  expect(body.max_output_tokens).toBe(6000);
  expect(body).not.toHaveProperty("tools");
  expect(body.text.format.strict).toBe(true);
  const pages = JSON.parse(body.input[0].content[0].text);
  expect(pages).toEqual([{ page: 2, text: selected.pages[0].text }]);
});

it("discards truncated responses, invented citations and partial numeric matches", async () => {
  for (const output of [
    { status: "incomplete" },
    completed({ phases: [], total: null, terms: [], command: "finance.approve" }),
    ...[
      { ...phase, excerpt: "Outra etapa" },
      { ...phase, page: 3 },
      { ...phase, price: "2.000,00" },
      { ...phase, start: "31/03/2026" },
    ].map((row) => completed({ phases: [row], total: null, terms: [] })),
  ]) {
    const ai = { model: "fixture", plan: async () => output };
    await expect(extractContract(contract, { ai, consent: true, pages: [2] })).rejects.toThrow(/verificar/);
  }
});

it("keeps a price continuation attached to the original row across adjacent pages only", () => {
  const header = "Etapa Início Fim Preço";
  const p1 = { page: 1, text: `${header}\nPintura 01/02/2026 12/02/2026`, method: "text" as const };
  const p2 = { page: 2, text: `${header}\nR$ 1.234,56\nTotal R$ 1.234,56`, method: "text" as const };
  const merged = localContract([p1, p2], 2);
  expect(merged.phases[0].price).toBe(123456);
  expect(merged.fields).toContainEqual({ page: 2, field: "price", excerpt: "R$ 1.234,56" });
  const gap = localContract([p1, { ...p2, page: 3 }], 3);
  expect(gap.phases[0].price).toBeNull();
});

it("imports only explicit tasks in the phase window and references earlier, unambiguous dependencies", () => {
  const result = parse(
    "Acabamento 21/09/2026 30/09/2026 R$ 1.000,00\nTarefa: Lixar teto 21/09/2026 21/09/2026\nTarefa: Pintar teto 22/09/2026 24/09/2026 Depende de: Lixar teto\nTarefa: Limpeza 25/09/2026 29/09/2026 Depende de: ausente",
  );
  expect(result.phases).toHaveLength(1);
  expect(result.phases[0].tasks).toEqual([
    { name: "Lixar teto", start: "2026-09-21", end: "2026-09-21", dependencies: [] },
    { name: "Pintar teto", start: "2026-09-22", end: "2026-09-24", dependencies: ["Lixar teto"] },
  ]);
  expect(result.fields?.filter((f) => f.field === "task")).toHaveLength(3);
  expect(result.warnings.join(" ")).toMatch(/dependências/);
});

it("separates fixed line prices, unknown costs and explicit ceilings without double-counting", () => {
  const data = parse(
    "Etapa: Pintura 01/02/2026 09/02/2026 R$ 3.000,00\nTeto de custo: R$ 2.400,00\nItem: Tintas | R$ 1.200,00 | Custo: R$ 900,00\nItem 2 - Trabalho R$ 1.800,00\nTotal R$ 3.000,00",
  );
  expect(data.phases[0]).toMatchObject({
    name: "Pintura",
    price: 300000,
    ceiling: 240000,
    items: [
      { name: "Tintas", price: 120000, cost: 90000 },
      { name: "Trabalho", price: 180000, cost: null },
    ],
  });
  expect(data.total).toBe(300000);
  expect(data.warnings).toEqual([]);
  const inconsistent = parse(
    "Pintura 01/02/2026 09/02/2026 R$ 1.000,00\nTeto de custo: R$ 400,00\nItem: Tintas | R$ 700,00 | Custo: R$ 500,00",
  );
  expect(inconsistent.warnings.join(" ")).toMatch(/soma/);
  expect(inconsistent.warnings.join(" ")).toMatch(/teto/);
});
