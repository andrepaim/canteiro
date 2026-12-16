import type { Capability } from "./registry.ts";

type Sections = Record<string, string[]>;
const simple = (...areas: string[]): Sections => Object.fromEntries(areas.map((k) => [k, [k + ".read"]]));
function grant(
  operation: string,
  label: string,
  requires: string[] = [],
  sections?: Sections,
  scheduled = false,
): Capability {
  return {
    key: "assistant." + operation + ".read",
    page: "assistant",
    label,
    level: "read",
    requires,
    calculation: { operation, sections },
    description: "Permite ao operador calcular uma resposta com os dados autorizados. Não altera a obra.",
    fields: scheduled ? ["scheduled", "expires", "startTime", "endTime"] : ["expires", "startTime", "endTime"],
  };
}
export const calculationGrants: Capability[] = [
  grant("due", "Calcular prazos", [], simple("tasks", "bills"), true),
  grant("cashForecast", "Calcular fluxo de caixa", ["finance.read"], undefined, true),
  grant("financialPosition", "Calcular posição financeira", ["finance.read"], undefined, true),
  grant("advances", "Calcular capital adiantado", ["finance.read"]),
  grant("progress", "Calcular avanço físico", [], simple("schedule", "tasks"), true),
  grant("materials", "Calcular materiais e recebimentos", [], simple("materials", "orders"), true),
  grant(
    "alerts",
    "Identificar pontos de atenção",
    [],
    {
      ...simple("orders", "issues", "warranties", "followups"),
      schedule: ["tasks.read", "schedule.read"],
      finance: ["finance.read", "bills.read", "budget.read", "changes.read"],
      costs: ["finance.read", "workers.read", "materials.read", "orders.read"],
    },
    true,
  ),
  grant(
    "searchRecords",
    "Pesquisar registros autorizados",
    [],
    simple(
      "tasks",
      "messages",
      "saldo",
      "documents",
      "diary",
      "issues",
      "followups",
      "changes",
      "materials",
      "orders",
      "bills",
      "payments",
      "finance",
    ),
    true,
  ),
  grant("draftPlan", "Preparar plano local"),
  grant("estimatePlan", "Estimar plano local"),
  grant("delayPreview", "Simular atraso de tarefa", ["schedule.read", "tasks.read"]),
  grant("diaryPreview", "Preparar prévia do diário", ["workers.read", "materials.read", "tasks.read", "inbox.read"]),
  grant("weeklyReport", "Resumir semana do cliente", ["reports.read"]),
  grant("scopePreview", "Comparar escopo de tarefas", ["tasks.read"]),
  grant("enquiryPreview", "Preparar pedido de orçamento"),
  grant("similarProjects", "Pesquisar obras semelhantes", ["portfolio.read"]),
  grant("priceComparison", "Comparar preços entre obras", [
    "portfolio.read",
    "materials.read",
    "orders.read",
    "quotes.read",
    "budget.read",
  ]),
  grant("scheduleBenchmark", "Comparar prazos entre obras", [
    "portfolio.read",
    "schedule.read",
    "handover.read",
    "budget.read",
  ]),
];
