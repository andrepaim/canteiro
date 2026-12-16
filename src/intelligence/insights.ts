import { brl, day, shift } from "../domain/common.ts";
import type { Portal } from "../domain/portal.ts";
import type { Page, Project, Workspace } from "../domain/types.ts";
import { accounts, active, summary } from "../finance/accounting.ts";
import { baseline, extension } from "../finance/contracts.ts";
import { forecast, historical } from "../finance/insights.ts";
import { inventory } from "../planning/resources.ts";
import { normalized } from "../planning/rules.ts";

export type RecordSource = { title: string; text: string; page: Page; file?: string };
export function records(p: Project, today: string): RecordSource[] {
  const s = summary(p),
    f = forecast(p, today, 30);
  const result: RecordSource[] = [
    {
      title: "Financeiro",
      page: "finance",
      text: `Recebido ${brl(s.received)} · faltam ${brl(s.receivable)} · pago ${brl(s.paid)} · adiantado ${brl(s.advanced)}. Próximos 30 dias com atrasos · entradas ${brl(f.incoming)} · saídas ${brl(f.outgoing)}.`,
    },
    {
      title: "Orçamento",
      page: "budget",
      text: s.costUnknown
        ? `Custos incompletos · realizado ${brl(s.actual)}.`
        : `Custo previsto ${brl(s.estimated)} · realizado ${brl(s.actual)} · previsão final ${brl(s.forecastCost)}.`,
    },
  ];
  function add(page: Page, title: string, text: string, file?: string) {
    result.push({ page, title, text: text.slice(0, 1400), file });
  }
  for (const m of (p.inbox.messages ?? []).toReversed()) {
    if (!m.source?.missing)
      add("inbox", `WhatsApp · ${day(m.day)}${m.source?.transcript ? " · transcrição" : ""}`, m.text);
  }
  for (const f of p.files.toReversed())
    add(
      "documents",
      `Arquivo · ${day(f.day)}`,
      [f.name, f.intake?.category, f.intake?.description].filter(Boolean).join(" · "),
      f.id,
    );
  for (const e of p.inbox.entries.filter((e) => e.status !== "Pendente" && e.suggestion.kind !== "payment")) {
    const a = e.suggestion;
    add(
      "inbox",
      `${e.status} · ${day(e.day)}`,
      ["title" in a ? a.title : "", e.text].filter(Boolean).join(" · "),
      e.fileId,
    );
  }
  for (const f of p.inbox.followups ?? [])
    add(
      "inbox",
      f.category + " · " + (f.done ? "Concluída" : "Aberta"),
      [f.title, f.detail, f.due && day(f.due)].filter(Boolean).join(" · "),
    );
  for (const n of p.site.notes.toReversed())
    add("diary", "Diário · " + day(n.day), [n.text, n.next].filter(Boolean).join(" · "));
  for (const i of p.site.issues)
    add("handover", i.title, [i.detail, i.resolved ? "Resolvida · " + i.resolution : "Em aberto"].join(" · "));
  for (const c of p.finance.changes)
    add("changes", `Alteração v${c.version} · ${c.status}`, `${c.title} · ${brl(c.price)} · ${c.days} dias`);
  for (const t of p.planning.tasks)
    add("plan", "Tarefa", `${t.name} · ${t.progress}% · ${day(t.start)} a ${day(t.end)}`);
  for (const m of p.planning.materials)
    add(
      "materials",
      "Material",
      `${m.name} · previsto ${m.quantity} ${m.unit} · ${m.order ? `recebido ${inventory(m).delivered} · saldo a receber ${inventory(m).remaining} · entrega prevista ${day(m.order.expected)}` : "sem pedido"}`,
    );
  const ledger = accounts(p);
  for (const a of ledger.filter((a) => a.open))
    add(
      "finance",
      "Conta em aberto",
      `${a.name} · ${a.direction === "in" ? "receber" : "pagar"} ${brl(a.open)} · ${day(a.due)}`,
    );
  for (const payment of active(p))
    add(
      "finance",
      `${payment.sourceId ? "Pagamento conciliado" : "Baixa registrada"} · ${day(payment.day)}`,
      `${payment.direction === "in" ? "Entrada" : "Saída"} · ${brl(payment.amount)} · ${ledger.find((a) => a.id === payment.targetId)?.name ?? "Sem conta associada"}`,
      payment.fileId,
    );
  return result;
}
export function relevant(list: RecordSource[], query: string) {
  const terms = Array.from(
    new Set(
      normalized(query)
        .split(/[^\p{L}\p{N}]+/u)
        .filter(
          (t) =>
            t.length >= 3 &&
            ![
              "que",
              "por",
              "nas",
              "nos",
              "com",
              "uma",
              "para",
              "qual",
              "sobre",
              "quando",
              "quem",
              "como",
              "quanto",
              "dos",
              "das",
              "obra",
            ].includes(t),
        ),
    ),
  );
  return list
    .map(({ title, text }, index) => {
      const body = normalized(title + " " + text);
      return { index, score: terms.reduce((n, t) => n + Number(body.includes(t)), 0) };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((r) => r.index);
}
export function weekly(r: Portal, today: string) {
  const from = shift(today, -6);
  const notes = r.notes.filter((n) => n.day >= from && n.day <= today);
  const next = r.phases.filter((t) => t.progress < 100 && t.start <= shift(today, 7) && t.end >= today);
  const decisions = r.finance.changes.filter((c) => c.pending).map((c) => c.title + " · v" + c.version);
  if (r.finance.proposal) decisions.unshift("Proposta v" + r.finance.proposal.version);
  return [
    `${r.name} · ${day(from)} a ${day(today)}`,
    `Avanço físico acumulado de ${r.progress}%.`,
    ...notes.map((n) => day(n.day) + " · " + n.text),
    ...notes
      .slice(0, 1)
      .filter((n) => n.next)
      .map((n) => "Próximo passo · " + n.next),
    next.length ? "Próximos sete dias · " + next.map((t) => t.name).join(", ") : "",
    decisions.length ? "Aguardando sua decisão · " + decisions.join(", ") : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function localEnquiry(text: string) {
  const value = (re: RegExp) => text.match(re)?.[1]?.trim() ?? "";
  const client = value(/(?:cliente|me chamo|meu nome é)\s*[:·–-]?\s*([^\n,;.]{1,120})/i);
  const address =
    value(/(?:endere[çc]o)\s*[:·–-]?\s*([^\n;]{1,350})/i) ||
    value(/\b((?:rua|avenida|travessa|alameda) [^\n;]{1,280})/i);
  const name = value(/(?:obra|projeto)\s*[:·–-]\s*([^\n;]{1,160})/i);
  return {
    name: name || "Reforma" + (client ? " · " + client : ""),
    client,
    address,
    description: text,
    questions: ["Confirme os ambientes, as medidas, o prazo e quem fornece os materiais."],
  };
}
export function similarProjects(w: Workspace, client: string, address: string, name: string) {
  return w.projects.filter((p) =>
    [
      [p.client, client],
      [p.address, address],
      [p.name, name],
    ].some(([a, b]) => normalized(a).length > 2 && normalized(a) === normalized(b)),
  );
}

export function comparison(p: Project, ws: Workspace, omit: string[] = []) {
  const history = historical({ ...ws, projects: ws.projects.filter((x) => x.id !== p.id && !omit.includes(x.id)) });
  return { items: compareMaterials(p, history.prices), history };
}

export function compareMaterials(p: Project, prices: ReturnType<typeof historical>["prices"]) {
  const lines = baseline(p)?.lines ?? p.finance.lines;
  return p.planning.materials.map((m) => {
    const line = lines.find((l) => l.costId === m.id);
    const ref = prices.find(
      (r) => normalized(r.name) === normalized(m.name) && normalized(r.unit) === normalized(m.unit),
    );
    const offers = m.quotes
      .flatMap((q) =>
        q.unitCost === null
          ? []
          : [
              {
                id: q.id,
                price: q.unitCost,
                supplier: p.planning.suppliers.find((s) => s.id === q.supplierId)?.name ?? "Fornecedor",
                date: q.requested,
                expected: q.expected,
              },
            ],
      )
      .sort((a, b) => a.price - b.price);
    const mismatch = !!line && (normalized(line.unit) !== normalized(m.unit) || line.quantity !== m.quantity);
    const price = m.order?.unitCost ?? offers[0]?.price ?? ref?.median;
    const source = m.order ? "Pedido" : offers.length ? "Menor cotação" : "Mediana histórica";
    let delta: number | undefined;
    if (line && !mismatch && line.mode !== "pass" && price !== undefined) {
      try {
        delta = extension({ ...line, unitCost: price }).cost - extension(line).cost;
      } catch {
        delta = undefined;
      }
    }
    return { m, ref, line, offers, price, source, delta, mismatch };
  });
}

export function localScope(p: Project, text: string) {
  const lines = [
    ...new Set(
      text
        .split(/[\n;]+/g)
        .map((line) => line.trim())
        .filter(Boolean),
    ),
  ];
  const questions: string[] = [];
  const actions: import("./insightRoutes.ts").Scope["actions"] = [];
  if (lines.length > 12) throw Error("Compare até 12 linhas por vez.");
  for (const line of lines) {
    const remove = line.match(/^(?:retirar|excluir|cancelar)\s*[-:·]\s*(.+)$/i);
    const [before, after] = line.split(/\s*(?:->|→)\s*/);
    const current = normalized(remove?.[1] ?? before);
    const matches = p.planning.tasks.map((t, i) => ({ t, n: i + 1 })).filter(({ t }) => normalized(t.name) === current);
    if (remove || after) {
      if (matches.length !== 1) {
        questions.push("Confira a tarefa de origem · " + line);
        continue;
      }
      actions.push({
        kind: remove ? "Retirar" : "Alterar",
        task: matches[0].n,
        name: remove ? matches[0].t.name : after,
        reason: line,
      });
    } else if (!matches.length) {
      if (line.length > 180) {
        questions.push("Resuma a tarefa em até 180 caracteres · " + line.slice(0, 70));
        continue;
      }
      actions.push({ kind: "Adicionar", task: null, name: line, reason: "Sem correspondência exata no plano." });
    }
  }
  if (actions.length && !/\d\s*(?:m|cm|mm|un|caixa)/i.test(text))
    questions.push("Confirme medidas e quantidades antes de orçar estas mudanças.");
  return { actions, questions };
}

export function scheduleBenchmark(projects: { duration: number; planned: number }[], days: number[]) {
  const sample = projects.filter((p) => p.duration > 0 && p.planned > 0);
  if (!sample.length || days.some((d) => !Number.isInteger(d) || d < 1)) return;
  const planned = sample.reduce((n, p) => n + p.planned, 0);
  const actual = sample.reduce((n, p) => n + p.duration, 0);
  const suggested = days.map((d) => Math.max(1, Math.round((d * actual) / planned)));
  const sum = suggested.reduce((n, d) => n + d, 0);
  return { sample: sample.length, planned, actual, suggested, sum };
}
