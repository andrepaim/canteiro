const weekdays = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];
export const throughOptions = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "today",
  "tomorrow",
  "week",
] as const;
export type Through = (typeof throughOptions)[number];

export type Intent =
  | { operation: "due"; through: Through }
  | { operation: "cashForecast" }
  | { operation: "advances"; scope: "project" | "company" }
  | { operation: "financialPosition" }
  | { operation: "alerts" }
  | { operation: "materials" }
  | { operation: "progress" }
  | { operation: "unknown" };

// The text on a button is never parsed to choose its calculation.
export const shortcuts = [
  { label: "O que vence até sexta?", intent: { operation: "due", through: "friday" } },
  { label: "Quanto a empresa adiantou?", intent: { operation: "advances", scope: "company" } },
  { label: "Quanto falta gastar e receber?", intent: { operation: "financialPosition" } },
  { label: "Como fica o caixa em 30 dias?", intent: { operation: "cashForecast" } },
  { label: "O que merece atenção?", intent: { operation: "alerts" } },
  { label: "Qual o avanço?", intent: { operation: "progress" } },
] as const satisfies readonly { label: string; intent: Intent }[];

export function normalized(text: string) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

// Preserve the precedence of the original Portuguese question recognizer.
export function identify(question: string): Intent {
  const query = normalized(question);
  const period = weekdays.findIndex((name) => query.includes(name));
  if (period >= 0) return { operation: "due", through: throughOptions[period] };
  if (/hoje|amanha|semana|venc|prazo|atras/.test(query) && !/30 dias/.test(query))
    return {
      operation: "due",
      through: query.includes("amanha") ? "tomorrow" : query.includes("semana") ? "week" : "today",
    };
  if (/30 dias|\bmes\b|fluxo|caixa|previs/.test(query)) return { operation: "cashForecast" };
  if (/adiant|bancou|bancamos|bolso|financiou|capital|reembols/.test(query))
    return { operation: "advances", scope: /empresa|negocio|todas|total/.test(query) ? "company" : "project" };
  if (
    /gast|receb|falta|pag[ao]|paguei|entrou|saiu|custo|saldo|cobra|despes|margem|lucro|orcamento|preco|financeir/.test(
      query,
    )
  )
    return { operation: "financialPosition" };
  if (/pend|risco|alerta|problem|atencao|decis/.test(query)) return { operation: "alerts" };
  if (/pedido|materia|entrega/.test(query)) return { operation: "materials" };
  if (/tarefa|andamento|avanc|feito|progresso|etapa|como esta|equipe/.test(query)) return { operation: "progress" };
  return { operation: "unknown" };
}
