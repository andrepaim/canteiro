import { z } from "zod";
import {
  advances,
  cashForecast,
  financeAlerts,
  financialPosition,
  planningAlerts,
  progress,
  receivedQuantity,
  siteAlerts,
} from "../application/assistant/queries.ts";
import { brl, day } from "../domain/common.ts";
import type { Alert, Page } from "../domain/types.ts";
import { accounts, active } from "../finance/accounting.ts";
import { type RecordSource, relevant } from "../intelligence/insights.ts";
import { empty } from "../planning/model.ts";
import { inventory } from "../planning/resources.ts";
import { type Computation, type ComputeContext, type Computed, computation } from "./computationTypes.ts";
import { dueComputation } from "./dueComputation.ts";

const none = z.strictObject({});
const search = z.strictObject({ query: z.string().trim().min(1).max(1000).optional() });

function position({ scope: { p } }: ComputeContext): Computed {
  const s = financialPosition(p);
  const rows: Computed["rows"] = [];
  function money(title: string, field: string, value: number) {
    rows.push({ line: title + " · " + brl(value), facts: { [field + "Centavos"]: value } });
  }
  money("Valor contratado", "price", s.price);
  money("Recebido", "received", s.received);
  money("A receber", "receivable", s.receivable);
  money(s.costUnknown ? "Custos informados até agora" : "Custo estimado", "estimated", s.estimated);
  money("Comprometido", "committed", s.committed);
  money("Realizado", "actual", s.actual);
  money("Pago", "paid", s.paid);
  money("A pagar", "payable", s.payable);
  if (!s.costUnknown) {
    money("Custo final previsto", "forecastCost", s.forecastCost);
    money("Resta gastar", "remaining", s.remaining);
  }
  if (s.costUnknown || !s.price)
    rows.push({
      line: s.costUnknown
        ? "Custo previsto incompleto. Margem indisponível."
        : "Margem indefinida sem preço contratado.",
      facts: { marginPercent: null, costUnknown: !!s.costUnknown },
    });
  else
    rows.push({
      line: "Margem prevista · " + s.margin.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%",
      facts: { marginPercent: s.margin },
    });
  return { title: "Posição financeira", page: "finance", rows };
}

function materialRows({ sections, scope: { p }, reads }: ComputeContext): Computed["rows"] {
  const orders = sections.includes("orders"),
    quantities = sections.includes("materials");
  const rows: Computed["rows"] = [];
  for (const m of p.planning.materials) {
    if (!quantities && (!orders || !m.order)) continue;
    const name = reads.clean(m.name).slice(0, 240),
      unit = reads.clean(m.unit).slice(0, 40);
    const facts = { name, unit, quantity: m.quantity };
    const line = name + " · " + m.quantity.toLocaleString("pt-BR") + " " + unit;
    if (orders && m.order) {
      const received = receivedQuantity(m),
        expected = m.order.expected,
        remaining = inventory(m).remaining;
      rows.push({
        line:
          line +
          " · entrega prevista para " +
          day(expected) +
          ", recebido " +
          received.toLocaleString("pt-BR") +
          " " +
          unit,
        facts: { ...facts, received, expected, remaining },
      });
    } else
      rows.push({ line: line + (orders ? " · sem pedido" : ""), facts: orders ? { ...facts, ordered: false } : facts });
  }
  return rows;
}

function alerts({ scope: { p, w, today }, sections, reads }: ComputeContext): Computed {
  const items: Alert[] = [];
  // The owner builders can include other projects, owners and supplier names.
  // Remove those inputs, and evaluate only the authorized alert categories.
  const schedule = sections.includes("schedule"),
    costs = sections.includes("costs"),
    orders = sections.includes("orders");
  if (schedule || costs) {
    const planning = empty();
    if (schedule) {
      planning.tasks = p.planning.tasks;
      planning.phases = p.planning.phases;
    }
    if (costs) {
      planning.workers = p.planning.workers.map((worker) => ({ ...worker, name: "" }));
      planning.materials = p.planning.materials;
    }
    const project = { ...p, planning };
    const plan = planningAlerts(project, { ...w, projects: [project] }, today);
    // Resource alerts also include overdue orders, which can be enabled independently of prices.
    items.push(...plan.filter((a) => orders || a.page !== "materials" || a.tone !== "danger"));
  }
  if (orders && !costs && p.status !== "Entregue")
    for (const m of p.planning.materials)
      if (m.order && m.order.expected < today && inventory(m).remaining > 0)
        items.push({
          title: "Entrega atrasada · " + m.name,
          detail: "Prevista para " + day(m.order.expected),
          tone: "danger",
          page: "materials",
        });
  if (sections.includes("finance")) items.push(...financeAlerts(p, { ...w, projects: [p] }, today));
  const issues = sections.includes("issues"),
    warranties = sections.includes("warranties"),
    followups = sections.includes("followups");
  if (issues || warranties || followups)
    items.push(
      ...siteAlerts(
        {
          ...p,
          site: {
            ...p.site,
            issues: issues ? p.site.issues.map((i) => ({ ...i, owner: "" })) : [],
            warranties: warranties ? p.site.warranties.map((i) => ({ ...i, provider: "" })) : [],
          },
          inbox: { ...p.inbox, followups: followups ? p.inbox.followups?.map((f) => ({ ...f, owner: "" })) : [] },
        },
        today,
      ),
    );
  return {
    title: "Pontos de atenção · áreas autorizadas",
    page: items[0]?.page ?? "summary",
    rows: items.map((a) => {
      const title = reads.clean(a.title).slice(0, 240),
        detail = reads.clean(a.detail).slice(0, 240).trim().replace(/\s*·$/, "");
      return {
        page: a.page,
        line: [title, detail].filter(Boolean).join(" · "),
        facts: { title, detail, page: a.page, tone: a.tone },
      };
    }),
  };
}

// Never build records(project, today) and filter its matches afterwards. Raw
// counters, relevance and tie-breaking must all depend only on permitted rows.
function searchRecords(ctx: ComputeContext, args: z.output<typeof search>): Computed {
  const {
    scope: { p, today, goal },
    sections,
    reads,
  } = ctx;
  const list: RecordSource[] = [];
  function add(page: Page, title: string, text: string) {
    list.push({ page, title: reads.clean(title).slice(0, 200), text: reads.clean(text).slice(0, 420) });
  }
  if (sections.includes("finance")) {
    const s = financialPosition(p),
      f = cashForecast(p, today);
    add(
      "finance",
      "Financeiro",
      `Recebido ${brl(s.received)} · a receber ${brl(s.receivable)} · pago ${brl(s.paid)} · adiantado ${brl(s.advanced)} · em 30 dias entram ${brl(f.incoming)} e saem ${brl(f.outgoing)}.`,
    );
  }
  for (const area of ["messages", "saldo", "documents"] as const)
    if (sections.includes(area)) list.push(...reads.selectedSources(area));
  if (sections.includes("followups"))
    for (const f of p.inbox.followups ?? [])
      add("inbox", f.category + " · " + (f.done ? "Concluída" : "Aberta"), [f.title, day(f.due)].join(" · "));
  if (sections.includes("diary"))
    for (const note of p.site.notes.toReversed())
      add("diary", "Diário · " + day(note.day), [note.text, note.next].filter(Boolean).join(" · "));
  if (sections.includes("issues"))
    for (const issue of p.site.issues)
      add("handover", issue.title, issue.detail + " · " + (issue.resolved ? "Resolvida" : "Em aberto"));
  if (sections.includes("changes"))
    for (const change of p.finance.changes)
      add(
        "changes",
        `Alteração v${change.version} · ${change.status}`,
        `${change.title} · ${brl(change.price)} · ${change.days} dias`,
      );
  if (sections.includes("tasks"))
    for (const t of p.planning.tasks)
      add("plan", "Tarefa", `${t.name} · ${t.progress}% · ${day(t.start)} a ${day(t.end)}`);
  if (sections.includes("orders") || sections.includes("materials"))
    for (const row of materialRows(ctx)) add("materials", "Material", row.line);
  if (sections.includes("bills"))
    for (const bill of accounts(p))
      if (bill.open)
        add(
          "finance",
          "Conta em aberto",
          `${bill.name} · ${bill.direction === "in" ? "receber" : "pagar"} ${brl(bill.open)} · ${day(bill.due)}`,
        );
  if (sections.includes("payments"))
    for (const payment of active(p))
      add(
        "finance",
        "Baixa registrada · " + day(payment.day),
        (payment.direction === "in" ? "Entrada" : "Saída") + " · " + brl(payment.amount),
      );
  // References are local to this result. They cannot be resolved as write evidence.
  const rows = relevant(list, args.query ?? goal).map((index, rank) => {
    const { page, title, text } = list[index];
    return { page, line: title + " · " + text, facts: { ref: "S" + (rank + 1), page, title, text } };
  });
  return { title: "Pesquisa · registros autorizados", page: rows[0]?.facts.page ?? "assistant", rows };
}

export const queryComputations: Record<string, Computation> = {
  due: dueComputation,
  cashForecast: computation(none, ({ scope: { p, today } }) => {
    const { incoming, outgoing, net } = cashForecast(p, today);
    return {
      title: "Próximos 30 dias · inclui atrasos",
      page: "finance",
      rows: [
        { line: "Entradas previstas · " + brl(incoming), facts: { incomingCentavos: incoming } },
        { line: "Saídas previstas · " + brl(outgoing), facts: { outgoingCentavos: outgoing } },
        { line: "Variação de caixa · " + brl(net), facts: { netCentavos: net } },
      ],
    };
  }),
  financialPosition: computation(none, position),
  advances: computation(none, ({ scope: { p }, targets }) => {
    // targets is the authorized selection. Project names and IDs stay private.
    const { total, projects } = advances([p, ...targets]);
    const grouped = projects.length > 1;
    return {
      title: "Capital adiantado · " + (grouped ? "obras selecionadas" : "obra atual") + " · " + brl(total),
      page: grouped ? "portfolio" : "finance",
      summary: { totalCentavos: total, scope: grouped ? "selected" : "current" },
      rows: projects.map(({ advanced }, index) => ({
        line: (index ? "Obra selecionada " + index : "Obra atual") + " · " + brl(advanced),
        facts: { projectIndex: index, advancedCentavos: advanced },
      })),
    };
  }),
  progress: computation(none, ({ scope: { p }, sections, reads }) => {
    const total = sections.includes("schedule") ? progress(p) : undefined;
    return {
      title: total === undefined ? "Avanço das tarefas" : `Avanço físico de ${total}%`,
      page: "plan",
      summary: total === undefined ? {} : { progress: total },
      rows: sections.includes("tasks")
        ? p.planning.tasks.map((t) => {
            const name = reads.clean(t.name).slice(0, 240);
            return {
              line: `${name} · ${t.progress}% · até ${day(t.end)}`,
              facts: { name, progress: t.progress, end: t.end },
            };
          })
        : [],
    };
  }),
  materials: computation(none, (ctx) => ({
    title: ctx.sections.includes("materials") ? "Materiais da obra" : "Pedidos da obra",
    page: "materials",
    rows: materialRows(ctx),
  })),
  alerts: computation(none, alerts),
  searchRecords: computation(search, searchRecords),
};
