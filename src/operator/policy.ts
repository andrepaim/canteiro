import { createHash } from "node:crypto";
import { prepare } from "../agent/tools.ts";
import { conversationEvidence, deliveryEvidence, progressEvidence } from "../application/evidence.ts";
import { day, distance, money } from "../domain/common.ts";
import type { Project, Workspace } from "../domain/types.ts";
import { accounts, manualMatches, partyKey } from "../finance/accounting.ts";
import { baseline } from "../finance/contracts.ts";
import { invoiceMatches, pendingInvoices } from "../finance/reconcile.ts";
import { pendingDependencies } from "../planning/calendar.ts";
import { inventory } from "../planning/resources.ts";
import { amount, normalized, task, worker } from "../planning/rules.ts";
import { capabilities, type Operation, permission, type Rule, type Rules } from "./registry.ts";
import type { Decision } from "./types.ts";

type Data = Operation["data"];
function payment(p: Project, id: unknown) {
  const entry = p.inbox.entries.find((e) => e.id === id && e.status === "Pendente" && e.origin === "Saldo");
  const queued = p.automation?.queue?.find((e) => e.ref === id && e.origin === "Saldo");
  const s = entry?.original ?? queued?.suggestion;
  return s?.kind === "payment" ? s : undefined;
}

// Resolve the operation from its effects, never from an identifier supplied by the model.
// A compound task edit must be submitted as individually authorized changes.
export function resolveKey(command: string, d: Data, p: Project): string | undefined {
  const plan = p.planning;
  if ("whatsapp" in d) return;
  switch (command) {
    case "plan.phase.save":
    case "plan.room.save":
    case "plan.service.save":
    case "plan.material.save":
    case "plan.supplier.save":
      return command.split(".")[1] + (d.id ? ".edit" : ".create");
    case "plan.worker.save": {
      const previous = plan.workers.find((w) => w.id === d.id);
      if (d.hired && !previous?.hired) {
        if (!previous) return;
        const proposed = worker.safeParse(d);
        if (
          !proposed.success ||
          JSON.stringify(worker.strip().parse({ ...previous, hired: true })) !== JSON.stringify(proposed.data)
        )
          return;
        return "worker.hire";
      }
      return d.id ? "worker.edit" : "worker.create";
    }
    case "plan.worker.log":
      return plan.workers.find((w) => w.id === d.workerId)?.basis === "Diária" ? "work.day" : "work.other";
    case "plan.quote.answer": {
      const q = plan.materials.find((m) => m.id === d.materialId)?.quotes.find((q) => q.id === d.quoteId);
      return q?.unitCost === null ? "quote.record" : "quote.edit";
    }
    case "plan.material.move": {
      if (d.kind === "Consumo") return "material.consume";
      if (d.kind === "Devolução") return "material.return";
      const m = plan.materials.find((m) => m.id === d.materialId);
      if (!m?.order || d.kind !== "Recebimento") return;
      const remaining = inventory(m).remaining;
      if (typeof d.quantity !== "number" || d.quantity <= 0 || d.quantity > remaining) return;
      return d.quantity === remaining ? "delivery.full" : "delivery.partial";
    }
    case "plan.task.save": {
      const parsed = task.safeParse(d);
      if (!parsed.success) return;
      const next = parsed.data;
      if (!next.id) return next.progress || next.workerId || next.dependencies.length ? undefined : "task.create";
      const old = plan.tasks.find((t) => t.id === next.id);
      if (!old || old.progress !== next.progress) return;
      const changed = Object.keys(next).filter(
        (k) => JSON.stringify(old[k as keyof typeof old]) !== JSON.stringify(next[k as keyof typeof next]),
      );
      if (changed.includes("workerId")) return changed.length === 1 ? "task.assign" : undefined;
      if (changed.includes("dependencies")) return changed.length === 1 ? "task.dependencies" : undefined;
      if (next.end > old.end) return;
      return "task.update";
    }
    case "plan.task.progress": {
      const t = plan.tasks.find((t) => t.id === d.taskId);
      if (!t || typeof d.progress !== "number") return;
      return d.progress > t.progress ? "task.progress.increase" : "task.progress.decrease";
    }
    case "site.note":
      return d.published === false
        ? Array.isArray(d.files) && d.files.length
          ? "diary.attach"
          : "diary.private"
        : undefined;
    case "site.warranty":
      return d.published === false ? "warranty.create" : undefined;
    case "site.publish":
      return d.published ? "site.publish" : "site.unpublish";
    case "finance.payment":
      return d.direction === "in" ? "payment.in" : "payment.out";
    case "finance.reconcile": {
      if (!Array.isArray(d.parts) || !d.parts.length) return;
      if (d.parts.length > 1) return "reconcile.split";
      const s = payment(p, d.id);
      return s && `reconcile.${s.direction}`;
    }
    default:
      return capabilities.find((c) => c.command === command)?.key;
  }
}
type Facts = { cost?: number; quantity?: number; filter?: string };
const same = (a: string, b: string) => !!partyKey(a) && partyKey(a) === partyKey(b);
const hash = (id: string) => createHash("sha256").update(id).digest("hex");
const empty = (v: unknown) => v === undefined || v === "" || (Array.isArray(v) && !v.length);
// Match complete words. A name such as "Ana" must not match "Mariana".
function mentioned(text: string, value: unknown) {
  if (typeof value !== "string" || !value.trim()) return false;
  const needle = normalized(value);
  let start = 0;
  while (start < text.length) {
    const at = text.indexOf(needle, start);
    if (at < 0) return false;
    if (!/[\p{L}\d]/u.test(text[at - 1] ?? "") && !/[\p{L}\d]/u.test(text[at + needle.length] ?? "")) return true;
    start = at + 1;
  }
  return false;
}
function citedDate(text: string, value: unknown) {
  return typeof value === "string" && (mentioned(text, day(value)) || mentioned(text, value));
}
const only = (v: unknown, expected: string) => Array.isArray(v) && v.length === 1 && v[0] === expected;

function verified(w: Workspace, p: Project, op: Operation, rule: Rule, today: string): Facts | undefined {
  const { key, data: d, evidence } = op;
  // One authoritative record per automatic effect. Multi-source claims need review.
  if (evidence.length !== 1) return;
  const ref = evidence[0];
  const file = p.files.find((f) => f.id === ref);
  const meta = file?.intake;
  const plan = p.planning;
  const queue = p.automation?.queue ?? [];
  const source = queue.find((m) => m.ref === ref);
  const origin = file ? "Arquivo" : source?.origin;
  if (!origin || (rule.sources?.length && !rule.sources.some((s) => s === origin))) return;
  if (file) {
    if (file.day > today || !file.hash || (meta && meta.hash !== file.hash)) return;
    if (
      w.projects.some(
        (job) => job.id !== p.id && job.files.some((other) => (other.hash ?? other.intake?.hash) === file.hash),
      )
    )
      return;
    if (
      meta &&
      /\b(ilegivel|duvida|incerto|incerta|divergente|cancelado|cancelada|estorno|rascunho)\b/.test(
        normalized(meta.description),
      )
    )
      return;
    switch (key) {
      case "contract.draft":
      case "plan.draft":
        if (
          d.fileId === ref &&
          file.mime === "application/pdf" &&
          typeof d.pages === "number" &&
          Number.isInteger(d.pages) &&
          d.pages > 0
        )
          return { quantity: d.pages };
        return;
      case "expense.create": {
        if (
          !meta ||
          d.fileId !== ref ||
          !meta.amount ||
          meta.amount !== d.amount ||
          typeof d.party !== "string" ||
          !same(d.party, meta.party) ||
          typeof d.name !== "string" ||
          !mentioned(normalized(meta.description), d.name) ||
          !empty(d.phaseId) ||
          meta.linked ||
          d.reimbursable
        )
          return;
        if (
          !["Nota fiscal", "Comprovante"].includes(meta.category) ||
          typeof d.due !== "string" ||
          !citedDate(meta.description, d.due)
        )
          return;
        if (
          p.finance.bills.some(
            (b) =>
              b.fileId === ref ||
              (!b.cancelled && same(b.party, meta.party) && b.due === d.due && same(b.name, String(d.name))),
          ) ||
          p.files.some((other) => other !== file && (other.hash ?? other.intake?.hash) === file.hash) ||
          invoiceMatches(p, ref).length ||
          p.finance.payments.some((tx) => tx.fileId === ref)
        )
          return;
        return { cost: meta.amount, filter: meta.party };
      }
      case "invoice.link": {
        if (!meta || d.fileId !== ref || !meta.amount || !pendingInvoices(p).some((f) => f.id === ref)) return;
        const matches = invoiceMatches(p, ref);
        if (matches.length === 1 && matches[0].id === d.targetId && matches[0].open > 0)
          return { cost: meta.amount, filter: meta.party };
        return;
      }
      case "warranty.create": {
        if (
          meta?.category !== "Garantia" ||
          !only(d.files, ref) ||
          typeof d.provider !== "string" ||
          typeof d.until !== "string" ||
          !same(d.provider, meta.party) ||
          d.until < today ||
          (!empty(d.reminder) && (typeof d.reminder !== "string" || d.reminder > d.until || d.reminder < today)) ||
          typeof d.title !== "string"
        )
          return;
        if (
          !mentioned(normalized(meta.description), d.title) ||
          !citedDate(meta.description, d.until) ||
          p.site.warranties.some((w) => w.files.includes(ref))
        )
          return;
        return { filter: meta.party };
      }
      case "amendment.draft": {
        if (
          !baseline(p) ||
          meta?.category !== "Contrato" ||
          d.fileId !== ref ||
          !meta.amount ||
          meta.amount !== d.price ||
          typeof d.days !== "number" ||
          (!empty(d.evidence) && d.evidence !== meta.description) ||
          typeof d.title !== "string" ||
          d.cost !== 0 ||
          p.finance.changes.some((c) => c.fileId === ref)
        )
          return;
        if (
          !mentioned(normalized(meta.description), d.title) ||
          !mentioned(normalized(meta.description), `+${d.days} dias`) ||
          !meta.description.includes("sem custo")
        )
          return;
        return { cost: meta.amount, quantity: d.days };
      }
      default:
        return;
    }
  }
  if (
    !source ||
    source.day > today ||
    distance(source.day, today) >= (w.defaults?.retention ?? 14) ||
    source.source?.missing ||
    p.inbox.entries.some((e) => e.ref === ref)
  )
    return;
  const scope = p.automation?.rules;
  if (!scope) return;
  if (origin === "Saldo") {
    const s = payment(p, d.id);
    if (
      !s ||
      key !== `reconcile.${s.direction}` ||
      !scope.account ||
      scope.account !== p.connections?.account?.id ||
      ref !== d.id ||
      s.sourceId !== ref ||
      s.day !== source.day ||
      !s.amount ||
      !empty(d.fileIds) ||
      !empty(d.messageRefs)
    )
      return;
    if (
      !Array.isArray(d.parts) ||
      d.parts.length !== 1 ||
      d.parts[0]?.amount !== s.amount ||
      /estorn|devolu|chargeback/i.test(s.memo)
    )
      return;
    const matches = w.projects.flatMap((q) =>
      accounts(q)
        .filter((a) => a.direction === s.direction && a.open === s.amount && same(a.party, s.party))
        .map((a) => ({ project: q.id, id: a.id })),
    );
    if (matches.length !== 1 || matches[0].id !== d.parts[0].targetId || matches[0].project !== p.id) return;
    if (
      w.projects.some(
        (q) =>
          manualMatches(q, s).length ||
          q.finance.payments.some(
            (t) => t.sourceId === ref || (t.reversal && same(t.party, s.party) && t.amount === s.amount),
          ) ||
          q.inbox.entries.some((e) => e.ref === ref),
      )
    )
      return;
    return { cost: s.amount, filter: s.party };
  }
  if (
    origin !== "WhatsApp" ||
    !source.source ||
    !p.connections?.chats.some((c) => hash(c.id) === source.source?.thread) ||
    !scope.chats.some((id) => hash(id) === source.source?.thread) ||
    queue.some((m) => m.source?.reply === ref)
  )
    return;
  const text = normalized(source.text);
  if (
    /\b(nao|estorno|cancelado|engano|desconsidere|correcao|errado|corrigindo|retificando|nunca|previsao)\b/.test(text)
  )
    return;
  const has = (value: unknown) => mentioned(text, value);
  const date = (v: unknown) => citedDate(text, v);
  const price = (n: unknown) => {
    const prices = Array.from(text.matchAll(/r\$\s*([0-9.,]*\d)/g));
    return prices.length === 1 && money(prices[0][1]) === n;
  };
  const units = (n: number, unit: string) =>
    Array.from(text.matchAll(/(?:^|\s)(\d+(?:[.,]\d+)?)\s+([\p{L}²³0-9]+)/gu))
      .filter(([, , u]) => u.replace(/s$/, "") === normalized(unit).replace(/s$/, ""))
      .map(([, q]) => Number(q.replace(",", ".")))
      .join(",") === String(n);
  const owned = source.source.owner;
  const tasks = plan.tasks;
  // Words from an instruction, a question or a future intention do not
  // establish that an operational event has actually happened.
  if (
    ["delivery.full", "delivery.partial", "work.day", "task.progress.increase", "task.delay"].includes(key) &&
    /[?]|\b(talvez|pretendo|planejo|vamos|meta|amanha|previsto|prevista|possivel|sera|pode)\b/.test(text)
  )
    return;
  switch (key) {
    case "delivery.full":
    case "delivery.partial": {
      if (d.day !== source.day || (!empty(d.note) && d.note !== source.text)) return;
      const orders = deliveryEvidence(p, source, conversationEvidence(p, [source])).orders;
      const order = orders.get("O1");
      const m = plan.materials.find((m) => m.id === d.materialId);
      if (!m?.order || orders.size !== 1 || order?.id !== d.materialId || typeof d.quantity !== "number") return;
      const supplier = plan.suppliers.find((s) => s.id === m.quotes.find((q) => q.id === m.order?.quoteId)?.supplierId);
      if (
        !supplier ||
        !prepare(p, "delivery", [source], today).validate({
          kind: "delivery",
          order: "O1",
          quantity: d.quantity,
          reason: "Registro conferido",
          evidence: ["M1"],
        }).candidate
      )
        return;
      const { delivered, returned } = inventory(m);
      const actual = delivered - returned;
      // Charge the same cumulative centavo delta used by materialCost.
      return {
        filter: supplier.name,
        cost: amount(actual + d.quantity, m.order.unitCost) - amount(actual, m.order.unitCost),
        quantity: d.quantity,
      };
    }
    case "task.progress.increase": {
      const job = tasks.find((t) => t.id === d.taskId);
      if (
        !job ||
        pendingDependencies(plan, job).length ||
        typeof d.progress !== "number" ||
        (d.progress === 100 && !rule.allowCompletion)
      )
        return;
      const list = progressEvidence(p, conversationEvidence(p, [source])).jobs;
      const taskRef = Array.from(list.keys()).find((k) => list.get(k)?.id === job.id);
      if (
        !prepare(p, "progress", [source], today).validate({
          kind: "progress",
          task: taskRef,
          progress: d.progress,
          evidence: ["M1"],
          reason: "Avanço conferido",
        }).candidate
      )
        return;
      return { filter: source.author, quantity: d.progress - job.progress };
    }
    case "followup.create":
    case "reminder.create": {
      if (
        !has(d.title) ||
        d.detail !== source.text ||
        (!empty(d.owner) && !has(d.owner)) ||
        (!empty(d.due) && !date(d.due)) ||
        typeof d.title !== "string" ||
        typeof d.category !== "string"
      )
        return;
      if (p.inbox.followups?.some((f) => !f.done && same(f.title, String(d.title)))) return;
      if (
        !/\b(restante|pendente|consultar|confirmar|acompanhar|aguardando|enviar|entregar|cotar|orcamento|prazo|sexta|amanha|falta|providenciar|retorno|lembrar)\b/.test(
          text,
        )
      )
        return;
      if (key === "reminder.create" && typeof d.due === "string" && d.due >= today)
        return { quantity: distance(today, d.due) };
      if (key === "followup.create" && !d.due) return { filter: d.category };
      return;
    }
    case "diary.private":
      if (
        d.day === source.day &&
        d.text === source.text &&
        empty(d.next) &&
        empty(d.phaseId) &&
        !source.source.media &&
        !p.site.notes.some((n) => n.text === source.text && n.day === source.day)
      )
        return { quantity: distance(source.day, today) };
      return;
    case "file.archive":
      if (
        d.ref === ref &&
        source.source.media &&
        typeof d.category === "string" &&
        typeof d.size === "number" &&
        d.size > 0 &&
        !p.files.some((f) => f.intake?.refs.includes(ref))
      )
        return { filter: d.category, quantity: d.size / 1024 };
      return;
    case "issue.create":
      if (
        has(d.title) &&
        d.detail === source.text &&
        empty(d.files) &&
        empty(d.owner) &&
        empty(d.due) &&
        !p.site.issues.some((i) => same(i.title, String(d.title))) &&
        /\b(pendencia|problema|defeito|vazamento|quebrou|quebrado)\b/.test(text)
      )
        return {};
      return;
    case "supplier.create":
      if (
        owned &&
        has(d.name) &&
        has(d.contact) &&
        text.includes("fornecedor") &&
        !plan.suppliers.some((s) => same(s.name, String(d.name)) || s.contact === d.contact)
      )
        return {};
      return;
    case "worker.create":
      if (
        owned &&
        has(d.name) &&
        has(d.role) &&
        has(d.kind) &&
        typeof d.quantity === "number" &&
        typeof d.rate === "number" &&
        typeof d.basis === "string" &&
        units(d.quantity, d.basis) &&
        date(d.due) &&
        price(d.rate) &&
        !d.hired &&
        empty(d.phaseId) &&
        !d.reimbursable &&
        !plan.workers.some((worker) => same(worker.name, String(d.name)))
      )
        return { cost: amount(d.quantity, d.rate), filter: String(d.role), quantity: d.quantity };
      return;
    case "material.create":
      if (
        owned &&
        has(d.name) &&
        typeof d.unit === "string" &&
        typeof d.quantity === "number" &&
        units(d.quantity, d.unit) &&
        typeof d.unitCost === "number" &&
        price(d.unitCost) &&
        empty(d.phaseId) &&
        !d.reimbursable &&
        !plan.materials.some((m) => same(m.name, String(d.name)))
      )
        return { cost: amount(d.quantity, d.unitCost), filter: d.unit, quantity: d.quantity };
      return;
    case "work.day": {
      const worker = plan.workers.find((w) => w.id === d.workerId);
      if (
        !worker ||
        !owned ||
        !has(worker.name) ||
        worker.logs.some((l) => l.day === d.day) ||
        !date(d.day) ||
        typeof d.day !== "string" ||
        d.day > today ||
        typeof d.quantity !== "number" ||
        d.quantity > 1 ||
        !units(d.quantity, "diária") ||
        (!empty(d.note) && d.note !== source.text)
      )
        return;
      return { filter: worker.name, quantity: d.quantity, cost: amount(d.quantity, worker.rate) };
    }
    case "quote.record": {
      const m = plan.materials.find((m) => m.id === d.materialId);
      const q = m?.quotes.find((q) => q.id === d.quoteId);
      const s = plan.suppliers.find((s) => s.id === q?.supplierId);
      if (
        !s ||
        !m ||
        m.order ||
        plan.materials.some(
          (other) =>
            other !== m &&
            !other.order &&
            same(other.name, m.name) &&
            other.quotes.some((q) => q.supplierId === s.id && q.unitCost === null),
        ) ||
        !q ||
        q.unitCost !== null ||
        !has(m.name) ||
        !has(m.unit) ||
        !date(d.expected) ||
        typeof d.unitCost !== "number" ||
        !price(d.unitCost) ||
        owned
      )
        return;
      if (
        !p.connections?.chats.some(
          (c) => c.kind === "dm" && hash(c.id) === source.source?.thread && c.person === `supplier:${s.id}`,
        )
      )
        return;
      return { filter: s.name, cost: amount(m.quantity, d.unitCost) };
    }
    case "task.create":
    case "task.update": {
      const next = task.parse(d);
      const phase = plan.phases.find((f) => f.id === next.phaseId);
      if (
        !owned ||
        !phase ||
        !has(phase.name) ||
        !has(next.name) ||
        !date(next.start) ||
        !date(next.end) ||
        next.start < phase.start ||
        next.end > phase.end ||
        next.workerId ||
        next.dependencies.length ||
        next.progress ||
        next.serviceId ||
        next.roomId ||
        tasks.some(
          (t) => t.id !== next.id && (same(t.name, next.name) || (!!next.id && t.dependencies.includes(next.id))),
        )
      )
        return;
      const old = tasks.find((t) => t.id === next.id);
      if (key === "task.create") return { filter: phase.name, quantity: distance(next.start, next.end) + 1 };
      if (
        old &&
        old.phaseId === next.phaseId &&
        !old.serviceId &&
        !old.roomId &&
        has(old.name) &&
        !tasks.some((other) => other.id !== old.id && same(other.name, old.name))
      )
        return {
          filter: phase.name,
          quantity: Math.max(Math.abs(distance(old.start, next.start)), Math.abs(distance(old.end, next.end))),
        };
      return;
    }
    case "task.delay": {
      const job = tasks.find((t) => t.id === d.taskId);
      if (
        !job ||
        !has(job.name) ||
        !date(d.end) ||
        typeof d.end !== "string" ||
        job.progress === 100 ||
        d.end <= job.end ||
        d.end > p.end ||
        !/\b(atraso|atrasou|adiado|prorrogado)\b/.test(text)
      )
        return;
      const end = d.end;
      if (
        tasks.some(
          (t) => t.id !== job.id && (same(t.name, job.name) || (t.dependencies.includes(job.id) && t.start <= end)),
        )
      )
        return;
      const worker = plan.workers.find((w) => w.id === job.workerId);
      if (
        worker &&
        w.projects.some((q) =>
          q.planning.tasks.some(
            (t) =>
              t.id !== job.id &&
              t.start <= end &&
              t.end >= job.start &&
              q.planning.workers.some((o) => o.id === t.workerId && same(o.name, worker.name)),
          ),
        )
      )
        return;
      return { filter: plan.phases.find((f) => f.id === job.phaseId)?.name, quantity: distance(job.end, end) };
    }
    default:
      return;
  }
}

export function evaluate(
  w: Workspace,
  p: Project,
  op: Operation,
  rules: Rules,
  today: string,
  scheduled: boolean,
  usage: { count: number; amount: number },
): Decision {
  const deny = (reason: string): Decision => ({ decision: "deny", reason, amount: 0 });
  const review = (reason: string, amount = 0): Decision => ({ decision: "review", reason, amount });
  const { key, data: d } = op;
  const cap = capabilities.find((c) => c.key === key);
  const mode = permission(key, rules, today, scheduled);
  if (!cap || mode === "off" || mode === "read") return deny("Ação desativada ou consulta necessária não autorizada.");
  if (w.defaults?.paused || (scheduled && ["Pausada", "Entregue"].includes(p.status)))
    return deny("Automação pausada.");
  if (cap.command && resolveKey(cap.command, d, p) !== key) return deny("A alteração exige outra permissão.");
  if ((key === "followup.create" && d.due) || (key === "reminder.create" && !d.due))
    return deny("Confira a permissão de lembrete.");
  for (const id of op.evidence) {
    const item =
      p.automation?.queue?.find((m) => m.ref === id) ??
      p.inbox.entries.find((e) => e.ref === id && e.status === "Pendente");
    const read = p.files.some((f) => f.id === id)
      ? "documents.read"
      : item?.origin === "Saldo"
        ? "saldo.read"
        : item
          ? "messages.read"
          : undefined;
    if (!read || item?.source?.missing || permission(read, rules, today, scheduled) !== "read")
      return deny("Evidência indisponível ou não autorizada.");
  }
  if (mode === "review") return review("Aprovação do responsável obrigatória.");
  const rule = rules[key];
  let facts: Facts | undefined;
  try {
    facts = verified(w, p, op, rule, today);
  } catch {
    facts = undefined;
  }
  if (!facts) return review("A evidência não confirma todos os requisitos da ação automática.");
  const value = facts.cost ?? 0;
  if (rule.filters?.length && (!facts.filter || !rule.filters.some((v) => same(v, facts.filter ?? ""))))
    return review("Fora do filtro autorizado.", value);
  if (
    rule.maxQuantity !== undefined &&
    (facts.quantity === undefined ||
      !Number.isFinite(facts.quantity) ||
      facts.quantity < 0 ||
      facts.quantity > rule.maxQuantity)
  )
    return review("Quantidade fora do limite autorizado.", value);
  if (
    rule.amountLimit !== undefined &&
    (facts.cost === undefined ||
      !Number.isSafeInteger(value) ||
      value < 0 ||
      value > rule.amountLimit ||
      (key === "expense.create" && value === rule.amountLimit))
  )
    return review("Valor fora do limite autorizado.", value);
  if (
    usage.count >= (rule.dailyLimit ?? 0) ||
    (rule.dailyAmount !== undefined && value + usage.amount > rule.dailyAmount)
  )
    return review("Limite diário da ação atingido.", value);
  return { decision: "auto", reason: "Evidência e condições verificadas.", amount: value };
}
