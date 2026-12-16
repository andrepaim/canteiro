import { createHash } from "node:crypto";
import { money } from "../domain/common.ts";
import type { Project, Suggestion } from "../domain/types.ts";
import { type Account, accounts, manualMatches, partyKey } from "../finance/accounting.ts";
import type { Candidate } from "../inbox/schema.ts";
import { materials, tasks } from "../planning/model.ts";
import { inventory } from "../planning/resources.ts";

type Movement = Extract<Suggestion, { kind: "payment" }>;

export function eligible(bill: Account, s: Movement) {
  return bill.direction === s.direction && bill.open >= s.amount;
}

export function aliases<T>() {
  const values = new Map<T, number>();
  return (value: T) => {
    if (!values.has(value)) values.set(value, values.size + 1);
    return values.get(value);
  };
}

export function folded(s: string) {
  return s.trim().normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}
export function textFilter(p: Project, items: Candidate[], extra: string[] = []) {
  // Only WhatsApp messages and public work labels use free text. Bank rows use a separate allowlist below.
  const secrets = [
    p.client,
    p.name,
    p.address,
    ...extra,
    ...p.planning.workers.map((w) => w.name),
    ...p.planning.suppliers.map((s) => s.name),
  ];
  for (const item of items) {
    secrets.push(item.author, item.ref);
    if (item.suggestion.kind === "payment")
      secrets.push(item.suggestion.memo, item.suggestion.party, item.ref.replace(/^saldo:/, ""));
  }
  const blocked = new Set(secrets.flatMap((s) => folded(s).split(/[^\p{L}\d]+/u)).filter((s) => s.length > 2));
  return (s: string) =>
    s
      .replace(/(?:https?:\/\/|www\.)\S+|\S+@\S+|\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b/gi, "[contato]")
      .replace(/\b(?:cpf|cnpj|rg|ag[eê]ncia|conta|chave\s*pix|cep)\s*[:#-]?\s*[\w./-]+/gi, "[dado]")
      .replace(/(?:\+?\d[\s()./-]*){7,}/g, "[número] ")
      .replace(/\b(?:rua|avenida|travessa|alameda|av\.)\s+[^,;\n]{2,90}(?:,?\s*\d+)?/gi, "[endereço]")
      .replace(/[\p{L}\d]+/gu, (token) => (blocked.has(folded(token)) ? "[privado]" : token));
}

// These maps stay on the server. The only values safe for a model are the
// explicit projections returned by each read function.
function indexed<T>(rows: T[], prefix: string) {
  return new Map(rows.map((row, i) => [prefix + (i + 1), row]));
}
export function conversationEvidence(p: Project, items: Candidate[]) {
  const rows = items
    .filter((m) => m.origin === "WhatsApp")
    .sort((a, b) => (a.source?.at ?? a.day).localeCompare(b.source?.at ?? b.day));
  const messages = indexed(rows, "M");
  const handles = new Map(Array.from(messages, ([id, m]) => [m.ref, id]));
  const people = aliases<string>(),
    amounts = aliases<number>(),
    threads = aliases<string>();
  const party = (name: string) => `P${people(folded(name))}`;
  const amount = (value: number) => `V${amounts(value)}`;
  const redact = textFilter(p, items, [
    ...p.finance.bills.map((b) => b.party),
    ...(p.connections?.chats.flatMap((c) => [c.id, c.name]) ?? []),
    p.connections?.account?.name ?? "",
    p.connections?.account?.id ?? "",
  ]);
  const clean = (s: string) =>
    redact(
      s.replace(/R\$\s*([\d.]+(?:,\d{1,2})?)/gi, (_match, raw: string) => {
        try {
          return `[valor ${amount(money(raw.replace(/\.$/, "")))}]`;
        } catch {
          return "[valor ilegível]";
        }
      }),
    );
  const readMessages = () =>
    Array.from(messages, ([id, m]) => {
      const text = clean(m.text);
      return {
        id,
        day: m.day,
        author: party(m.author),
        thread: `G${threads(m.source?.thread ?? "")}`,
        owner: m.source?.owner,
        reply: m.source?.reply ? handles.get(m.source.reply) : undefined,
        transcript: m.source?.transcript,
        text: text.slice(0, 800),
        truncated: text.length > 800,
      };
    });
  return { messages, party, amount, clean, readMessages };
}

type Mask = ReturnType<typeof conversationEvidence>;

export function bankEvidence(p: Project, s: Movement, mask: Mask) {
  const { party, amount, clean } = mask;
  const manual = manualMatches(p, s).length;
  const previous = p.finance.payments.some((t) => t.sourceId === s.sourceId);
  const reversal = /\b(estorno|estornado|devolucao|chargeback)\b/.test(folded(s.memo));
  const pool = accounts(p).filter((a) => eligible(a, s));
  const equalParty = (a: Account) => !!partyKey(s.party) && partyKey(a.party) === partyKey(s.party);
  const matches = pool.filter((a) => equalParty(a) && a.open === s.amount);
  const score = (a: Account) => Number(equalParty(a)) * 2 + Number(a.open === s.amount);
  const bills = indexed(pool.sort((a, b) => score(b) - score(a)).slice(0, 15), "B");
  const readMovement = () => ({
    id: "T1",
    day: s.day,
    direction: s.direction,
    party: party(s.party),
    amount: amount(s.amount),
  });
  const checkExistingPayment = () => ({ manual, previous, reversal });
  const listEligibleBills = () =>
    Array.from(bills, ([id, b]) => ({
      id,
      label: clean(b.name),
      kind: b.kind,
      due: b.due,
      party: party(b.party),
      open: amount(b.open),
      sameParty: equalParty(b),
      exact: b.open === s.amount,
    }));
  return { matches, bills, readMovement, checkExistingPayment, listEligibleBills };
}
export function progressEvidence(p: Project, mask: Mask) {
  const jobs = indexed(
    tasks(p)
      .filter((t) => t.progress < 100)
      .slice(0, 80),
    "A",
  );
  const listTasks = () =>
    Array.from(jobs, ([id, job]) => ({ id, label: mask.clean(job.name), progress: job.progress }));
  return { jobs, listTasks };
}

// Display names, even when equal, cannot establish supplier identity.
export function deliveryEvidence(p: Project, item: Candidate, mask: Mask) {
  const sender = p.connections?.chats.find(
    (c) => c.kind === "dm" && createHash("sha256").update(c.id).digest("hex") === item.source?.thread,
  );
  const supplier = p.planning.suppliers.find((s) => sender?.person === `supplier:${s.id}`);
  const orders = indexed(
    materials(p)
      .filter(
        (m) =>
          supplier &&
          !item.source?.owner &&
          m.order &&
          m.order.day <= item.day &&
          m.quotes.some((q) => q.id === m.order?.quoteId && q.supplierId === supplier.id) &&
          inventory(m).remaining > 0,
      )
      .slice(0, 40)
      .map((m) => ({ id: m.id, name: m.name, unit: m.unit, quantity: m.quantity, remaining: inventory(m).remaining })),
    "O",
  );
  const listOrders = () =>
    Array.from(orders, ([id, m]) => ({
      id,
      label: mask.clean(m.name),
      unit: mask.clean(m.unit),
      ordered: m.quantity,
      remaining: m.remaining,
    }));
  return { orders, listOrders };
}
