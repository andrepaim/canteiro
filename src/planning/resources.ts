import { z } from "zod";
import { bind, chat, checkNewContact } from "../connections/model.ts";
import { brl, cents, day, isoDate, label } from "../domain/common.ts";
import type { Alert, Context, Cost, Project } from "../domain/types.ts";
import {
  amount,
  answer,
  get,
  log,
  type Material,
  material,
  movement,
  order,
  parse,
  request,
  save,
  supplier,
  unique,
  type Worker,
  worker,
} from "./rules.ts";

export type ResourceCost = Cost & { quantity: number; unit: string };
export function materials(p: Project): Material[] {
  return p.planning.materials;
}

export function inventory(m: Material) {
  let delivered = 0,
    used = 0,
    returned = 0;
  for (const event of m.movements) {
    const n = Math.round(event.quantity * 1000);
    if (event.kind === "Recebimento") delivered += n;
    if (event.kind === "Consumo") used += n;
    if (event.kind === "Devolução") returned += n;
    if (used + returned > delivered) throw new Error("Saldo de estoque insuficiente nesta data.");
  }
  const remaining = Math.round(m.quantity * 1000) - delivered;
  if (remaining < 0) throw new Error("O recebimento ultrapassa a quantidade pedida.");
  return {
    delivered: delivered / 1000,
    used: used / 1000,
    returned: returned / 1000,
    remaining: remaining / 1000,
    available: (delivered - used - returned) / 1000,
  };
}
export function materialCost(p: Project, m: Material): ResourceCost {
  const { returned, delivered } = inventory(m);
  const order = m.order;
  const quote = m.quotes.find((q) => q.id === order?.quoteId);
  const supplier = p.planning.suppliers.find((s) => s.id === quote?.supplierId);
  const phase = p.planning.phases.find((f) => f.id === m.phaseId);
  return {
    id: m.id,
    name: m.name,
    kind: "material",
    party: supplier?.name ?? "",
    phaseId: m.phaseId,
    quantity: m.quantity,
    unit: m.unit,
    estimated: amount(m.quantity, m.unitCost),
    committed: order ? amount(m.quantity - returned, order.unitCost) : 0,
    actual: order ? amount(delivered - returned, order.unitCost) : 0,
    due: order?.due ?? phase?.end ?? p.end,
    reimbursable: m.reimbursable,
  };
}
export function laborCost(w: Worker): ResourceCost {
  const estimated = amount(w.quantity, w.rate);
  const actual = parse(
    cents,
    w.logs.reduce((total, l) => total + l.value, 0),
  );
  return {
    id: w.id,
    name: w.role,
    party: w.name,
    kind: "labor",
    phaseId: w.phaseId,
    quantity: w.quantity,
    unit: w.unit,
    estimated,
    committed: Math.max(actual, w.hired ? estimated : 0),
    actual,
    due: w.due,
    reimbursable: w.reimbursable,
  };
}

export function costs(p: Project): ResourceCost[] {
  return [...materials(p).map((m) => materialCost(p, m)), ...p.planning.workers.map(laborCost)];
}

const workerInput = worker.extend({ whatsapp: chat.optional() });
const supplierInput = supplier.extend({ whatsapp: chat.optional() });

export function saveWorker(ctx: Context, data: unknown): Worker {
  const plan = ctx.project.planning;
  const { whatsapp, ...item } = parse(workerInput, data);
  if (whatsapp) checkNewContact(ctx.project, whatsapp);
  if (item.phaseId) get(plan.phases, item.phaseId);
  const old = item.id ? get(plan.workers, item.id) : null;
  unique(plan.workers, item);
  if (old && (old.hired || old.logs.length) && item.reimbursable !== old.reimbursable)
    throw new Error("O reembolso já está vinculado à contratação ou aos apontamentos.");
  if (old?.logs.length && old.basis === "Empreitada" && item.rate !== old.rate)
    throw new Error("Uma empreitada com medições preserva o valor do contrato.");
  if (old?.logs.length && (old.unit !== item.unit || old.basis !== item.basis))
    throw new Error("O regime e a unidade já têm apontamentos.");
  if (item.basis === "Diária") item.unit = "dia";
  if (item.basis === "Hora") item.unit = "h";
  if (item.basis === "Empreitada") {
    item.unit = "empreitada";
    if (item.quantity !== 1) throw new Error("Uma empreitada equivale a um contrato.");
  }
  const result = save(ctx, plan.workers, { ...item, logs: old?.logs ?? [] }, 200);
  laborCost(result);
  if (whatsapp) bind(ctx.project, "connection.bind", { ...whatsapp, person: `worker:${result.id}` });
  return result;
}

export function saveMaterial(ctx: Context, data: unknown): Material {
  const plan = ctx.project.planning;
  const item = parse(material, data);
  if (item.phaseId) get(plan.phases, item.phaseId);
  const old = item.id ? get(plan.materials, item.id) : null;
  amount(item.quantity, item.unitCost);
  if (old?.quotes.length && (old.unit !== item.unit || old.quantity !== item.quantity))
    throw new Error("Quantidade e unidade já usadas em cotação.");
  if (old?.order && old.reimbursable !== item.reimbursable) throw new Error("O reembolso já está vinculado ao pedido.");
  if (old?.order && old.unitCost !== item.unitCost)
    throw new Error("A estimativa original deve ser preservada após o pedido.");
  return save(
    ctx,
    plan.materials,
    { ...item, order: old?.order ?? null, quotes: old?.quotes ?? [], movements: old?.movements ?? [] },
    500,
  );
}
function pendingOrder(p: Project, id: string) {
  const m = get(materials(p), id);
  if (m.order) throw new Error("Já existe um pedido para este item.");
  return m;
}

export function applyResources(ctx: Context, type: string, data: unknown): void {
  const p = ctx.project;
  const plan = p.planning;
  switch (type) {
    case "plan.worker.save":
      saveWorker(ctx, data);
      return;
    case "plan.worker.log": {
      const { workerId, ...input } = parse(log, data);
      const w = get(plan.workers, workerId);
      if (input.day > ctx.today) throw new Error("Não é possível registrar trabalho futuro.");
      if (w.logs.some((l) => l.day === input.day)) throw new Error("Já existe um apontamento nesta data.");
      if (w.basis === "Hora" && input.quantity > 24) throw new Error("Limite de 24 horas por dia.");
      if (w.basis === "Diária" && input.quantity > 1) throw new Error("Limite de uma diária por dia.");
      let value = amount(input.quantity, w.rate);
      if (w.basis === "Empreitada") {
        const done = w.logs.reduce((sum, l) => sum + Math.round(l.quantity * 1000), 0);
        const after = done + Math.round(input.quantity * 1000);
        if (after > 1000) throw new Error("O total ultrapassa o valor da empreitada.");
        // Round cumulative measurements so the final cent matches the contract.
        value = amount(after / 1000, w.rate) - amount(done / 1000, w.rate);
      }
      save(ctx, w.logs, { ...input, rate: w.rate, value }, 3650);
      laborCost(w);
      return;
    }
    case "plan.supplier.save": {
      const { whatsapp, ...item } = parse(supplierInput, data);
      if (whatsapp) checkNewContact(p, whatsapp);
      unique(plan.suppliers, item);
      const result = save(ctx, plan.suppliers, item, 500);
      if (whatsapp) bind(p, "connection.bind", { ...whatsapp, person: `supplier:${result.id}` });
      return;
    }
    case "plan.material.save":
      saveMaterial(ctx, data);
      return;
    case "plan.quote.request": {
      const { materialId, supplierId } = parse(request, data);
      const m = pendingOrder(p, materialId);
      get(plan.suppliers, supplierId);
      if (m.quotes.some((q) => q.supplierId === supplierId))
        throw new Error("Já existe uma cotação deste fornecedor. Atualize a resposta.");
      save(ctx, m.quotes, { supplierId, unitCost: null, requested: ctx.today, expected: "" }, 500);
      return;
    }
    case "plan.quote.answer": {
      const input = parse(answer, data);
      const m = pendingOrder(p, input.materialId);
      const q = get(m.quotes, input.quoteId);
      if (input.expected < q.requested) throw new Error("A entrega não pode ser anterior à solicitação.");
      amount(m.quantity, input.unitCost);
      q.unitCost = input.unitCost;
      q.expected = input.expected;
      return;
    }
    case "plan.order.create": {
      const input = parse(order, data);
      const m = pendingOrder(p, input.materialId);
      const q = get(m.quotes, input.quoteId);
      if (q.unitCost === null) throw new Error("Registre o valor cotado antes de pedir.");
      if (input.expected < ctx.today) throw new Error("A entrega não pode ser anterior ao pedido.");
      m.order = { day: ctx.today, quoteId: q.id, unitCost: q.unitCost, expected: input.expected, due: input.due };
      return;
    }
    case "plan.order.reschedule": {
      const input = parse(z.strictObject({ materialId: label, expected: isoDate }), data);
      const m = get(materials(p), input.materialId);
      if (!m.order || !inventory(m).remaining || input.expected < ctx.today)
        throw new Error("Confira o pedido em aberto e a data de entrega.");
      m.order.expected = input.expected;
      return;
    }
    case "plan.material.move": {
      const { materialId, ...input } = parse(movement, data);
      const m = get(materials(p), materialId);
      if (!m.order) throw new Error("Faça o pedido antes de movimentar o estoque.");
      if (input.day < m.order.day || input.day > ctx.today) throw new Error("Informe uma data entre o pedido e hoje.");
      save(ctx, m.movements, input, 3650);
      m.movements.sort((a, b) => a.day.localeCompare(b.day));
      inventory(m);
      return;
    }
    default:
      throw new Error("Ação de recursos desconhecida.");
  }
}

export function resourceAlerts(p: Project, today: string): Alert[] {
  const results: Alert[] = [];
  for (const m of materials(p)) {
    if (m.order && m.order.expected < today && inventory(m).remaining > 0) {
      results.push({
        title: `Entrega atrasada · ${m.name}`,
        detail: `Prevista para ${day(m.order.expected)} · ${materialCost(p, m).party}`,
        page: "materials",
        tone: "danger",
      });
    }
  }
  for (const c of costs(p)) {
    if (c.committed > c.estimated)
      results.push({
        title: `Acima da previsão · ${c.name}`,
        detail: `${brl(c.committed - c.estimated)} além da estimativa`,
        page: c.kind === "material" ? "materials" : "team",
        tone: "warn",
      });
  }
  return results;
}
