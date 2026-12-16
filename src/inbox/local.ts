import { brl, day, shift } from "../domain/common.ts";
import type { BriefPlan, Page, Project, Workspace } from "../domain/types.ts";
import * as finance from "../finance/model.ts";
import * as planning from "../planning/model.ts";
import { alerts as siteAlerts } from "../site/model.ts";
import type { Draft } from "./schema.ts";

export function normalized(text: string) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

export function estimate(plan: BriefPlan, markup = 0) {
  const adjusted = (v: number) => Math.round((v * (100 + markup)) / 100);
  return (
    plan.materials.reduce(
      (sum, m) => sum + Math.round((Math.round(m.quantity * 1000) * adjusted(m.unitCost)) / 1000),
      0,
    ) + plan.workers.reduce((sum, w) => sum + w.days * adjusted(w.dailyRate), 0)
  );
}

export function localDraft(description: string): Draft {
  const text = normalized(description);
  const match = text.match(/(\d+(?:[.,]\d+)?)\s*(?:m²|m2|metros? quadrados?)/);
  const area = match ? Number(match[1].replace(",", ".")) : 20;
  if (!Number.isFinite(area) || area <= 0 || area > 10000)
    throw Error("Para o cálculo local use uma área entre 0 e 10.000 m².");
  const plan: BriefPlan = { phases: [], workers: [], materials: [] };
  const add = (
    name: string,
    days: number,
    tasks: string[],
    role: string,
    rate: number,
    material: string,
    unit: string,
    quantity: number,
    unitCost: number,
  ) => {
    plan.phases.push({ name, days, tasks });
    plan.workers.push({ name: role, days, dailyRate: rate });
    plan.materials.push({ name: material, unit, quantity, unitCost });
  };
  const room = text.match(/cozinha|banheiro|lavabo|quarto|sala|varanda|lavanderia/)?.[0];
  const first = room ? `Preparação • ${room}` : "Preparação";
  add(
    first,
    1,
    ["Conferir medidas e escopo", "Proteger áreas de circulação"],
    "Ajudante",
    18000,
    "Lona de proteção",
    "m²",
    Math.ceil(area),
    450,
  );
  if (/demol|retira|remov|quebrar|troca/.test(text))
    add(
      "Remoção",
      Math.ceil(area / 12),
      ["Retirar acabamentos existentes", "Separar e retirar entulho"],
      "Pedreiro",
      28000,
      "Saco para entulho",
      "un",
      Math.ceil(area * 2),
      320,
    );
  if (/hidraul|tubula|encan|pia\b|chuveir|torneir/.test(text))
    add(
      "Hidráulica",
      2,
      ["Conferir pontos hidráulicos", "Instalar e testar conexões"],
      "Encanador",
      33000,
      "Conexões hidráulicas",
      "kit",
      1,
      18500,
    );
  if (/eletric|tomada|luz|ilumina|fiacao/.test(text))
    add(
      "Elétrica",
      2,
      ["Definir pontos elétricos", "Instalar e testar os pontos"],
      "Eletricista",
      35000,
      "Tomada com espelho",
      "un",
      Number(text.match(/(\d{1,3})\s*tomadas?/)?.[1]) || 4,
      2700,
    );
  const floor = /porcelanato|revest|piso|azulej|ceramic/.test(text);
  if (floor)
    add(
      "Revestimento",
      Math.ceil(area / 7),
      ["Preparar a base", "Assentar e rejuntar"],
      "Azulejista",
      31000,
      text.includes("porcelanato") ? "Porcelanato" : "Revestimento cerâmico",
      "m²",
      Math.ceil(area * 1.1 - 1e-9),
      7900,
    );
  const paint = /pint|tinta|massa corrida/.test(text);
  if (paint)
    add(
      "Pintura",
      Math.ceil(area / 15),
      ["Corrigir e lixar a superfície", "Aplicar duas demãos"],
      "Pintor",
      26000,
      "Tinta acrílica 3,6 L",
      "lata",
      Math.ceil(area / 18),
      12500,
    );
  const generic = plan.phases.length === 1;
  if (generic)
    add(
      "Execução",
      Math.ceil(area / 8),
      [description.trim().slice(0, 160), "Conferir acabamento"],
      "Oficial",
      28000,
      "Insumos a especificar",
      "lote",
      1,
      0,
    );
  plan.phases.push({ name: "Entrega", days: 1, tasks: ["Fazer limpeza final", "Vistoriar com o cliente"] });
  return {
    plan,
    assumptions: [
      (match ? "Primeira área informada" : "Sem medida, usei uma área provisória") +
        " de " +
        area.toLocaleString("pt-BR") +
        " m² para cada superfície. Etapas em sequência, sem considerar folgas.",
      "Preços e produtividades ilustrativos. Uma pessoa por função. Frete, impostos e limpeza final sem custo adicional previsto.",
      ...(floor ? ["Revestimento com 10% de sobra, arredondado para cima."] : []),
      ...(paint ? ["Uma lata para cada 18 m² de pintura em duas demãos."] : []),
    ],
    questions: [
      ...(generic ? ["Quais serviços e insumos formam o escopo?"] : []),
      "Quais as medidas de cada superfície e o padrão de acabamento?",
      "Quem fornece os materiais e quais os valores cotados?",
      "Há restrições de horário, prazo de entrega ou necessidade de projeto técnico?",
    ],
  };
}

export interface Answer {
  title: string;
  lines: string[];
  page: Page;
}
const weekdays = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];
export function answer(question: string, p: Project, workspace: Workspace, today: string): Answer {
  const query = normalized(question);
  const totals = finance.summary(p);
  const period = weekdays.findIndex((name) => query.includes(name));
  if (period >= 0 || (/hoje|amanha|semana|venc|prazo|atras/.test(query) && !/30 dias/.test(query))) {
    const end =
      period >= 0
        ? shift(today, (period - new Date(`${today}T12:00:00Z`).getUTCDay() + 7) % 7)
        : shift(today, query.includes("amanha") ? 1 : query.includes("semana") ? 6 : 0);
    const due = planning
      .tasks(p)
      .filter((t) => t.progress < 100 && t.end <= end)
      .sort((a, b) => a.end.localeCompare(b.end));
    const costs = finance.accounts(p).filter((c) => c.due && c.due <= end && c.open);
    return {
      title: `Até ${day(end)} • inclui atrasos`,
      lines: [
        ...due.map((t) => `${day(t.end)} · ${t.name} (${t.progress}%)${t.owner ? ` · ${t.owner}` : ""}`),
        ...costs.map(
          (c) => `${day(c.due)} · ${c.name}${c.direction === "in" ? " · a receber " : " · a pagar "}${brl(c.open)}`,
        ),
        ...(!due.length && !costs.length ? ["Nenhuma tarefa aberta ou conta aberta com essa data limite."] : []),
      ],
      page: "schedule",
    };
  }
  if (/30 dias|\bmes\b|fluxo|caixa|previs/.test(query)) {
    const f = finance.forecast(p, today, 30);
    return {
      title: "Próximos 30 dias",
      lines: [
        `Entradas previstas de ${brl(f.incoming)}`,
        `Saídas previstas de ${brl(f.outgoing)}`,
        `Variação de caixa de ${brl(f.incoming - f.outgoing)}`,
      ],
      page: "finance",
    };
  }
  if (/adiant|bancou|bancamos|bolso|financiou|capital|reembols/.test(query)) {
    const projects = /empresa|negocio|todas|total/.test(query) ? workspace.projects : [p];
    return {
      title: `Capital adiantado • ${brl(projects.reduce((sum, job) => sum + finance.summary(job).advanced, 0))}`,
      lines: projects.map((job) => `${job.name} · ${brl(finance.summary(job).advanced)}`),
      page: projects.length > 1 ? "portfolio" : "finance",
    };
  }
  if (
    /gast|receb|falta|pag[ao]|paguei|entrou|saiu|custo|saldo|cobra|despes|margem|lucro|orcamento|preco|financeir/.test(
      query,
    )
  )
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
  if (/pend|risco|alerta|problem|atencao|decis/.test(query)) {
    const alerts = [
      ...planning.alerts(p, workspace, today),
      ...finance.alerts(p, workspace, today),
      ...siteAlerts(p, today),
    ];
    return {
      title: "Pontos de atenção",
      lines: alerts.length
        ? alerts.map((a) => `${a.title} · ${a.detail}`)
        : ["Sem alertas de execução, entrega ou finanças."],
      page: alerts[0]?.page ?? "summary",
    };
  }
  if (/pedido|materia|entrega/.test(query)) {
    const orders = planning.materials(p);
    return {
      title: "Materiais da obra",
      lines: orders.length
        ? orders.map((m) => {
            const received =
              m.movements.reduce(
                (total, event) => total + (event.kind === "Recebimento" ? Math.round(event.quantity * 1000) : 0),
                0,
              ) / 1000;
            return `${m.name} · ${m.quantity.toLocaleString("pt-BR")} ${m.unit} · ${m.order ? `entrega prevista para ${day(m.order.expected)}, recebido ${received.toLocaleString("pt-BR")} ${m.unit}` : "sem pedido"}`;
          })
        : ["Nenhum material cadastrado."],
      page: "materials",
    };
  }
  if (/tarefa|andamento|avanc|feito|progresso|etapa|como esta|equipe/.test(query)) {
    return {
      title: `Avanço físico de ${planning.progress(p)}%`,
      lines: planning
        .tasks(p)
        .map((t) => `${t.name} · ${t.progress}% · ${t.owner || "Sem responsável"} · até ${day(t.end)}`),
      page: "plan",
    };
  }
  return {
    title: "Não identifiquei o assunto",
    lines: [
      "Pergunte sobre prazos, avanço, alertas, adiantamentos, custos, recebimentos, margem ou previsão de caixa.",
    ],
    page: "summary",
  };
}
