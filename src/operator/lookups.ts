import { cashForecast, progress, financialPosition as summary } from "../application/assistant/queries.ts";
import { textFilter } from "../application/evidence.ts";
import { brl, day, isoDate } from "../domain/common.ts";
import type { Project, Workspace } from "../domain/types.ts";
import { accounts, partyKey } from "../finance/accounting.ts";
import { quoteTotals } from "../finance/contracts.ts";
import type { RecordSource } from "../intelligence/insights.ts";
import { conflicts, phases } from "../planning/calendar.ts";
import { inventory } from "../planning/resources.ts";
import type { ContractDraft } from "./contractTypes.ts";
import { permission, type Rules } from "./registry.ts";
import { clientReport, contractRows, history } from "./reportQueries.ts";
import type { Draft } from "./types.ts";

export type OperatorScope = {
  w: Workspace;
  p: Project;
  rules: Rules;
  today: string;
  scheduled: boolean;
  refs: string[];
  events?: unknown[];
  runs?: Draft[];
  contracts?: ContractDraft[];
};

const unavailable = "Fonte não autorizada ou indisponível nesta obra.";
const invalidReference = "Referência não consultada nesta solicitação.";

// Hold database keys on the server. A lookup can build hundreds of handles but
// only ones actually paged out to this run can be used in later calls.
function references() {
  const keys = new Map<string, string>();
  const values = new Map<string, { kind: string; id: string }>();
  const seen = new Set<string>();
  function handle(kind: string, id: string) {
    if (!id) return "";
    const key = JSON.stringify([kind, id]);
    let alias = keys.get(key);
    if (!alias) {
      alias = `R${keys.size + 1}`;
      keys.set(key, alias);
      values.set(alias, { kind, id });
    }
    return alias;
  }
  function reveal(row: object) {
    for (const [field, value] of Object.entries(row)) {
      if (/^(id|ref|party|author|\d+|[a-z]+Id)$/.test(field) && typeof value === "string" && values.has(value))
        seen.add(value);
      if (value && typeof value === "object") reveal(value);
    }
  }
  function resolve(alias: string, kind: string) {
    const ref = values.get(alias);
    if (!ref || !kind.split("|").includes(ref.kind) || !seen.has(alias)) throw Error(invalidReference);
    return ref.id;
  }
  return { handle, reveal, resolve };
}

export function lookups(scope: OperatorScope) {
  const { w, p, rules, today, scheduled, refs } = scope;
  const enabled = (key: string) => permission(key, rules, today, scheduled) === "read";
  const { handle: h, resolve, reveal } = references();
  const plan = p.planning;
  const { finance: f, site: s } = p;
  const targets = refs
    .filter((ref) => ref.startsWith("project:"))
    .map((ref) => {
      const target = w.projects.find((t) => t.id === ref.slice(8));
      if (!target || target.id === p.id || !enabled("portfolio.read")) throw Error(unavailable);
      return target;
    });
  const files = p.files.filter((file) => refs.includes(file.id));
  const pending = p.inbox.entries.filter((e) => e.status === "Pendente");
  const selected = refs
    .filter((ref) => !ref.startsWith("project:") && !files.some((file) => file.id === ref))
    .map((ref) => {
      const item = p.automation?.queue?.find((e) => e.ref === ref) ?? pending.find((e) => e.ref === ref);
      if (
        !item ||
        item.day > today ||
        item.source?.missing ||
        !enabled(item.origin === "Saldo" ? "saldo.read" : "messages.read")
      )
        throw Error(unavailable);
      return item;
    });
  if (files.length && !enabled("documents.read")) throw Error(unavailable);
  const redact = textFilter(p, selected, [
    w.business,
    ...p.finance.bills.map((b) => b.party),
    ...files.flatMap((t) => (t.intake?.party ? [t.intake.party] : [])),
    ...(p.connections?.chats.flatMap((c) => [c.id, c.name]) ?? []),
    p.connections?.account?.name ?? "",
    p.connections?.account?.id ?? "",
  ]);
  // The contact scrubber also strips long numbers. Keep civil dates and BRL
  // figures intact so a due date or unit price survives on the round trip.
  const clean = (s: string) =>
    s
      .split(/(\b\d{4}-\d{2}-\d{2}\b|\b\d{2}\/\d{2}\/\d{4}\b|R\$\s*\d{1,3}(?:\.\d{3})*,\d{2}\b)/gi)
      .map((part, i) => (i % 2 ? part : redact(part)))
      .join("");
  const label = (s: string) => clean(s).slice(0, 240);
  const names = new Map<string, string>();
  function party(name: string) {
    const key = partyKey(name);
    names.set(key, name);
    return h("party", key);
  }
  const originalParty = (value: string) => (/^R\d+$/.test(value) ? (names.get(resolve(value, "party")) ?? "") : value);
  // Use only the evidence selected and authorized above. Search never calls
  // page(), which would mark all candidates as seen for subsequent proposals.
  function selectedSources(section: "messages" | "saldo" | "documents"): RecordSource[] {
    if (!enabled(section + ".read")) throw Error(unavailable);
    if (section === "documents")
      return files.map((file) => ({
        title: "Arquivo · " + day(file.day),
        text: [label(file.name), file.intake?.category, label(file.intake?.description ?? "")]
          .filter(Boolean)
          .join(" · "),
        page: "documents",
      }));
    const result: RecordSource[] = [];
    for (const item of selected) {
      if (item.origin === "Saldo") {
        if (section !== "saldo" || item.suggestion.kind !== "payment") continue;
        const { direction, amount, day: date } = item.suggestion;
        result.push({
          title: "Saldo · " + day(date),
          text: (direction === "in" ? "Entrada " : "Saída ") + brl(amount),
          page: "finance",
        });
      } else if (section === "messages") {
        result.push({
          title: item.origin + " · " + day(item.day),
          text: clean(item.text).slice(0, 800),
          page: "inbox",
        });
      }
    }
    return result;
  }
  const dates = (s: string) =>
    Array.from(s.matchAll(/\b(?:\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4})\b/g), ([raw]) =>
      raw.includes("/") ? raw.split("/").reverse().join("-") : raw,
    )
      .filter((t) => isoDate.safeParse(t).success)
      .slice(0, 12);
  const mentions = (name: string) =>
    selected
      .filter(
        (t) =>
          t.origin === "WhatsApp" &&
          enabled("messages.read") &&
          name.length > 2 &&
          t.text.toLowerCase().includes(name.toLowerCase()),
      )
      .map((t) => t.day);
  const id = (kind: string, raw: string) => ({ id: h(kind, raw) });
  const alerts = plan.tasks.filter((t) => t.end < today && t.progress < 100).length;
  const unfinished = new Set(plan.tasks.filter((t) => t.progress < 100).map((t) => t.id));
  const rows: Record<string, () => object[]> = {
    "portfolio.read": () => [
      { status: p.status, start: p.start, end: p.end, progress: progress(p) },
      ...targets.map((t) => ({
        ...id("project", t.id),
        destination: targets.indexOf(t) + 1,
        status: t.status,
        start: t.start,
        end: t.end,
        progress: progress(t),
      })),
    ],
    "summary.read": () => [
      {
        status: p.status,
        start: p.start,
        end: p.end,
        progress: progress(p),
        lateTasks: alerts,
        ...(enabled("finance.read") ? { financial: summary(p) } : {}),
        ...(enabled("issues.read") ? { openIssues: s.issues.filter((t) => !t.resolved).length } : {}),
        ...(enabled("orders.read")
          ? {
              lateOrders: plan.materials.filter(
                (m) => m.order && m.order.expected < today && inventory(m).remaining > 0,
              ).length,
            }
          : {}),
        ...(enabled("inbox.read") ? { pending: pending.length } : {}),
      },
    ],
    "plan.read": () => [
      ...plan.rooms.map((r) => ({ ...id("room", r.id), kind: "room", name: label(r.name) })),
      ...plan.services.map((r) => ({
        ...id("service", r.id),
        kind: "service",
        name: label(r.name),
        phaseId: h("phase", r.phaseId),
        roomId: h("room", r.roomId),
      })),
    ],
    "phases.read": () =>
      phases(p).map((t) => ({
        ...id("phase", t.id),
        name: label(t.name),
        start: t.start,
        end: t.end,
        progress: t.progress,
      })),
    "tasks.read": () =>
      plan.tasks.map((t) => ({
        ...id("task", t.id),
        name: label(t.name),
        phaseId: h("phase", t.phaseId),
        start: t.start,
        end: t.end,
        progress: t.progress,
        dependencies: t.dependencies.slice(0, 20).map((d) => h("task", d)),
        blocked: t.dependencies.some((d) => unfinished.has(d)),
        ...(enabled("workers.read") && t.workerId ? { workerId: h("worker", t.workerId) } : {}),
      })),
    "schedule.read": () => [
      {
        start: p.start,
        end: p.end,
        progress: progress(p),
        lateTasks: alerts,
        openTasks: unfinished.size,
        blockedTasks: plan.tasks.filter((t) => t.dependencies.some((d) => unfinished.has(d))).length,
        phasesPastDeadline: plan.phases.filter((t) => t.end > p.end).length,
        ...(enabled("team.read") && targets.length
          ? { assignmentConflicts: conflicts(p, { ...w, projects: [p, ...targets] }).length }
          : {}),
      },
    ],
    "materials.read": () =>
      plan.materials.map((m) => ({
        ...id("material", m.id),
        name: label(m.name),
        unit: label(m.unit),
        quantity: m.quantity,
        unitCost: m.unitCost,
        available: inventory(m).available,
      })),
    "suppliers.read": () =>
      plan.suppliers.map((t) => ({ ...id("supplier", t.id), party: party(t.name), mentionedOn: mentions(t.name) })),
    "orders.read": () =>
      plan.materials.flatMap((m) =>
        m.order
          ? [
              {
                materialId: h("material", m.id),
                name: label(m.name),
                unit: label(m.unit),
                quantity: m.quantity,
                expected: m.order.expected,
                remaining: inventory(m).remaining,
                supplierId: h("supplier", m.quotes.find((q) => q.id === m.order?.quoteId)?.supplierId ?? ""),
              },
            ]
          : [],
      ),
    "quotes.read": () =>
      plan.materials.flatMap((m) =>
        m.quotes.map((q) => ({
          ...id("quote", q.id),
          materialId: h("material", m.id),
          supplierId: h("supplier", q.supplierId),
          unitCost: q.unitCost,
          expected: q.expected,
          requested: q.requested,
        })),
      ),
    "team.read": () => [
      {
        professionals: plan.workers.length,
        hired: plan.workers.filter((t) => t.hired).length,
        assigned: plan.tasks.filter((t) => t.workerId).length,
      },
    ],
    "workers.read": () =>
      plan.workers.map((t) => ({
        ...id("worker", t.id),
        mentionedOn: mentions(t.name),
        role: label(t.role),
        basis: t.basis,
        rate: t.rate,
        unit: label(t.unit),
        quantity: t.quantity,
        hired: t.hired,
        due: t.due,
        worked: t.logs.reduce((sum, e) => sum + e.quantity, 0),
      })),
    "finance.read": () => {
      const { incoming, outgoing } = cashForecast(p, today);
      return [
        { ...summary(p), forecast30: { incoming, outgoing } },
        ...f.milestones.map((t) => ({ ...id("milestone", t.id), name: label(t.name), amount: t.amount, due: t.due })),
      ];
    },
    "bills.read": () =>
      accounts(p).map((t) => ({
        ...id("account", t.id),
        billId: f.bills.some((b) => `cost:${b.id}` === t.id) ? h("bill", t.id.slice(5)) : undefined,
        name: label(t.name),
        party: party(t.party),
        amount: t.amount,
        direction: t.direction,
        open: t.open,
        due: t.due,
      })),
    "payments.read": () =>
      f.payments.map((t) => ({
        ...id("payment", t.id),
        day: t.day,
        amount: t.amount,
        direction: t.direction,
        party: party(t.party),
        reversed: !!t.reversal,
      })),
    "budget.read": () => [
      { kind: "draftBudget", ...quoteTotals(f.lines) },
      ...f.proposals.map((q) => ({
        kind: "proposal",
        version: q.version,
        status: q.status,
        created: q.created,
        due: q.due,
        ...quoteTotals(q.lines),
      })),
      ...f.lines.map((t) => ({
        ...id("line", t.id),
        name: label(t.name),
        mode: t.mode,
        quantity: t.quantity,
        unit: label(t.unit),
        unitCost: t.costUnknown ? null : t.unitCost,
        unitPrice: t.unitPrice,
        rate: t.rate,
        phaseId: h("phase", t.phaseId),
      })),
    ],
    "changes.read": () =>
      f.changes.map((t) => ({
        ...id("change", t.id),
        version: t.version,
        status: t.status,
        title: label(t.title),
        days: t.days,
        price: t.price,
        cost: t.cost,
      })),
    "diary.read": () =>
      s.notes.map((t) => ({
        ...id("note", t.id),
        day: t.day,
        text: label(t.text),
        next: label(t.next),
        published: t.published,
      })),
    "handover.read": () => [
      {
        handover: s.handoverDay,
        openIssues: s.issues.filter((i) => !i.resolved).length,
        remainingTasks: plan.tasks.filter((t) => t.progress < 100).length,
      },
    ],
    "issues.read": () =>
      s.issues.map((t) => ({
        ...id("issue", t.id),
        day: t.day,
        title: label(t.title),
        detail: label(t.detail),
        due: t.due,
        resolved: t.resolved,
      })),
    "warranties.read": () =>
      s.warranties.map((t) => ({
        ...id("warranty", t.id),
        title: label(t.title),
        until: t.until,
        reminder: t.reminder,
        published: t.published,
      })),
    "inbox.read": () => [{ pending: pending.length, selected: selected.length }],
    "messages.read": () =>
      selected
        .filter((t) => t.origin !== "Saldo")
        .map((t) => ({
          ref: h("source", t.ref),
          origin: t.origin,
          day: t.day,
          author: party(t.author),
          text: clean(t.text).slice(0, 800),
          dates: dates(t.text),
          owner: t.source?.owner,
          media: t.source?.media,
          truncated: t.text.length > 800 || clean(t.text).length > 800,
        })),
    "saldo.read": () =>
      selected.flatMap((t) => {
        const bank = t.suggestion;
        if (t.origin !== "Saldo" || bank.kind !== "payment") return [];
        return [
          {
            ref: h("source", t.ref),
            ...id("bank", pending.find((i) => i.ref === t.ref)?.id ?? t.ref),
            amount: bank.amount,
            direction: bank.direction,
            day: bank.day,
            party: party(bank.party),
          },
        ];
      }),
    "followups.read": () =>
      (p.inbox.followups ?? []).map((t) => ({
        ...id("followup", t.id),
        title: label(t.title),
        category: t.category,
        due: t.due,
        done: !!t.done,
      })),
    "assistant.read": () =>
      p.inbox.briefs.map((t) => ({ created: t.created, method: t.method, phases: t.plan.phases.length })),
    "reports.read": () => clientReport(scope, label, enabled),
    "history.read": () => history(scope, enabled),
    "documents.read": () => [
      ...files.map((t) => ({
        ref: h("source", t.id),
        ...id("file", t.id),
        name: label(t.name),
        mime: t.mime,
        ...(permission("contract.apply", rules, today, scheduled) === "review" &&
        scope.contracts?.some((c) => !c.receipt && c.projectId === p.id && c.fileId === t.id)
          ? { draft: true }
          : {}),
        day: t.day,
        category: t.intake?.category,
        description: label(t.intake?.description ?? ""),
        dates: dates(t.intake?.description ?? ""),
        amount: t.intake?.amount,
        party: t.intake?.party ? party(t.intake.party) : undefined,
      })),
      ...contractRows(scope, label, enabled, h),
    ],
    "connections.read": () => [
      {
        hasChats: !!p.connections?.chats.length,
        hasAccount: !!p.connections?.account,
        lastRead: p.automation?.lastRead,
        failed: !!p.automation?.lastError,
      },
    ],
    "settings.read": () => [
      { paused: w.defaults?.paused ?? false, retention: w.defaults?.retention },
      ...Object.keys(rules)
        .filter((k) => permission(k, rules, today, scheduled) !== "off")
        .map((k) => ({ operation: k, mode: rules[k].mode })),
    ],
  };
  function page(key: string, offset: number) {
    if (!Object.hasOwn(rows, key) || !enabled(key)) throw Error(unavailable);
    const all = rows[key]();
    const items: object[] = [];
    let bytes = 0;
    for (const row of all.slice(offset, offset + 15)) {
      bytes += Buffer.byteLength(JSON.stringify(row));
      if (bytes > 3800) break;
      items.push(row);
      reveal(row);
    }
    const next = offset + items.length;
    return { items, total: all.length, next: next < all.length ? next : undefined };
  }
  return { keys: Object.keys(rows).filter(enabled), page, resolve, clean, selectedSources, party: originalParty };
}
