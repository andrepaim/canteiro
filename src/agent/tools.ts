import { z } from "zod";
import {
  bankEvidence,
  conversationEvidence,
  deliveryEvidence,
  folded,
  progressEvidence,
} from "../application/evidence.ts";
import type { Project, Suggestion } from "../domain/types.ts";
import { type Candidate, candidateSchema } from "../inbox/schema.ts";
import { percent, quantity } from "../planning/rules.ts";
import type { Finding, Investigation, ReadTool, Task } from "./contracts.ts";
import { instructions } from "./prompts/investigation.ts";

const reason = z.string().trim().min(1).max(300);
const evidence = z
  .array(z.string().regex(/^(?:T1|M(?:[1-9]|10))$/))
  .min(1)
  .max(11)
  .refine((ids) => new Set(ids).size === ids.length);
const movement = z.literal("T1");
const actions = {
  payment: z.strictObject({
    kind: z.literal("link"),
    movement,
    bill: z.string().regex(/^B\d{1,2}$/),
    evidence,
    reason,
  }),
  progress: z.strictObject({
    kind: z.literal("progress"),
    task: z.string().regex(/^A\d{1,2}$/),
    progress: percent,
    evidence,
    reason,
  }),
  delivery: z.strictObject({
    kind: z.literal("delivery"),
    order: z.string().regex(/^O\d{1,2}$/),
    quantity,
    evidence,
    reason,
  }),
  followup: z.strictObject({ kind: z.literal("followup"), title: z.string().trim().min(1).max(120), evidence, reason }),
};
function findingSchema(task: Task) {
  const scope = task === "payment" ? { movement, evidence } : { evidence };
  return z.union([
    actions[task],
    z.strictObject({ ...scope, kind: z.literal("ambiguous"), question: reason }),
    z.strictObject({ ...scope, kind: z.literal("no_match"), reason }),
  ]);
}
function invalid(): never {
  throw Error("Confira as referências e os dados da investigação.");
}

function readTools() {
  const pending = new Set<string>();
  function tool(name: string, description: string, read: () => unknown): ReadTool {
    pending.add(name);
    const empty = z.strictObject({});
    return {
      name,
      description,
      parameters: z.toJSONSchema(empty, { target: "draft-7" }),
      execute(args) {
        if (!empty.safeParse(args).success) invalid();
        const result = read();
        pending.delete(name);
        return result;
      },
    };
  }
  return { tool, pending };
}

// Resolve a tie only if explicit terms distinguish one label from every other
// possible label. A match on the shared name alone is never enough.
function distinguished(rows: { id: string; name: string }[], id: string, text: string) {
  const tokens = (s: string): string[] => folded(s).match(/[a-z]{4,}/g) ?? [];
  const words = new Set(tokens(text));
  const mentions = rows.filter((row) => tokens(row.name).some((w) => words.has(w)));
  const chosen = mentions.find((row) => row.id === id);
  if (!chosen) return false;
  const known = new Set(tokens(chosen.name));
  if (mentions.some((row) => tokens(row.name).some((w) => words.has(w) && !known.has(w)))) return false;
  return rows.every(
    (row) => row.id === id || tokens(chosen.name).some((w) => words.has(w) && !tokens(row.name).includes(w)),
  );
}

function delivered(text: string, unit: string, ordered: number) {
  const rows = Array.from(
    text.matchAll(
      /\b(?:entreguei|entregamos|recebi|recebemos|chegou|chegaram|entregues?)\s+(\d+(?:[,.]\d{1,3})?)(?:\s+d(?:os|as|e)\s+(\d+))?\s+([a-z²³0-9]+)/g,
    ),
  );
  const normalize = (s: string) =>
    folded(s)
      .replace(/s$/, "")
      .replace(/^cx$/, "caixa")
      .replace(/^unidade$/, "un")
      .replace("m2", "m²");
  if (rows.length !== 1) return;
  const [, count, total, measure] = rows[0];
  if ((total && Number(total) !== ordered) || normalize(measure) !== normalize(unit)) return;
  return Number(count.replace(",", "."));
}

export function prepare(
  p: Project,
  task: Task,
  items: Candidate[],
  today: string,
): Investigation & { validate: (args: unknown) => Finding } {
  const bank = task === "payment";
  const parsed = z
    .array(candidateSchema)
    .min(1)
    .max(bank ? 11 : 10)
    .safeParse(items);
  if (!parsed.success || new Set(parsed.data.map((i) => i.ref)).size !== items.length) invalid();
  const selected = parsed.data;
  const first = selected[0];
  const s = first.suggestion;
  for (const item of selected) {
    if (
      item.day > today ||
      item.fileId ||
      item.source?.missing ||
      item.supporting?.length ||
      p.inbox.entries.some((e) => e.ref === item.ref || e.supporting?.includes(item.ref))
    )
      invalid();
    if (item === first && bank) {
      if (item.origin !== "Saldo" || s.kind !== "payment" || s.sourceId !== item.ref || s.day !== item.day) invalid();
    } else if (
      item.origin !== "WhatsApp" ||
      item.suggestion.kind === "payment" ||
      !item.source ||
      (!bank && first.source?.thread !== item.source.thread)
    )
      invalid();
  }

  const chat = conversationEvidence(p, selected);
  const messageRefs = new Set(Array.from(chat.messages.values(), (m) => m.ref));
  const missingReplies = p.automation?.queue?.some(
    (m) => m.source?.reply && messageRefs.has(m.source.reply) && !messageRefs.has(m.ref),
  );
  const primary = bank ? "T1" : (Array.from(chat.messages).find(([, m]) => m === first)?.[0] ?? invalid());
  const payment = bank && s.kind === "payment" ? bankEvidence(p, s, chat) : undefined;
  const delivery = task === "delivery" ? deliveryEvidence(p, first, chat) : undefined;
  const progress = task === "progress" ? progressEvidence(p, chat) : undefined;
  const tools: ReadTool[] = [];
  const { tool, pending } = readTools();
  if (chat.messages.size)
    tools.push(tool("readMessages", "Leia os trechos de WhatsApp selecionados.", chat.readMessages));
  if (payment)
    tools.push(
      tool("readMovement", "Consulte o movimento efetivado do Saldo.", payment.readMovement),
      tool("listEligibleBills", "Liste contas em aberto por valor e direção.", payment.listEligibleBills),
      tool("checkExistingPayment", "Verifique baixas anteriores e possíveis estornos.", payment.checkExistingPayment),
    );
  if (delivery)
    tools.push(tool("listOrders", "Verifique pedidos e quantidades restantes do fornecedor.", delivery.listOrders));
  if (progress) tools.push(tool("listTasks", "Liste tarefas em andamento e avanço atual.", progress.listTasks));

  const schema = findingSchema(task);
  function validate(args: unknown): Finding {
    const checked = schema.safeParse(args);
    if (!checked.success) invalid();
    const f = checked.data;
    if (!f.evidence.includes(primary)) invalid();
    const cited = f.evidence.map((id) => (bank && id === "T1" ? first : chat.messages.get(id)) ?? invalid());
    const refs = cited.map((m) => m.ref);
    const review = (reason: string) => ({ reason, evidence: refs });
    if (f.kind === "ambiguous") return review(chat.clean(f.question));
    if (f.kind === "no_match") return review(chat.clean(f.reason));
    const text = folded(first.text);
    const messages = Array.from(chat.messages.values());
    const conflict =
      missingReplies ||
      messages.some((m) => {
        const message = folded(m.text);
        if (
          /\b(nao|nunca|corrigindo|corrijo|errado|correcao|desconsidere|engano|cancelado|estorno|retificando|retifico|na verdade|quer dizer)\b/.test(
            message,
          )
        )
          return true;
        if (m === first) return false;
        if (task === "progress" && /\d+\s*%/.test(message)) return true;
        if (task === "delivery" && m.source?.reply === first.ref && /\d/.test(message)) return true;
        return false;
      });
    if (conflict || chat.readMessages().some((m) => m.truncated))
      return review("Confira o texto integral e as correções da conversa.");
    let suggestion: Suggestion;
    switch (f.kind) {
      case "link": {
        if (!payment || s.kind !== "payment") invalid();
        const bill = payment.bills.get(f.bill) ?? invalid();
        const { manual, previous, reversal } = payment.checkExistingPayment();
        if (manual || previous || reversal)
          return review("Confira a baixa anterior ou o possível estorno em Conciliação.");
        if (!payment.matches.includes(bill))
          return review("Valor ou contraparte divergente. Confira a conciliação manualmente.");
        if (payment.matches.length > 1) {
          const citedText = cited
            .filter((m) => m.origin === "WhatsApp")
            .map((m) => m.text)
            .join(" ");
          if (
            !distinguished(payment.matches, bill.id, citedText) ||
            !distinguished(payment.matches, bill.id, messages.map((m) => m.text).join(" "))
          )
            return review("Há mais de uma conta compatível. Qual corresponde ao movimento?");
        }
        suggestion = { ...s, targetId: bill.id };
        break;
      }
      case "progress": {
        if (!progress) invalid();
        const job = progress.jobs.get(f.task) ?? invalid();
        const reported = Array.from(text.matchAll(/(?<![\d.,])(\d{1,3})\s*%/g));
        if (
          reported.length !== 1 ||
          Number(reported[0][1]) !== f.progress ||
          f.progress <= job.progress ||
          !distinguished(Array.from(progress.jobs.values()), job.id, text) ||
          /\b(meta|previsto|previsao|amanha|sera|orcamento|desconto|paguei|pagamento)\b/.test(text)
        )
          return review("Confira a tarefa e o percentual realizado.");
        suggestion = { kind: "progress", taskId: job.id, progress: f.progress };
        break;
      }
      case "delivery": {
        if (!delivery) invalid();
        const order = delivery.orders.get(f.order) ?? invalid();
        if (
          delivered(text, order.unit, order.quantity) !== f.quantity ||
          f.quantity > order.remaining ||
          (delivery.orders.size > 1 && !distinguished(Array.from(delivery.orders.values()), order.id, text))
        )
          return review("Confira o pedido, a unidade e a quantidade recebida.");
        suggestion = { kind: "delivery", materialId: order.id, quantity: f.quantity, day: first.day };
        break;
      }
      case "followup": {
        if (
          !/\b(restante|pendente|consultar|confirmar|acompanhar|aguardando|enviar|entregar|cotar|orcamento|prazo|sexta|amanha|falta|providenciar|retorno)\b/.test(
            text,
          )
        )
          return review("Há alguma providência pendente?");
        suggestion = {
          kind: "followup",
          title: chat.clean(f.title).slice(0, 120),
          category: "Providência",
          detail: first.text.slice(0, 1000),
          owner: "",
          due: "",
        };
        break;
      }
    }
    const supporting = bank ? undefined : refs.filter((ref) => ref !== first.ref);
    const candidate = candidateSchema.parse({ ...first, suggestion, ...(supporting?.length ? { supporting } : {}) });
    return { ...review(chat.clean(f.reason)), candidate };
  }
  const submit = z.strictObject({ finding: schema });
  tools.push({
    name: "submitFinding",
    description: "Finalize a investigação com evidências e uma proposta ou pergunta para revisão.",
    parameters: z.toJSONSchema(submit, { target: "draft-7" }),
    execute(args) {
      const parsed = submit.safeParse(args);
      if (!parsed.success) invalid();
      const proposed = validate(parsed.data.finding);
      if (proposed.candidate && pending.size) invalid();
      return { ok: true };
    },
  });
  return {
    instructions: instructions(task),
    prompt: JSON.stringify({ task, primary, messages: chat.messages.size, today }),
    tools,
    validate,
  };
}
