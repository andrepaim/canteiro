import { brl, day } from "../domain/common.ts";
import type { Portal } from "../domain/portal.ts";
import type { Project } from "../domain/types.ts";
import { summary } from "../finance/accounting.ts";

const sections: Record<keyof Portal, string> = {
  business: "empresa",
  name: "obra",
  client: "cliente",
  status: "situação",
  start: "início",
  end: "término",
  handover: "entrega",
  progress: "avanço",
  phases: "etapas",
  finance: "financeiro",
  notes: "diário",
  warranties: "garantias",
  files: "arquivos",
};
const amounts = {
  price: "Preço contratado",
  actual: "Custo realizado",
  paid: "Pago",
  received: "Recebido",
  payable: "A pagar",
  receivable: "A receber",
  committed: "Comprometido",
  forecastCost: "Previsão de custo",
};
export function effects(p: Project, before: Portal) {
  const initial = summary(p);
  const prior = new Map(p.planning.tasks.map((t) => [t.id, { ...t }]));
  return (after: Portal, changed: (keyof Portal)[]) => {
    const result: string[] = [];
    const current = summary(p);
    for (const k of Object.keys(amounts) as (keyof typeof amounts)[]) {
      const first = k === "forecastCost" && initial.costUnknown ? "incompleta" : brl(initial[k]);
      const last = k === "forecastCost" && current.costUnknown ? "incompleta" : brl(current[k]);
      if (first !== last) result.push(`${amounts[k]} · ${first} → ${last}`);
    }
    for (const t of p.planning.tasks) {
      const old = prior.get(t.id);
      if (!old) continue;
      if (old.start !== t.start || old.end !== t.end)
        result.push(`Tarefa · ${t.name} · ${day(old.start)} – ${day(old.end)} → ${day(t.start)} – ${day(t.end)}`);
      if (old.progress !== t.progress) result.push(`Avanço · ${t.name} · ${old.progress}% → ${t.progress}%`);
    }
    if (before.finance.proposal && !after.finance.proposal)
      result.push("Proposta retirada · versão " + before.finance.proposal.version);
    if (before.client !== after.client) result.push("Troca de cliente · o link anterior será revogado.");
    if (changed.length) result.push("Área do cliente · " + changed.map((k) => sections[k]).join(", "));
    return result;
  };
}
