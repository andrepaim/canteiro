import { z } from "zod";
import { label } from "../domain/common.ts";
import type { Project } from "../domain/types.ts";

const item = z.strictObject({ id: label.refine((v) => !v.startsWith("-") && !v.includes("\0")), name: label });
const chat = item.extend({ kind: z.enum(["group", "dm", "contact"]) });
const binding = chat.extend({ person: label });
export type Chat = z.infer<typeof chat>;
export type Account = z.infer<typeof item>;
export type Connections = { chats: z.infer<typeof binding>[]; account?: Account };
export function people(p: Project) {
  return [
    { id: "client", name: p.client, role: "Cliente" },
    ...p.planning.workers.map((w) => ({ id: "worker:" + w.id, name: w.name, role: w.role })),
    ...p.planning.suppliers.map((s) => ({ id: "supplier:" + s.id, name: s.name, role: "Fornecedor" })),
  ];
}
export function bind(p: Project, type: string, data: unknown) {
  const links = p.connections ?? { chats: [] };
  switch (type) {
    case "connection.bind": {
      const row = binding.parse(data);
      if ((row.kind === "group" || row.id.endsWith("@g.us")) && row.person !== "project")
        throw Error("Vincule o grupo à obra e os contatos às pessoas.");
      if (row.person !== "project" && !people(p).some((a) => a.id === row.person))
        throw Error("Selecione uma pessoa desta obra.");
      const rest = links.chats.filter((c) => c.id !== row.id);
      if (rest.length >= 30) throw Error("Limite de 30 conversas por obra.");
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
