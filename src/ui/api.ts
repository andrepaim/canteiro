import type { Workspace } from "../domain/types.ts";
export type State = {
  workspace: Workspace;
  events: { rev: number; actor: string; project: string; kind: string; created: string }[];
  links: { project: string; expires: number }[];
  today: string;
  demo: boolean;
};
export class HttpError extends Error {
  status: number;
  constructor(code: number, message: string) {
    super(message);
    this.status = code;
  }
}
export async function request<T>(path: string, body?: unknown, access?: string): Promise<T> {
  const headers: Record<string, string> = {};
  if (access !== undefined) headers["x-canteiro-access"] = access;
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const r = await fetch("/api/" + path, {
    credentials: access === undefined ? "same-origin" : "omit",
    method: body === undefined ? "GET" : "POST",
    headers,
    body: payload,
  });
  if (!r.ok)
    throw new HttpError(r.status, (await r.json().catch(() => null))?.error ?? "Não foi possível abrir os dados.");
  return r.json() as Promise<T>;
}
export const message = (e: unknown) => (e instanceof Error ? e.message : "Falha ao salvar. Tente novamente.");
