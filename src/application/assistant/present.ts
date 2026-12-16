import { brl, day } from "../../domain/common.ts";
import type { Page } from "../../domain/types.ts";
import type { Facts } from "./owner.ts";

export interface Answer {
  title: string;
  lines: string[];
  page: Page;
}
export function present(facts: Facts): Answer {
  switch (facts.operation) {
    case "due":
      return {
        title: `Até ${day(facts.through)} • inclui atrasos`,
        lines: [
          ...facts.tasks.map((t) => `${day(t.end)} · ${t.name} (${t.progress}%)${t.owner ? ` · ${t.owner}` : ""}`),
          ...facts.bills.map(
            (c) => `${day(c.due)} · ${c.name}${c.direction === "in" ? " · a receber " : " · a pagar "}${brl(c.open)}`,
          ),
          ...(!facts.tasks.length && !facts.bills.length
            ? ["Nenhuma tarefa aberta ou conta aberta com essa data limite."]
            : []),
        ],
        page: "schedule",
      };
    case "cashForecast":
      return {
        title: "Próximos 30 dias",
        lines: [
          `Entradas previstas de ${brl(facts.incoming)}`,
          `Saídas previstas de ${brl(facts.outgoing)}`,
          `Variação de caixa de ${brl(facts.net)}`,
        ],
        page: "finance",
      };
    case "advances":
      return {
        title: `Capital adiantado • ${brl(facts.total)}`,
        lines: facts.projects.map((job) => `${job.name} · ${brl(job.advanced)}`),
        page: facts.projects.length > 1 ? "portfolio" : "finance",
      };
    case "financialPosition": {
      const { totals } = facts;
      return {
        title: "Posição financeira",
        lines: [
          "Valor contratado de " +
            brl(totals.price) +
            " · recebido " +
            brl(totals.received) +
            " · a receber " +
            brl(totals.receivable),
          (totals.costUnknown ? "Custos informados até agora " : "Custo estimado de ") +
            brl(totals.estimated) +
            " · comprometido " +
            brl(totals.committed) +
            " · realizado " +
            brl(totals.actual),
          totals.costUnknown
            ? "Custo previsto incompleto."
            : `Custo final previsto de ${brl(totals.forecastCost)} · resta gastar ${brl(totals.remaining)}`,
          `Pago ${brl(totals.paid)} · a pagar ${brl(totals.payable)}`,
          totals.costUnknown
            ? "Margem indisponível até informar os custos."
            : totals.price
              ? `Margem prevista de ${totals.margin.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`
              : "Margem indefinida sem preço contratado.",
        ],
        page: "finance",
      };
    }
    case "alerts":
      return {
        title: "Pontos de atenção",
        lines: facts.alerts.length
          ? facts.alerts.map((a) => `${a.title} · ${a.detail}`)
          : ["Sem alertas de execução, entrega ou finanças."],
        page: facts.alerts[0]?.page ?? "summary",
      };
    case "materials":
      return {
        title: "Materiais da obra",
        lines: facts.materials.length
          ? facts.materials.map(
              (m) =>
                `${m.name} · ${m.quantity.toLocaleString("pt-BR")} ${m.unit} · ${m.expected !== undefined ? `entrega prevista para ${day(m.expected)}, recebido ${m.received.toLocaleString("pt-BR")} ${m.unit}` : "sem pedido"}`,
            )
          : ["Nenhum material cadastrado."],
        page: "materials",
      };
    case "progress":
      return {
        title: `Avanço físico de ${facts.progress}%`,
        lines: facts.tasks.map(
          (t) => `${t.name} · ${t.progress}% · ${t.owner || "Sem responsável"} · até ${day(t.end)}`,
        ),
        page: "plan",
      };
    case "unknown":
      return {
        title: "Não identifiquei o assunto",
        lines: [
          "Pergunte sobre prazos, avanço, alertas, adiantamentos, custos, recebimentos, margem ou previsão de caixa.",
        ],
        page: "summary",
      };
  }
}
