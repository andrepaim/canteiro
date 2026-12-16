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
  return: "Devolução",
  quote: "Cotação",
  work: "Apontamento",
  diary: "Diário privado",
  warranty: "Garantia",
  followup: "Acompanhamento",
};
export function describeSuggestion(p: Project, s: Suggestion) {
  switch (s.kind) {
    case "payment":
      return `${s.direction === "in" ? "Entrada" : "Saída"} de ${brl(s.amount)} · ${s.party}`;
    case "progress":
      return `${tasks(p).find((t) => t.id === s.taskId)?.name ?? "Escolha a tarefa"} · ${s.progress}%`;
    case "delay":
      return `${tasks(p).find((t) => t.id === s.taskId)?.name ?? "Escolha a tarefa"} até ${day(s.end)}`;
    case "return":
    case "delivery": {
      const material = materials(p).find((m) => m.id === s.materialId);
      return [
        material?.name ?? "Escolha o pedido",
        s.quantity == null ? "Quantidade a conferir" : `${s.quantity} ${material?.unit ?? ""}`,
        day(s.day),
      ].join(" · ");
    }
    case "quote": {
      const material = materials(p).find((m) => m.id === s.materialId);
      const quote = material?.quotes.find((q) => q.id === s.quoteId);
      const vendor = p.planning.suppliers.find((v) => v.id === quote?.supplierId);
      return [
        material?.name ?? "Escolha o material",
        vendor?.name,
        brl(s.unitCost) + "/" + (material?.unit ?? "un"),
        day(s.expected),
      ]
        .filter(Boolean)
        .join(" · ");
    }
    case "work": {
      const worker = p.planning.workers.find((w) => w.id === s.workerId);
      return [worker?.name ?? "Escolha o profissional", `${s.quantity} ${worker?.unit ?? ""}`, day(s.day)].join(" · ");
    }
    case "diary":
      return day(s.day) + " · " + s.text.slice(0, 100);
    case "warranty":
      return s.title + " · até " + day(s.until);
    case "followup":
      return s.category + " · " + s.title;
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

function movementQuantity(text: string, unit: string) {
  const match = text.match(
    /(?:chegou|chegaram|recebemos|recebi|devolvi|devolvemos|entregue[s]?)\s+(\d+(?:,\d{1,3})?)(?:\s+de\s+\d+)?\s+([\p{L}²³0-9]+)/u,
  );
  if (!match) return null;
  const simple = (name: string) =>
    normalized(name)
      .replace(/s$/, "")
      .replace(/^cx$/, "caixa")
      .replace(/^unidade$/, "un")
      .replace("m2", "m²");
  const q = Number(match[1].replace(",", "."));
  return q > 0 && q <= 1000000 && simple(match[2]) === simple(unit) ? q : null;
}

export function fromMessage(p: Project, e: Evidence): Candidate {
  const text = normalized(e.text);
  const pending = tasks(p).filter((t) => t.progress < 100);
  const taskId = bestName(pending, text);
  const materialId = bestName(materials(p), text);
  const title = e.text.slice(0, 150);
  const routine: Suggestion = {
    kind: "followup",
    title,
    detail: e.text.slice(0, 1000),
    category: /decisao|aprovar|aprovacao|autorizar|escolher/.test(text) ? "Decisão" : "Providência",
    owner: "",
    due: "",
  };
  const material = materials(p).find((m) => m.id === materialId);
  const worker = p.planning.workers.find((w) => normalized(w.name) === normalized(e.author));
  const hours = text.match(/\btrabalhei\s+(\d+(?:,\d{1,3})?)\s*(horas?|h|diarias?|dias?)\b/);
  const followup =
    /\b(cotar|cotacao|orcamento|acompanhar|aprovacao|aguardando|alvara|confirmar|consultar|providenciar)\b/.test(text);
  if (/\b(nao|nunca|cancelado|cancelar)\b/.test(text)) {
    const uncertain = candidateSchema.safeParse({
      ...e,
      suggestion: followup ? routine : { kind: "issue", title, detail: e.text.slice(0, 1000) },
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
  if (/adicional|extra\b|incluir|aditivo|acrescent/.test(text) && !hours && !followup)
    suggestion = { kind: "change", title, price: value, cost: 0, days: Math.min(delay, 3650) };
  else if (material?.order && /chegou|chegaram|recebemos|entregue|recebi |devolvi|devolvemos/.test(text)) {
    const quantity = movementQuantity(text, material.unit);
    if (/devolvi|devolvemos/.test(text))
      suggestion = quantity ? { kind: "return", materialId, day: e.day, quantity } : routine;
    else suggestion = { kind: "delivery", materialId, day: e.day, quantity };
  } else if (followup) suggestion = routine;
  else if (hours && worker) {
    const quantity = Number(hours[1].replace(",", "."));
    suggestion =
      quantity > 0 &&
      ((worker.basis === "Hora" && hours[2].startsWith("h") && quantity <= 24) ||
        (worker.basis === "Diária" && hours[2].startsWith("d") && quantity <= 1))
        ? { kind: "work", workerId: worker.id, day: e.day, quantity, note: e.text.slice(0, 300) }
        : routine;
  } else if (taskId && /adiar|adiou|atras|prorroga|posterg/.test(text)) {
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
  const candidates = targets(p, s);
  const match = candidates.length === 1 ? candidates[0] : undefined;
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
      if (s.kind === "payment" && targets(p, s).length > 0) n++;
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
    ...(material
      ? [`Recebemos ${String(material.quantity).replace(".", ",")} ${material.unit} de ${material.name} hoje.`]
      : []),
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
