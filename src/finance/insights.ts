import { brl, day, distance, shift } from "../domain/common.ts";
import type { Alert, Project, Workspace } from "../domain/types.ts";
import { accounts, summary } from "./accounting.ts";
import { baseline, multiply, total } from "./contracts.ts";

export function friday(today: string) {
  return shift(today, (5 - new Date(today).getUTCDay() + 7) % 7);
}
export function forecast(p: Project, today: string, days: number) {
  const end = shift(today, days);
  const due = accounts(p).filter((a) => a.open > 0 && a.due <= end);
  return {
    incoming: total(due.filter((a) => a.direction === "in").map((a) => a.open)),
    outgoing: total(due.filter((a) => a.direction === "out").map((a) => a.open)),
  };
}
export function cashflow(ws: Workspace, today: string, days = 30) {
  const end = shift(today, days);
  const projects = ws.projects.map((p) => ({ p, s: summary(p) }));
  const balance = total([ws.opening, ...projects.map(({ s }) => s.received - s.paid)]);
  const due = ws.projects
    .flatMap((p) =>
      accounts(p)
        .filter((a) => a.open && a.due <= end)
        .map((a) => ({ ...a, projectId: p.id, projectName: p.name })),
    )
    .sort((a, b) => a.due.localeCompare(b.due));
  const incoming = total(due.filter((a) => a.direction === "in").map((a) => a.open));
  const outgoing = total(due.filter((a) => a.direction === "out").map((a) => a.open));
  const daily = new Map<string, number>();
  for (const a of due) {
    const date = a.due < today ? today : a.due;
    daily.set(date, total([daily.get(date) ?? 0, a.direction === "in" ? a.open : -a.open]));
  }
  let closing = balance;
  const series = Array.from({ length: days + 1 }, (_, offset) => {
    const date = shift(today, offset);
    closing = total([closing, daily.get(date) ?? 0]);
    return { date, closing };
  });
  return { balance, closing, incoming, outgoing, due, series, advanced: total(projects.map(({ s }) => s.advanced)) };
}
export function alerts(p: Project, _workspace: Workspace, today: string) {
  const list: Alert[] = [];
  const s = summary(p);
  if (baseline(p) && s.forecastCost > s.estimated)
    list.push({
      title: "Custo acima do orçamento",
      detail: `${brl(s.forecastCost - s.estimated)} além do previsto.`,
      tone: "danger",
      page: "budget",
    });
  if (s.credit)
    list.push({
      title: "Saldo credor a conferir",
      detail: `${brl(s.credit)} acima do valor vinculado.`,
      tone: "warn",
      page: "finance",
    });
  const late = accounts(p).filter((a) => a.open && a.due < today);
  for (const direction of ["in", "out"]) {
    const due = late.filter((a) => a.direction === direction);
    if (due.length)
      list.push({
        title: direction === "in" ? "Recebimento em atraso" : "Pagamento em atraso",
        detail: `${brl(total(due.map((a) => a.open)))} · desde ${day(due[0].due)}`,
        tone: "danger",
        page: "finance",
      });
  }
  if (p.finance.proposals.some((q) => q.status === "Aguardando"))
    list.push({
      title: "Proposta em análise",
      detail: "Acompanhe a decisão do cliente.",
      page: "budget",
      tone: "info",
    });
  for (const change of p.finance.changes.filter((t) => t.status === "Aguardando"))
    list.push({
      title: "Alteração aguardando aprovação",
      detail: `${change.title} · ${brl(change.price)}`,
      tone: "warn",
      page: "changes",
    });
  return list;
}

export function historical(ws: Workspace) {
  const finished = ws.projects.filter((p) => p.status === "Entregue");
  const projects = finished.map((p) => {
    const { price, actual, estimated } = summary(p);
    const original = baseline(p)?.header ?? p;
    return {
      id: p.id,
      name: p.name,
      price,
      actual,
      estimated,
      start: p.start,
      end: p.site.handoverDay || p.end,
      duration: distance(p.start, p.site.handoverDay || p.end) + 1,
      planned: distance(original.start, original.end) + 1,
    };
  });
  const types = new Map<string, { name: string; unit: string; values: number[] }>();
  for (const p of finished) {
    const groups = new Map<string, { name: string; unit: string; amount: number; quantity: number }>();
    function add(name: string, unit: string, quantity: number, amount: number) {
      if (!quantity) return;
      const key = JSON.stringify([name.trim().toLocaleLowerCase("pt-BR"), unit.trim().toLocaleLowerCase("pt-BR")]);
      const group = groups.get(key) ?? { name, unit, amount: 0, quantity: 0 };
      group.amount = total([group.amount, amount]);
      group.quantity += Math.round(quantity * 1000);
      groups.set(key, group);
    }
    for (const m of p.planning.materials) {
      if (!m.order) continue;
      const used = m.movements.reduce(
        (n, v) => n + (v.kind === "Recebimento" ? v.quantity : v.kind === "Devolução" ? -v.quantity : 0),
        0,
      );
      if (used > 0) add(m.name, m.unit, used, multiply(m.order.unitCost, Math.round(used * 1000), 1000));
    }
    for (const w of p.planning.workers) {
      for (const v of w.logs) add(w.role, w.unit, v.quantity, v.value);
    }
    for (const [key, group] of groups) {
      const item = types.get(key) ?? { name: group.name, unit: group.unit, values: [] };
      item.values.push(multiply(group.amount, 1000, group.quantity));
      types.set(key, item);
    }
  }
  const prices = [...types.values()].map((t) => ({
    name: t.name,
    unit: t.unit,
    sample: t.values.length,
    average: Math.round(total(t.values) / t.values.length),
    min: Math.min(...t.values),
    max: Math.max(...t.values),
  }));
  return { projects, prices };
}
