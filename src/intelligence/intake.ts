import { brl, day, isoDate, money, shift } from "../domain/common.ts";
import type { Project, Suggestion, Workspace } from "../domain/types.ts";
import { targets } from "../finance/model.ts";
import { materials, tasks } from "../planning/model.ts";
import { normalized } from "./local.ts";
import { type Candidate, candidateSchema } from "./schema.ts";

type Payment = Extract<Suggestion, { kind: "payment" }>;
type Evidence = Omit<Candidate, "suggestion">;
export const labels = {
  progress: "Avanço",
  delay: "Prazo",
  material: "Material",
  worker: "Profissional",
  issue: "Ocorrência",
  change: "Aditivo",
  delivery: "Recebimento de material",
  payment: "Conciliação",
};
export function describeSuggestion(p: Project, s: Suggestion) {
  switch (s.kind) {
    case "payment":
      return `${s.direction === "in" ? "Entrada" : "Saída"} de ${brl(s.amount)} · ${s.party}`;
    case "progress":
      return `${tasks(p).find((t) => t.id === s.taskId)?.name ?? "Escolha a tarefa"} · ${s.progress}%`;
    case "delay":
      return `${tasks(p).find((t) => t.id === s.taskId)?.name ?? "Escolha a tarefa"} até ${day(s.end)}`;
    case "delivery":
      return `${materials(p).find((m) => m.id === s.materialId)?.name ?? "Escolha o pedido"} · ${day(s.day)}`;
    case "worker":
      return `${s.name} · ${brl(s.dailyRate)}/dia`;
    case "material":
      return `${s.name} · ${s.quantity} ${s.unit} × ${brl(s.unitCost)}`;
    default:
      return s.title;
  }
}

function bestName(rows: { id: string; name: string }[], text: string) {
  const list = rows
    .map((row) => ({
      id: row.id,
      n: normalized(row.name)
        .split(/\s+/)
        .filter((w) => w.length >= 3 && text.includes(w)).length,
    }))
    .sort((a, b) => b.n - a.n);
  return list[0]?.n && list[0].n !== list[1]?.n ? list[0].id : "";
}

export function fromMessage(p: Project, e: Evidence): Candidate {
  const text = normalized(e.text);
  const pending = tasks(p).filter((t) => t.progress < 100);
  const taskId = bestName(pending, text);
  const materialId = bestName(materials(p), text);
  const title = e.text.slice(0, 150);
  if (/\b(nao|nunca|cancelado|cancelar)\b/.test(text)) {
    const uncertain = candidateSchema.safeParse({
      ...e,
      suggestion: { kind: "issue", title, detail: e.text.slice(0, 1000) },
    });
    if (!uncertain.success) throw Error("Confira a data e o texto da mensagem.");
    return uncertain.data;
  }
  const priceText = text.match(/r\$\s*([\d.]+(?:,\d{1,2})?)/)?.[1];
  let value = 0;
  if (priceText) {
    try {
      value = money(priceText.replace(/\.$/, ""));
    } catch {
      value = 0;
    }
  }
  const delay = Number(text.match(/(\d+)\s*dias?/)?.[1] ?? 0);
  const percent = text.match(/\b(\d{1,3})\s*%/)?.[1];
  let suggestion: Suggestion = { kind: "issue", title, detail: e.text.slice(0, 1000) };
  if (/adicional|extra\b|incluir|aditivo|acrescent/.test(text))
    suggestion = { kind: "change", title, price: value, cost: 0, days: Math.min(delay, 3650) };
  else if (/chegou|recebemos|entregue|recebi /.test(text) && materialId)
    suggestion = { kind: "delivery", materialId, day: e.day };
  else if (taskId && /adiar|adiou|atras|prorroga|posterg/.test(text)) {
    const end = pending.find((t) => t.id === taskId)?.end ?? e.day;
    suggestion = { kind: "delay", taskId, end: shift(end, Math.min(delay || 1, 3650)) };
  } else if (taskId && (percent || /finaliz|conclu|terminei|pronto/.test(text)))
    suggestion = { kind: "progress", taskId, progress: Math.min(100, Number(percent ?? 100)) };
  else if (/diaria|por dia/.test(text)) suggestion = { kind: "worker", name: e.author, dailyRate: value };
  else if (/comprar|pedir|precisamos|falta[m]? |cot(ar|acao)/.test(text)) {
    const m = e.text.match(
      /(\d+(?:,\d+)?)\s*(m²|m2|un|kg|sacos?|caixas?|latas?|metros?|litros?|m)\s+(?:de\s+)?(.+?)(?:\s+(?:a )?R\$|[.!?]|$)/i,
    );
    suggestion = {
      kind: "material",
      name: m?.[3]?.trim() || title,
      quantity: Number(m?.[1]?.replace(",", ".")) || 1,
      unit: m?.[2] || "un",
      unitCost: value,
    };
  }
  const result = candidateSchema.safeParse({ ...e, suggestion });
  if (!result.success) throw Error("Confira os dados da mensagem e o limite de 4.000 caracteres por registro.");
  return result.data;
}

export function fromMovement(
  p: Project,
  id: string,
  s: Omit<Payment, "kind" | "sourceId" | "targetId">,
  example = false,
): Candidate {
  const ref = (example ? "exemplo:" : "saldo:") + id.trim();
  const matches = targets(p).filter((t) => t.direction === s.direction && t.open === s.amount);
  const preferred = matches.filter((t) => normalized(t.party) === normalized(s.party));
  const match = preferred.length === 1 ? preferred[0] : matches.length === 1 ? matches[0] : undefined;
  const suggestion: Payment = { ...s, kind: "payment", sourceId: ref, ...(match ? { targetId: match.id } : {}) };
  const item = candidateSchema.safeParse({
    origin: example ? "Exemplo" : "Saldo",
    ref,
    day: s.day,
    author: s.party,
    text: `${describeSuggestion(p, suggestion)} · ${s.memo}`,
    suggestion,
  });
  if (!id.trim() || !item.success)
    throw Error("Confira a identificação, data, valor, contraparte e descrição do movimento.");
  return item.data;
}

export function manualStatement(p: Project, text: string, today: string) {
  return text
    .trim()
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line, index) => {
      try {
        const [id, date, amount, party, memo, ...rest] = line.split(";").map((part) => part.trim());
        if (!memo || rest.length || date > today || !isoDate.safeParse(date).success) throw Error();
        return fromMovement(p, id, {
          day: date,
          direction: amount.startsWith("-") ? "out" : "in",
          amount: money(amount.replace(/^[+-]/, "")),
          party,
          memo,
        });
      } catch {
        throw Error(`Linha ${index + 1} inválida. Confira o modelo e use uma data até hoje.`);
      }
    });
}

export function probableProject(workspace: Workspace, item: Candidate) {
  const text = normalized(`${item.author} ${item.text}`);
  const s = item.suggestion;
  const scores = workspace.projects
    .map((p) => {
      let n =
        [p.client, p.name, p.address].filter((key) => key.trim().length >= 3 && text.includes(normalized(key))).length *
        3;
      if (s.kind === "payment" && targets(p).some((t) => t.open === s.amount && t.direction === s.direction)) n++;
      return { p, n };
    })
    .sort((a, b) => b.n - a.n);
  return scores[0]?.n && scores[0].n !== scores[1]?.n ? scores[0].p : undefined;
}

export function examples(p: Project, today: string): Candidate[] {
  const task = tasks(p).find((t) => t.progress < 100);
  const material = materials(p).find((m) => m.order && !m.movements.length);
  const lines = [
    "Precisamos comprar 12 sacos de argamassa a R$ 32,90.",
    "Há um vazamento no registro do lavabo. Verificar antes de fechar a parede.",
    "Incluir um ponto de luz extra por R$ 280,00, mais 1 dia.",
    "Minha diária é de R$ 310,00.",
    ...(task ? [`${task.name} avançou para 75%.`, `${task.name} vai atrasar 2 dias.`] : []),
    ...(material ? [`${material.name} chegou hoje.`] : []),
  ];
  return [
    ...lines.map((text, i) =>
      fromMessage(p, { origin: "Exemplo", author: "Caio • WhatsApp", day: today, ref: `wa:${i}`, text }),
    ),
    fromMovement(
      p,
      "pix",
      { direction: "in", amount: 125000, day: today, party: p.client || "Cliente", memo: "PIX de exemplo" },
      true,
    ),
  ];
}
