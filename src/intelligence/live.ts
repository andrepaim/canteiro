import { createHash } from "node:crypto";
import { z } from "zod";
import type { Run } from "../../vendor/work-ledger/src/connectors/run.ts";
import { readSettled } from "../../vendor/work-ledger/src/connectors/saldo.ts";
import { listConversations, readConversation } from "../../vendor/work-ledger/src/connectors/wacli.ts";
import { dayIn, instantsOf, jobTimeZone, timeIn } from "../../vendor/work-ledger/src/core/days.ts";
import { distance, isoDate, label } from "../domain/common.ts";
import type { Project } from "../domain/types.ts";
import { fromMessage, fromMovement } from "./intake.ts";

export const periodSchema = z.strictObject({
  projectId: label,
  source: z.enum(["WhatsApp", "Saldo"]),
  from: isoDate,
  to: isoDate,
  chat: label.optional(),
  account: label.optional(),
});

function error(problem: string) {
  if (problem === "not-installed") return Error("Conector não instalado no servidor.");
  if (problem === "no-read-only-mode")
    return Error("A versão instalada não oferece modo de leitura. Atualize o conector.");
  if (problem === "not-signed-in") return Error("Confira a sessão do WhatsApp no servidor.");
  return Error("Leitura incompleta. Verifique o arquivo local e a sincronização do conector.");
}

export async function chats(run: Run) {
  const result = await listConversations(run);
  if (!result.ok) throw error(result.refusal.problem);
  return result.value.conversations.map((c) => ({ id: c.id, name: c.name || c.id }));
}

export async function read(p: Project, today: string, input: z.infer<typeof periodSchema>, run: Run) {
  const { source, from, to, account, chat } = input;
  if (to < from || to > today || distance(from, to) > 30)
    throw Error("Escolha um intervalo de até 31 dias, terminando até hoje.");
  const check = (n: number) => {
    if (n > 100) throw Error("Mais de 100 registros. Reduza o período da consulta.");
  };
  if (source === "WhatsApp") {
    const bounds = instantsOf({ from, to }, jobTimeZone);
    if (!chat || chat.startsWith("-") || !bounds.ok) throw Error("Escolha a conversa e o período.");
    const result = await readConversation(run, { ...bounds.value, conversation: chat });
    if (!result.ok) throw error(result.refusal.problem);
    const { messages, rows, syncedAt } = result.value;
    check(messages.length);
    const items = messages.map((m) =>
      fromMessage(p, {
        ref:
          "wa:" +
          createHash("sha256")
            .update(JSON.stringify([m.conversation, m.message]))
            .digest("hex"),
        day: dayIn(m.at, jobTimeZone),
        author: (m.fromOwner ? "Você" : m.senderName || "Participante").slice(0, 180),
        origin: "WhatsApp",
        context: `${chat} · ${timeIn(m.at, jobTimeZone)}${m.edited ? " · editada" : ""}${m.forwarded ? " · encaminhada" : ""}`,
        text: (m.text || m.attachment?.caption || "") + (m.attachment ? " [anexo não baixado]" : ""),
      }),
    );
    return { items, skipped: rows - items.length, syncedAt: syncedAt || "Sem registro de sincronização" };
  }
  if (account?.startsWith("-")) throw Error("Confira a conta do Saldo.");
  const result = await readSettled(run, { from, to, accounts: account ? [account] : [] });
  if (!result.ok) throw error(result.refusal.problem);
  const { movements, rows, latestSync } = result.value;
  check(movements.length);
  const items = movements.map((m) => {
    const date = dayIn(m.date, jobTimeZone);
    const sourceDate = m.date.slice(0, 10);
    if (sourceDate < from || sourceDate > to || (account && account !== m.account) || date > today)
      throw Error("O extrato contém um movimento fora da consulta.");
    const item = fromMovement(p, m.transaction, {
      day: date,
      amount: m.amount,
      direction: m.direction,
      party: (m.counterparty || m.description || "Sem identificação").slice(0, 180),
      memo: (m.bankDescription || m.description || "Extrato").slice(0, 180),
    });
    return {
      ...item,
      context: `Conta ${m.account} · ${m.date} · ${m.bankDescription || m.description}`.slice(0, 2000),
    };
  });
  return {
    items,
    skipped: rows - items.length,
    syncedAt: latestSync.status === "completed" ? latestSync.completedAt : "Sincronização não confirmada",
  };
}
