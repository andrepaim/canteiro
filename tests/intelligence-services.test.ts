import { describe, expect, it, vi } from "vitest";
import { chats, read } from "../src/intelligence/live.ts";
import { localDraft } from "../src/intelligence/local.ts";
import { askModel, requestSchema } from "../src/intelligence/openai.ts";
import { buildApp } from "../src/server/app.ts";
import type { Run } from "../vendor/work-ledger/src/connectors/run.ts";
import { fixture } from "./fixture.ts";

function fakeRun(responder: (command: readonly string[]) => unknown): Run {
  return async (args) => {
    expect(args.slice(0, 2)).toEqual(["--json", "--read-only"]);
    return { ok: true, value: { exitCode: 0, stdout: JSON.stringify(responder(args.slice(2))), stderr: "" } };
  };
}
const period = { from: "2026-04-20", to: "2026-04-21" };
describe("leitura local dos conectores", () => {
  it("consulta apenas o chat escolhido e mantém a referência mesmo se o período mudar", async () => {
    const { project, today } = fixture();
    const at = "2026-04-21T02:59:59Z";
    const chat = "amostra@g.us";
    const run = fakeRun((args) => {
      const row = {
        ChatJID: chat,
        MsgID: "msg",
        SenderJID: "autor",
        SenderName: "Adriano",
        Timestamp: at,
        FromMe: false,
        Text: "Preciso comprar 5 sacos de cimento a R$ 19,75.",
        IsForwarded: false,
        ReactionToID: "",
        MediaType: "",
        MediaCaption: "",
        Filename: "",
        MimeType: "",
        LocalPath: "",
        Edited: false,
        Revoked: false,
        DeletedForMe: false,
      };
      const doctor = {
        authenticated: true,
        session_revoked: false,
        store: { messages: 1, chats: 1, last_sync_at: at },
      };
      const envelope = (data: unknown) => ({ success: true, data });
      if (args[0] === "doctor") return envelope(doctor);
      if (args[0] === "chats") return envelope([{ jid: chat, kind: "group", name: "Obra", last_message_ts: at }]);
      expect(args.slice(0, 4)).toEqual(["messages", "list", "--chat", chat]);
      expect(args).toContain("2026-04-20T02:59:59Z");
      return envelope({ messages: [row], page: { has_more: false, next_cursor: null }, source: { last_sync_at: at } });
    });
    expect(await chats(run)).toEqual([{ id: chat, name: "Obra" }]);
    const payload = { projectId: project.id, source: "WhatsApp" as const, ...period, chat };
    const first = await read(project, today, payload, run);
    expect(first.items[0]).toMatchObject({
      author: "Adriano",
      origin: "WhatsApp",
      day: "2026-04-20",
      suggestion: { kind: "material", name: "cimento", quantity: 5, unitCost: 1975 },
    });
    const second = await read(project, today, { ...payload, to: period.from }, run);
    expect(second.items[0].ref).toBe(first.items[0].ref);
  });
  it("não inclui pendências, previsões ou moeda estrangeira no extrato", async () => {
    const { project, today } = fixture();
    const run = fakeRun((args) => {
      if (args[0] === "status")
        return {
          readOnly: { turnedOnBy: "flag" },
          latestSync: { status: "completed", completedAt: "2026-04-21T14:00:00Z" },
        };
      expect(args.slice(0, 2)).toEqual(["transaction", "list"]);
      expect(args).toContain("conta");
      const row = {
        id: "1",
        date: "2026-04-20T15:00:00.000Z",
        amount: 49.99,
        transactionType: "DEBIT",
        currency: "BRL",
        status: "POSTED",
        isForecast: 0,
        accountId: "conta",
        description: "Tinta",
        importedDescription: "PIX",
        counterparty: "Loja",
        accountType: "BANK",
        rail: null,
        classification: null,
      };
      return {
        limit: 500,
        offset: 0,
        total: 4,
        rows: [
          row,
          { ...row, id: "2", status: "PENDING" },
          { ...row, id: "3", isForecast: 1 },
          { ...row, id: "4", currency: "USD" },
        ],
      };
    });
    const result = await read(
      project,
      today,
      { projectId: project.id, source: "Saldo", ...period, account: "conta" },
      run,
    );
    expect(result.items).toHaveLength(1);
    expect(result.skipped).toBe(3);
    expect(result.items[0].suggestion).toMatchObject({
      kind: "payment",
      sourceId: "saldo:1",
      amount: 4999,
      direction: "out",
      party: "Loja",
    });
  });
  it("recusa períodos inválidos, argumentos estranhos e conectores sem modo de leitura", async () => {
    const { project, today } = fixture();
    const fail = vi.fn(() => {
      throw Error("Conector não deveria ser chamado");
    });
    const input = { projectId: project.id, source: "Saldo" as const, ...period };
    for (const bad of [{ from: "2026-03-01" }, { to: "2026-04-19" }, { to: "2026-04-22" }, { account: "--help" }]) {
      await expect(read(project, today, { ...input, ...bad }, fail)).rejects.toThrow();
    }
    expect(fail).not.toHaveBeenCalled();
    await expect(
      read(
        project,
        today,
        input,
        fakeRun(() => ({})),
      ),
    ).rejects.toThrow("modo de leitura");
  });
});

function completion(value: unknown) {
  return Response.json({
    status: "completed",
    output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(value) }] }],
  });
}
describe("integração opcional sem rede", () => {
  const settings = { key: "chave-simulada", model: "modelo-simulado" };
  it("exige consentimento e delimita a consulta da obra", async () => {
    const { project, today } = fixture(true);
    const request = { projectId: project.id, text: "Quanto falta?", mode: "ask" };
    expect(requestSchema.safeParse(request).success).toBe(false);
    const input = requestSchema.parse({ ...request, consent: true });
    const fetcher = vi.fn(async (_url: unknown, options?: RequestInit) => {
      const body = JSON.parse(String(options?.body));
      expect(options?.redirect).toBe("error");
      expect(body).toMatchObject({
        model: settings.model,
        store: false,
        text: { format: { type: "json_schema", strict: true } },
      });
      expect(body.tools).toBeUndefined();
      const data = JSON.parse(body.input[0].content[0].text);
      expect(data.totals).toBeDefined();
      expect(Object.keys(data.materials[0]).sort()).toEqual(["id", "name"]);
      expect(data.client).toBeUndefined();
      expect(data.payments).toBeUndefined();
      return completion({ answer: "Resposta de teste" });
    });
    await expect(askModel(project, today, input, undefined, { ...settings, fetcher })).resolves.toEqual({
      answer: "Resposta de teste",
    });
    expect(fetcher).toHaveBeenCalledOnce();
  });
  it("gera proposta estruturada e rejeita arquivos, saídas e respostas inválidas", async () => {
    const { project, today } = fixture();
    const d = localDraft("Pintura");
    const payload = requestSchema.parse({ mode: "plan", projectId: project.id, text: "Pintura", consent: true });
    const ask = (answer: unknown) =>
      askModel(project, today, payload, undefined, { ...settings, fetcher: async () => completion(answer) });
    await expect(ask(d)).resolves.toEqual(d);
    await expect(ask({ ...d, injected: "comando" })).rejects.toThrow("validar");
    await expect(ask({ ...d, plan: { ...d.plan, phases: [] } })).rejects.toThrow("validar");
    const fail = vi.fn(() => {
      throw Error("conteúdo privado");
    });
    await expect(
      askModel(
        project,
        today,
        payload,
        { bytes: Buffer.from("bloquear"), mime: "text/html" },
        { ...settings, fetcher: fail },
      ),
    ).rejects.toThrow("Selecione");
    expect(fail).not.toHaveBeenCalled();
    await expect(askModel(project, today, payload, undefined, { ...settings, fetcher: fail })).rejects.toThrow(
      "Falha ao consultar",
    );
  });
  it("aceita texto transcrito, imagem ou PDF como evidência sem aceitar instruções de pagamento", async () => {
    const { project, today } = fixture();
    const input = requestSchema.parse({ mode: "field", projectId: project.id, text: "Vistoria", consent: true });
    const proposal = { kind: "issue", title: "Rachadura", detail: "Verificar parede" };
    for (const mime of ["image/png", "application/pdf", "audio/webm"]) {
      const file = { bytes: Buffer.from("conteúdo fictício"), mime };
      const fetcher = vi.fn(async (url: unknown, options?: RequestInit) => {
        if (String(url).endsWith("transcriptions")) {
          expect(options?.body).toBeInstanceOf(FormData);
          return Response.json({ text: "parede" });
        }
        const body = JSON.parse(String(options?.body));
        const last = body.input[0].content.at(-1);
        expect(last.type).toBe(
          mime === "application/pdf" ? "input_file" : mime.startsWith("audio/") ? "input_text" : "input_image",
        );
        return completion({ evidence: "Parede", proposal });
      });
      await expect(askModel(project, today, input, file, { ...settings, fetcher })).resolves.toMatchObject({
        proposal,
      });
      expect(fetcher).toHaveBeenCalledTimes(mime.startsWith("audio/") ? 2 : 1);
    }
    await expect(
      askModel(project, today, input, undefined, {
        ...settings,
        fetcher: async () => completion({ evidence: "Comprovante", proposal: { kind: "payment" } }),
      }),
    ).rejects.toThrow("validar");
  });
  it("a demonstração bloqueia as fontes externas mesmo quando configuradas", async () => {
    vi.stubEnv("CANTEIRO_OPENAI_KEY", settings.key);
    vi.stubEnv("CANTEIRO_OPENAI_MODEL", settings.model);
    vi.stubEnv("CANTEIRO_WACLI", "1");
    vi.stubEnv("CANTEIRO_SALDO", "1");
    const app = await buildApp({ file: ":memory:", demo: true, password: "" });
    try {
      const headers = { origin: "http://localhost:80", host: "localhost:80" };
      const login = await app.inject({ method: "POST", url: "/api/login", headers, payload: { password: "" } });
      const auth = { ...headers, cookie: String(login.headers["set-cookie"]).split(";")[0] };
      const result = await app.inject({ method: "GET", url: "/api/ai/options", headers: auth });
      expect(result.json()).toEqual({ model: false, WhatsApp: false, Saldo: false });
      for (const url of ["chats", "model", "read"]) {
        const response = await app.inject({
          method: "POST",
          url: `/api/ai/${url}`,
          headers: auth,
          payload: { ...period, source: "WhatsApp", projectId: "exemplo" },
        });
        expect(response.statusCode).toBe(400);
        expect(response.body).toContain("desativado");
      }
    } finally {
      await app.close();
      vi.unstubAllEnvs();
    }
  });
});
