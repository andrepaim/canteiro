import { afterEach, expect, it, vi } from "vitest";
import { records, relevant } from "../src/intelligence/insights.ts";
import { answer, estimate, localDraft } from "../src/intelligence/local.ts";
import { apply } from "../src/intelligence/model.ts";
import { fixture } from "./fixture.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

function offline() {
  return vi.spyOn(globalThis, "fetch").mockImplementation(() => {
    throw Error("Unexpected network access");
  });
}

it("answers every owner shortcut and material question locally without sending or changing data", () => {
  const network = offline();
  const { project, workspace, today } = fixture(true);
  const before = structuredClone(workspace);
  const cases = [
    ["O que vence até sexta?", "schedule", "Até 24/04/2026 • inclui atrasos", "Pedreiro · a pagar R$ 10.710,00"],
    ["Quanto a empresa adiantou?", "finance", "Capital adiantado • R$ 2.600,00", "Reforma em Pinheiros · R$ 2.600,00"],
    ["Quanto falta gastar e receber?", "finance", "Posição financeira", "resta gastar R$ 54.078,00"],
    ["Como fica o caixa em 30 dias?", "finance", "Próximos 30 dias", "Variação de caixa de R$ 4.813,42"],
    ["O que merece atenção?", "materials", "Pontos de atenção", "Entrega atrasada · Porcelanato acetinado"],
    ["Qual o avanço?", "plan", "Avanço físico de 42%", "Testar estanqueidade da rede · 50%"],
    ["E os pedidos?", "materials", "Materiais da obra", "Argamassa AC III · 120 saco"],
  ];
  for (const [question, page, title, item] of cases) {
    const result = answer(question, project, workspace, today);
    expect(result.page).toBe(page);
    expect(result.title.replaceAll("\u00a0", " ")).toBe(title);
    expect(result.lines.join("\n").replaceAll("\u00a0", " ")).toContain(item);
  }
  expect(workspace).toEqual(before);
  expect(network).not.toHaveBeenCalled();
});

it("keeps unrecognized questions and local evidence search private", () => {
  const network = offline();
  const { project, workspace, today } = fixture(true);
  expect(answer("Vai chover?", project, workspace, today)).toMatchObject({
    title: "Não identifiquei o assunto",
    page: "summary",
  });
  const sources = records(project, today);
  const [index] = relevant(sources, "tubulações");
  expect(sources[index]).toMatchObject({ page: "diary", text: expect.stringContaining("tubulações") });
  expect(relevant(sources, "semcoincidencia")).toEqual([]);
  expect(network).not.toHaveBeenCalled();
});

it("includes overdue open items and excludes future or settled items on Friday", () => {
  const { project: p, workspace } = fixture();
  const friday = "2026-09-04";
  const task = {
    phaseId: "f",
    serviceId: "",
    roomId: "",
    workerId: "",
    start: "2026-08-30",
    dependencies: [],
    progress: 75,
  };
  p.planning.tasks.push(
    { ...task, id: "1", name: "Inspeção", end: "2026-09-03" },
    { ...task, id: "2", name: "Limpeza", end: friday, progress: 100 },
    { ...task, id: "3", name: "Vistoria", end: "2026-09-05" },
    { ...task, id: "4", name: "Preparo", end: "2026-09-01" },
  );
  const bill = {
    party: "Loja",
    phaseId: "",
    due: friday,
    fileId: "",
    amount: 130000,
    incurred: true,
    reimbursable: false,
  };
  p.finance.bills.push(
    { ...bill, id: "a", name: "Material" },
    { ...bill, id: "b", name: "Frete" },
    { ...bill, id: "c", name: "Ferramentas", due: "2026-09-05" },
  );
  const payment = {
    direction: "out" as const,
    day: "2026-09-01",
    created: "2026-09-01T12:00:00Z",
    party: "Loja",
    memo: "",
    sourceId: "",
    fileId: "",
  };
  p.finance.payments.push(
    { ...payment, id: "p1", targetId: "cost:a", amount: 5000 },
    { ...payment, id: "p2", targetId: "cost:b", amount: 130000 },
  );
  for (const today of ["2026-09-02", friday]) {
    const result = answer("O que vence até sexta?", p, workspace, today);
    expect(result.title).toBe("Até 04/09/2026 • inclui atrasos");
    expect(result.lines.map((line) => line.replaceAll("\u00a0", " "))).toEqual([
      "01/09/2026 · Preparo (75%)",
      "03/09/2026 · Inspeção (75%)",
      "04/09/2026 · Material · a pagar R$ 1.250,00",
    ]);
  }
});

it("handles weekend and month boundaries without treating an unknown cost as zero", () => {
  const { project, workspace } = fixture();
  const ask = (q: string) => answer(q, project, workspace, "2026-08-29");
  expect(ask("Até sexta?").title).toBe("Até 04/09/2026 • inclui atrasos");
  expect(ask("Até amanhã?").title).toBe("Até 30/08/2026 • inclui atrasos");
  expect(ask("Qual a margem?").lines).toContain("Margem indefinida sem preço contratado.");
  project.finance.lines.push({
    id: "line",
    name: "Projeto",
    mode: "fixed",
    quantity: 1,
    unit: "un",
    unitPrice: 99900,
    unitCost: 0,
    costUnknown: true,
    rate: 0,
    costId: "",
    phaseId: "",
    source: "",
  });
  const lines = ask("Qual a margem?").lines;
  expect(lines).toContain("Custo previsto incompleto.");
  expect(lines).toContain("Margem indisponível até informar os custos.");
  expect(lines.join(" ")).not.toMatch(/%|resta gastar/);
});

it("prepares a local estimate and applies the reviewed draft only on confirmation", () => {
  const network = offline();
  const ctx = fixture();
  const before = structuredClone(ctx.workspace);
  const description = "Pintar 12 m² da sala";
  const draft = localDraft(description);
  expect(estimate(draft.plan)).toBe(61900);
  // Round each unit before multiplying. 12 m² at 450 centavos + 25% comes to 12 × 563.
  expect(estimate(draft.plan, 25)).toBe(77381);
  const input = { ...draft, description, method: "Regras locais", markup: 25 };
  expect(() => apply(ctx, "ai.plan", { ...input, validated: false })).toThrow();
  expect(ctx.workspace).toEqual(before);
  apply(ctx, "ai.plan", { ...input, validated: true });
  expect(ctx.project.planning.phases.map((row) => row.name)).toEqual(["Preparação • sala", "Pintura", "Entrega"]);
  expect(ctx.project.inbox.briefs).toHaveLength(1);
  expect(ctx.project.finance.payments).toEqual([]);
  expect(network).not.toHaveBeenCalled();
});
