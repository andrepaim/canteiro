import { z } from "zod";
import { label } from "../domain/common.ts";
import type { Project } from "../domain/types.ts";

const item = z.strictObject({ id: label.refine((v) => !v.startsWith("-") && !v.includes("\0")), name: label });
export const chat = item.extend({ kind: z.enum(["group", "dm", "contact"]) });
const binding = chat.extend({ person: label });
export type Chat = z.infer<typeof chat>;
// A missing display name falls back to the chat ID in the directory.
// Only phone-number JIDs represent a dialable number. A numeric @lid is opaque.
export function contactDetails(c?: Chat) {
  const digits = c?.id.match(/^(\d{7,15})@s\.whatsapp\.net$/)?.[1];
  return { name: c && c.name !== c.id ? c.name : "", phone: digits ? `+${digits}` : "" };
}

export type Account = z.infer<typeof item>;
export type Connections = { chats: z.infer<typeof binding>[]; account?: Account };
export function people(p: Project) {
  return [
    { id: "client", name: p.client, role: "Cliente" },
    ...p.planning.workers.map((w) => ({ id: "worker:" + w.id, name: w.name, role: w.role })),
    ...p.planning.suppliers.map((s) => ({ id: "supplier:" + s.id, name: s.name, role: "Fornecedor" })),
  ];
}
export const maxChats = 30;
function checkChat(p: Project, c: Chat, target: "project" | "person" | "registration") {
  if (target !== "project" && (c.kind === "group" || c.id.endsWith("@g.us")))
    throw Error("Vincule o grupo à obra e os contatos às pessoas.");
  const links = p.connections?.chats ?? [];
  const existing = links.some((link) => link.id === c.id);
  if (existing && target === "registration")
    throw Error("Este contato já está vinculado nesta obra. Confira em Integrações.");
  if (!existing && links.length >= maxChats) throw Error(`Limite de ${maxChats} conversas por obra.`);
}

// Validate before creating the person. Reassignment is only possible in the link editor.
export function checkNewContact(p: Project, c: Chat) {
  checkChat(p, c, "registration");
}

export function bind(p: Project, type: string, data: unknown) {
  const links = p.connections ?? { chats: [] };
  switch (type) {
    case "connection.bind": {
      const row = binding.parse(data);
      checkChat(p, row, row.person === "project" ? "project" : "person");
      if (row.person !== "project" && !people(p).some((a) => a.id === row.person))
        throw Error("Selecione uma pessoa desta obra.");
      const rest = links.chats.filter((c) => c.id !== row.id);
      links.chats = [...rest, row];
      break;
    }
    case "connection.remove": {
      const { id } = z.strictObject({ id: label }).parse(data);
      links.chats = links.chats.filter((c) => c.id !== id);
      break;
    }
    case "connection.account": {
      const value = item.nullable().parse(data);
      if (value) links.account = value;
      else delete links.account;
      break;
    }
    default:
      throw Error("Vínculo desconhecido.");
  }
  p.connections = links;
}

export function whatsappAuthor(p: Project, chatId: string, sender: string | undefined, author: string, owner: boolean) {
  const list = p.connections?.chats ?? [];
  const chat = list.find((c) => c.id === chatId);
  const match = owner
    ? undefined
    : list.find(
        (c) => c.kind !== "group" && c.id === (chat?.kind === "group" || chatId.endsWith("@g.us") ? sender : chatId),
      );
  const person = match && people(p).find((a) => a.id === match.person);
  const display = person?.name ?? author;
  return {
    author: display,
    source: [chat?.name ?? chatId, person?.role, person && display !== author ? "WhatsApp · " + author : undefined]
      .filter(Boolean)
      .join(" · "),
  };
}
