import { randomUUID } from "node:crypto";
import { z } from "zod";
import { brl, cents, day, isoDate, label, money } from "../domain/common.ts";
import { portal } from "../domain/portal.ts";
import type { Project, Workspace } from "../domain/types.ts";
import { applyOwner, getProject } from "../domain/workspace.ts";
import { baseline, multiply, quoteHeader, quoteTotals, scope, total } from "../finance/contracts.ts";
import { normalized } from "../planning/rules.ts";
import { hash } from "./contractStorage.ts";
import type { ContractData, ContractDraft, ContractPreview, ContractReceipt } from "./contractTypes.ts";
import type { Extraction } from "./pdfTypes.ts";

const text = z.string().trim().max(180);
const date = z.string().trim().max(10);
export const contractData = z.strictObject({
  project: z.strictObject({ name: text, client: text, address: z.string().trim().max(350), start: date, end: date }),
  updateDates: z.boolean(),
  budget: z.boolean(),
  total: cents.nullable(),
  terms: z.string().max(2000),
  phases: z
    .array(
      z.strictObject({
        name: text,
        start: date,
        end: date,
        price: cents.nullable(),
        cost: cents.nullable(),
        ceiling: cents.nullable().optional(),
        items: z
          .array(z.strictObject({ name: label, price: cents, cost: cents.nullable() }))
          .max(100)
          .optional(),

        phaseId: text,
        skip: z.boolean(),
        tasks: z
          .array(z.strictObject({ name: label, start: isoDate, end: isoDate, dependencies: z.array(label).max(1000) }))
          .max(1000)
          .optional(),
      }),
    )
    .max(100),
  amendment: z.strictObject({ title: label, price: cents, cost: cents, days: z.int().min(0).max(3650) }).optional(),
});
// Recognize an explicit schedule only. A conditional balance may be shown
// without a due date and never creates a receivable on its own.
export function installments(data: ContractData): NonNullable<ContractDraft["installments"]> {
  const result: NonNullable<ContractDraft["installments"]> = [];
  if (!data.total || data.amendment || !data.budget) return [];
  let balance = data.total;
  const lines = data.terms
    .split("\n")
    .map((s) => s.trim())
    .filter((t) => /^(sinal|entrada|saldo|parcela|\d+[ªa]?\s+parcela)\b/i.test(t));
  for (const [i, term] of lines.entries()) {
    const dates = Array.from(term.matchAll(/\b(\d{2})\/(\d{2})\/(\d{4})\b/g));
    const amounts = Array.from(term.matchAll(/R\$\s*[\d.]+(?:,\d\d)?|\d+(?:,\d{1,2})?\s*%/g));
    if (
      dates.length > 1 ||
      amounts.length > 1 ||
      /\b(?:multa|desconto|juros|exceto|sem|não|ou)\b|[-−]\s*(?:\d|R\$)/i.test(term)
    )
      return [];
    const date = dates[0];
    const due = date ? [date[3], date[2], date[1]].join("-") : "";
    if (due && !isoDate.safeParse(due).success) return [];
    const name = /^saldo/i.test(term) ? "Saldo" : /^(sinal|entrada)/i.test(term) ? "Sinal" : `Parcela ${i + 1}`;
    const literal = amounts[0]?.[0];
    let amount: number;
    if (!literal) {
      if (name !== "Saldo" || i !== lines.length - 1 || i === 0) return [];
      amount = balance;
    } else {
      try {
        amount = literal.endsWith("%")
          ? multiply(data.total, money(literal.slice(0, -1).trim()), 10000)
          : money(literal);
      } catch {
        return [];
      }
    }
    if (!amount || amount > balance) return [];
    balance -= amount;
    result.push({ name, amount, due, term });
  }
  return result;
}

export function initialContract(p: Project | undefined, o: Extraction): ContractData {
  const dates = o.phases
    .flatMap((r) => [r.start, r.end])
    .filter(Boolean)
    .sort();
  return {
    project: {
      name: p?.name ?? "",
      client: o.client || p?.client || "",
      address: o.address || p?.address || "",
      start: o.start || dates[0] || p?.start || "",
      end: o.end || dates.at(-1) || p?.end || "",
    },
    updateDates: false,
    phases: o.phases.map((r) => ({
      name: r.name,
      start: r.start,
      end: r.end,
      price: r.price,
      tasks: r.tasks,
      items: r.items,
      ceiling: r.ceiling,
      cost: null,
      phaseId: "",
      skip: false,
    })),
    budget: o.total !== null || o.phases.some((r) => r.price !== null || r.items?.length),
    total: o.total,
    terms: o.terms
      .map((t) => t.text)
      .join("\n")
      .slice(0, 2000),
  };
}
function ensure(ok: unknown, msg: string): asserts ok {
  if (!ok) throw Error(msg);
}

function importPlan(
  w: Workspace,
  d: ContractDraft,
  now: string,
  today: string,
  size: number,
  preview: ContractPreview,
): ContractReceipt {
  const data = contractData.parse(d.data);
  // Deterministic row IDs bind the reviewed operation graph to the applied records.
  let n = 0;
  const clock = { now, today, id: () => hash([d.id, n++]).slice(0, 32) };
  let pid = d.projectId;
  const dest = data.project;
  ensure(
    isoDate.safeParse(dest.start).success && isoDate.safeParse(dest.end).success && dest.end >= dest.start,
    "Confira o início e o término do contrato.",
  );

  if (!pid) {
    ensure(
      !w.projects.some(
        (p) =>
          normalized(p.name) === normalized(dest.name) ||
          (!!p.address &&
            normalized(p.address) === normalized(dest.address) &&
            normalized(p.client) === normalized(dest.client)),
      ),
      "Confira outra obra com o mesmo nome ou cliente e endereço.",
    );
    pid = applyOwner(w, "", "project.new", { ...dest, status: "Orçamento", description: "" }, clock);
    preview.effects.push("Nova obra · " + dest.name + " · " + dest.client);
  }
  const p = getProject(w, pid);
  ensure(
    normalized(p.client) === normalized(dest.client) &&
      normalized(p.address) === normalized(dest.address) &&
      p.name === dest.name,
    "Confira cliente, endereço e obra de destino.",
  );
  if (!d.projectId)
    p.files.push({ id: d.fileId, name: d.filename, hash: d.hash, size, mime: "application/pdf", day: today });
  const run = (type: string, value: unknown) => applyOwner(w, pid, type, value, clock);
  const receipt: ContractReceipt = {
    now,
    projectId: pid,
    fileId: d.fileId,
    revision: w.revision + 1,
    phaseIds: [],
    lineIds: [],
    taskIds: [],
  };
  if (data.amendment) {
    ensure(baseline(p), "A alteração exige um contrato aprovado.");
    const current = scope(p);
    const contractNames = new Set(data.phases.map((row) => normalized(row.name)));
    for (const phase of p.planning.phases) {
      if (!contractNames.has(normalized(phase.name)))
        preview.effects.push(`Etapa atual sem correspondência · ${phase.name}`);
    }

    preview.effects.push("Contrato vigente · " + brl(current.price) + " até " + day(p.end));
    for (const r of data.phases.filter((r) => !r.skip)) {
      const phase = p.planning.phases.find((f) => normalized(f.name) === normalized(r.name));
      if (!phase) preview.effects.push("Etapa ainda não cadastrada · " + r.name);
      else if (phase.start !== r.start || phase.end !== r.end)
        preview.effects.push(
          r.name + " · " + day(phase.start) + " – " + day(phase.end) + " → " + day(r.start) + " – " + day(r.end),
        );
    }
    if (data.total !== null && data.total !== current.price + data.amendment.price)
      preview.warnings.push(
        "O preço do documento difere do contrato com o adicional. Confira se o documento contém apenas o valor da alteração.",
      );
    preview.warnings.push(
      "Apenas o aditivo será preparado. Confira se o preço e os dias representam os acréscimos, não os totais.",
    );

    run("finance.change.add", { ...data.amendment, fileId: d.fileId, evidence: data.terms });
    preview.price = data.amendment.price;
    receipt.changeId = p.finance.changes.at(-1)?.id;
    preview.effects.push("Aditivo em rascunho · " + brl(data.amendment.price) + " · +" + data.amendment.days + " dias");
    return receipt;
  }
  ensure(!baseline(p), "Contrato já aprovado. Compare as condições e prepare um aditivo.");
  ensure(p.status !== "Entregue", "A obra já foi entregue.");
  const pending = p.finance.proposals.some((q) => q.status === "Aguardando");
  if (data.updateDates && (p.start !== dest.start || p.end !== dest.end)) {
    preview.effects.push(
      "Datas da obra · " + day(p.start) + " – " + day(p.end) + " → " + day(dest.start) + " – " + day(dest.end),
    );
    run("project.edit", {
      ...dest,
      client: p.client,
      address: p.address,
      status: p.status,
      description: p.description,
    });
  }
  if (dest.start !== p.start || dest.end !== p.end)
    preview.warnings.push("O prazo contratual difere do período da obra. As datas atuais da obra serão mantidas.");
  const rows = data.phases.filter((r) => !r.skip);
  if (data.budget && data.total && d.original.total !== null && data.total !== d.original.total)
    preview.warnings.push(`Preço corrigido pelo responsável · ${brl(d.original.total)} → ${brl(data.total)}.`);
  if (data.budget && data.total && d.installments?.length && total(d.installments.map((i) => i.amount)) !== data.total)
    preview.warnings.push("As parcelas não cobrem o valor total. Confira o saldo e as condições.");

  const distinct = new Set<string>();
  const linked = new Set<string>();
  const tasks = new Map<string, string>();
  const existingLines = p.finance.lines.length;
  // Subtotals check the document. Only the detail lines reach the budget.
  if (data.budget)
    for (const r of rows) {
      if (!r.items?.length) continue;
      const itemPrice = total(r.items.map((item) => item.price));
      ensure(cents.safeParse(itemPrice).success && itemPrice > 0, `Confira os preços dos itens de ${r.name}.`);
      ensure(
        r.price === null || r.price === itemPrice,
        `O preço de ${r.name} diverge da soma dos itens (${brl(itemPrice)}).`,
      );
      r.price = itemPrice;
      const itemCost = total(r.items.map((item) => item.cost ?? 0));
      ensure(
        r.cost === null || (r.items.every((item) => item.cost !== null) && r.cost === itemCost),
        `O custo de ${r.name} precisa coincidir com todos os custos dos itens, ou ficar em branco.`,
      );
    }
  const general = data.budget && rows.every((r) => r.price === null);
  function addLine(name: string, price: number, cost: number | null, phaseId: string) {
    ensure(
      !p.finance.lines.some((l) => l.phaseId === phaseId && normalized(l.name) === normalized(name)),
      "Item já orçado. Confira o vínculo e os valores.",
    );
    run("finance.line.add", {
      name,
      mode: "fixed",
      quantity: 1,
      unit: "serviço",
      unitCost: cost ?? 0,
      costUnknown: cost === null ? true : undefined,
      unitPrice: price,
      phaseId,
      source: "Contrato · " + d.filename,
    });
    receipt.lineIds.push(p.finance.lines[p.finance.lines.length - 1].id);
    preview.effects.push(
      "Orçamento · " + name + " · " + brl(price) + (cost === null ? " · custo a informar" : " · custo " + brl(cost)),
    );
  }
  if (data.budget) {
    ensure(data.total !== null && data.total > 0, "Informe o preço total do contrato.");
    if (existingLines)
      preview.warnings.push("O orçamento atual contém outros itens. Confira o total após os acréscimos.");
    if (!general) {
      ensure(
        rows.every((r) => r.price !== null),
        "Informe todos os preços ou mantenha apenas o total geral.",
      );
      const difference = data.total - total(rows.map((r) => r.price ?? 0));
      ensure(!difference, "Os preços das etapas divergem do total em " + brl(Math.abs(difference)) + ".");
    } else {
      ensure(!rows.some((r) => r.cost !== null), "Confira os custos por etapa antes de usar apenas o preço global.");
      addLine("Contrato global", data.total, null, "");
    }
  }
  for (const r of rows) {
    ensure(!distinct.has(normalized(r.name)), "Confira as etapas com nomes repetidos.");
    distinct.add(normalized(r.name));
    let id = r.phaseId;
    if (id) {
      const found = p.planning.phases.find((f) => f.id === id);
      ensure(
        found && found.start === r.start && found.end === r.end && !linked.has(id),
        "Confira o vínculo e as datas da etapa existente.",
      );
      linked.add(id);
      preview.effects.push("Vincular " + r.name + " → " + found.name);
    } else {
      ensure(
        !p.planning.phases.some((f) => normalized(f.name) === normalized(r.name)),
        "Etapa já cadastrada. Vincule a etapa existente.",
      );
      run("plan.phase.save", { name: r.name, start: r.start, end: r.end });
      id = p.planning.phases[p.planning.phases.length - 1].id;
      preview.effects.push("Etapa · " + r.name + " · " + day(r.start) + " – " + day(r.end));
    }
    if (r.start < p.start || r.end > p.end) preview.warnings.push(r.name + " fora do prazo da obra.");
    receipt.phaseIds.push(id);
    for (const t of r.tasks ?? []) {
      ensure(
        t.start >= r.start &&
          t.end <= r.end &&
          !tasks.has(t.name) &&
          !p.planning.tasks.some((a) => a.phaseId === id && normalized(a.name) === normalized(t.name)),
        "Confira as datas e os nomes das tarefas.",
      );
      const dependencies = t.dependencies.map((name) => {
        const dep = tasks.get(name);
        ensure(dep, "Dependência ausente. Informe a tarefa anterior primeiro.");
        return dep;
      });
      run("plan.task.save", { ...t, phaseId: id, dependencies });
      const task = p.planning.tasks[p.planning.tasks.length - 1];
      ensure(task.start === t.start && task.end === t.end, "A dependência desloca a tarefa. Confira as datas.");
      tasks.set(t.name, task.id);
      receipt.taskIds.push(task.id);
      preview.effects.push("Tarefa · " + task.name + " · " + day(t.start) + " – " + day(t.end));
    }
    if (data.budget && r.ceiling != null) {
      p.finance.costCeilings ??= [];
      const existing = p.finance.costCeilings.find((c) => c.phaseId === id);
      ensure(
        !existing || existing.limit === r.ceiling,
        `Já existe um limite de custo diferente em ${r.name}. Confira o contrato anterior.`,
      );
      if (!existing) p.finance.costCeilings.push({ phaseId: id, limit: r.ceiling, source: d.fileId });
      preview.effects.push(`Limite privado · ${r.name} · ${brl(r.ceiling)}`);
      const known = r.items?.length ? total(r.items.map((item) => item.cost ?? 0)) : r.cost;
      if (known !== null && known > r.ceiling)
        preview.warnings.push(`Custo de ${r.name} acima do limite em ${brl(known - r.ceiling)}.`);
    }
    if (data.budget && !general && r.price !== null) {
      if (r.items?.length) for (const item of r.items) addLine(item.name, item.price, item.cost, id);
      else addLine(r.name, r.price, r.cost, id);
    }
  }
  ensure(
    receipt.lineIds.length || receipt.taskIds.length || rows.some((r) => !r.phaseId),
    "Nenhuma linha nova para aplicar.",
  );
  if (pending && !p.finance.proposals.some((q) => q.status === "Aguardando"))
    preview.warnings.push("A proposta em análise será retirada do portal.");
  // Keep server-derived subtotals in the receipt and in the reviewed digest.
  d.data = data;
  preview.price = quoteTotals(p.finance.lines).price;
  return receipt;
}

export function previewContract(
  w: Workspace,
  d: ContractDraft,
  now: string,
  today: string,
  size: number,
  link: string | undefined,
) {
  const before = d.projectId ? portal(getProject(w, d.projectId), w.business) : null;
  const preview: ContractPreview = {
    revision: w.revision,
    digest: "",
    warnings: [...d.original.warnings],
    errors: [],
    effects: [],
    visible: false,
    before,
    after: null,
    price: 0,
  };
  let receipt: ContractReceipt | undefined;
  try {
    receipt = importPlan(w, d, now, today, size, preview);
    preview.after = portal(getProject(w, receipt.projectId), w.business);
    preview.visible = !!link && hash(preview.after) !== hash(before);
    preview.digest = hash([d.id, d.projectId, d.hash, d.annexes, d.data, preview, today, link]);
  } catch (error) {
    if (error instanceof z.ZodError) preview.errors.push("Confira os campos obrigatórios e as datas.");
    else if (error instanceof Error && error.constructor === Error) preview.errors.push(error.message);
    else throw error;
  }
  return { preview, receipt };
}

export function agreementHash(p: Project, business: string) {
  return hash([quoteHeader(p, business), p.finance.lines, p.finance.proposals]);
}
export function acceptContract(
  p: Project,
  business: string,
  d: ContractDraft,
  input: { signed: string; due: string; proof: string },
  today: string,
  now: string,
) {
  const r = d.receipt;
  ensure(
    r &&
      r.agreementHash === agreementHash(p, business) &&
      r.projectId === p.id &&
      d.data.budget &&
      r.lineIds.length &&
      r.lineIds.length === p.finance.lines.length &&
      p.finance.lines.every((l) => r.lineIds.includes(l.id)) &&
      !r.accepted,
    "Confira a versão importada e todos os itens do orçamento.",
  );
  ensure(
    !p.finance.proposals.some((q) => q.status === "Aguardando" || q.status === "Aprovada"),
    "Há outra proposta ou contrato vigente.",
  );
  ensure(
    input.signed <= today && quoteTotals(p.finance.lines).price === d.data.total,
    "Confira a data da assinatura e o valor acordado.",
  );
  const version = p.finance.proposals.length + 1;
  p.finance.proposals.push({
    version,
    created: now,
    status: "Aprovada",
    terms: d.data.terms,
    due: input.due,
    // Contract dates remain fixed even if the owner kept different working dates.
    header: { ...quoteHeader(p, business), start: d.data.project.start, end: d.data.project.end },
    lines: structuredClone(p.finance.lines),
    external: { signed: input.signed, fileId: d.fileId, hash: d.hash },
    decision: { who: "owner", when: now, proof: input.proof },
  });
  if (p.status === "Orçamento") p.status = "Em andamento";
  r.accepted = { version, proof: input.proof, signed: input.signed };
}

export function makeDraft(
  p: Project | undefined,
  fileId: string,
  filename: string,
  digest: string,
  o: Extraction,
  time: number,
): ContractDraft {
  const data = initialContract(p, o);
  return {
    id: randomUUID(),
    projectId: p?.id ?? "",
    fileId,
    filename,
    hash: digest,
    version: 1,
    expires: time + 7 * 86400000,
    original: o,
    data,
    installments: installments(data),
  };
}
