import { createHash } from "node:crypto";
import { z } from "zod";
import type { Run } from "../../vendor/work-ledger/src/connectors/run.ts";
import { readSettled } from "../../vendor/work-ledger/src/connectors/saldo.ts";
import { listConversations, readConversation } from "../../vendor/work-ledger/src/connectors/wacli.ts";
import { dayIn, instantsOf, jobTimeZone, timeIn } from "../../vendor/work-ledger/src/core/days.ts";
import { whatsappAuthor } from "../connections/model.ts";
import { distance, isoDate, label } from "../domain/common.ts";
import type { Project } from "../domain/types.ts";
import { fromMessage, fromMovement } from "./intake.ts";

import { transcribe } from "./voice.ts";
export const periodSchema = z.strictObject({
  projectId: label,
  source: z.enum(["WhatsApp", "Saldo"]),
  from: isoDate,
  to: isoDate,
  chat: label.optional(),
  account: label.optional(),
  audio: z.boolean().optional(),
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
    const transcripts = input.audio ? await transcribe(run, messages) : new Map<string, string>();
    const ref = (id: string) =>
      "wa:" +
      createHash("sha256")
        .update(JSON.stringify([chat, id]))
        .digest("hex");
    const items = messages.map((m) => {
      const caption = m.text?.trim() || m.attachment?.caption?.trim();
      const transcript = transcripts.get(m.message);
      const media = m.attachment?.kind;
      const missing = !!media && !transcript && !caption;
      const reason =
        media === "audio"
          ? input.audio
            ? "Áudio sem transcrição disponível"
            : "Áudio sem transcrição"
          : "Anexo sem legenda";
      const who = whatsappAuthor(
        p,
        chat,
        m.sender,
        (m.fromOwner ? "Você" : m.senderName || "Participante").slice(0, 180),
        m.fromOwner,
      );
      return fromMessage(p, {
        ref: ref(m.message),
        source: {
          thread: createHash("sha256").update(chat).digest("hex"),
          at: m.at,
          reply: m.quotes ? ref(m.quotes) : undefined,
          owner: m.fromOwner,
          media,
          fileName: m.attachment?.fileName?.trim().slice(-150) || undefined,
          mime: m.attachment?.mimeType?.trim().slice(0, 180) || undefined,
          transcript: !!transcript,
          missing,
        },
        day: dayIn(m.at, jobTimeZone),
        author: who.author,
        origin: "WhatsApp",
        context: `${who.source} · ${timeIn(m.at, jobTimeZone)}${m.edited ? " · editada" : ""}${m.forwarded ? " · encaminhada" : ""}`,
        text: transcript && caption ? `${caption}\n${transcript}` : transcript || caption || reason,
      });
    });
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

export async function directory(run: Run, query: string, filter: "Todos" | "Grupos" | "Contatos" = "Todos") {
  const result = await listConversations(run);
  if (!result.ok) throw error(result.refusal.problem);
  const { conversations } = result.value;
  const normalize = (v: string) => v.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const needle = normalize(query.trim());
  const phone = /^[+() .0-9-]+$/.test(needle) ? needle.replace(/\D/g, "") : "";
  const matches: import("../connections/model.ts").Chat[] = conversations
    .filter((c) => filter === "Todos" || (filter === "Grupos") === (c.kind === "group"))
    .filter(
      (c) => normalize([c.name, c.id].join(" ")).includes(needle) || (phone && c.id.split("@")[0].includes(phone)),
    )
    .map((c) => ({ id: c.id, name: (c.name || c.id).slice(0, 180), kind: c.kind }));
  let warning = "";
  if (filter !== "Grupos" && needle.length >= 2) {
    const response = await run(["--json", "--read-only", "contacts", "search", "--limit", "50", "--", phone || query]);
    try {
      if (!response.ok || response.value.exitCode !== 0) throw Error();
      const contacts =
        z
          .object({
            success: z.literal(true),
            data: z
              .array(z.object({ jid: label, alias: z.string().optional(), name: z.string().optional() }))
              .nullable(),
          })
          .parse(JSON.parse(response.value.stdout)).data ?? [];
      const known = new Set(matches.map((c) => c.id));
      for (const contact of contacts) {
        if (known.has(contact.jid) || contact.jid.endsWith("@g.us")) continue;
        const conversation = conversations.find((c) => c.id === contact.jid);
        matches.push({
          id: contact.jid,
          kind: conversation?.kind ?? "contact",
          name: (contact.alias || contact.name || conversation?.name || contact.jid).slice(0, 180),
        });
        known.add(contact.jid);
      }
    } catch {
      warning = "Não foi possível ler a agenda. Mostrando apenas conversas.";
    }
  }
  return { items: matches.slice(0, 100), more: matches.length > 100, warning };
}
