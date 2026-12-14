import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerWhatsApp } from "../src/connections/whatsapp.ts";

// Simulate all subprocess I/O. No executable, local WhatsApp file or network is used.
const { spawn } = vi.hoisted(() => ({ spawn: vi.fn() }));
vi.mock("node:child_process", () => ({ spawn }));

class FakeCLI extends EventEmitter {
  stdout = new PassThrough();
  stderr = new PassThrough();
  kill = vi.fn();
  complete(data: unknown) {
    this.stdout.write(JSON.stringify({ success: true, data }));
    this.emit("close", 0);
  }
  event(event: string, data: unknown) {
    this.stderr.write(`${JSON.stringify({ event, data, ts: Date.now() })}\n`);
  }
}
const cleanup: (() => Promise<unknown>)[] = [];
function setup() {
  const app = Fastify();
  const clients: FakeCLI[] = [];
  const settings = { enabled: true };
  spawn.mockImplementation(() => {
    const child = new FakeCLI();
    clients.push(child);
    return child;
  });
  registerWhatsApp(app, { enabled: () => settings.enabled, owner: (req) => String(req.headers["x-session"] ?? "") });
  cleanup.push(async () => app.close());
  const send = (action: string, payload: Record<string, unknown>, owner = "one") =>
    app.inject({ method: "POST", url: `/api/ai/wa/${action}`, payload, headers: { "x-session": owner } });
  const start = async (mode = "qr", phone?: string) => {
    const response = await send("start", { mode, phone });
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    const { id } = response.json();
    return { id };
  };
  return { app, settings, clients, send, start };
}
beforeEach(() => {
  vi.stubEnv("WACLI_READONLY", undefined);
  spawn.mockReset();
});
afterEach(async () => {
  for (const close of cleanup.splice(0)) await close();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});
describe("conexão do WhatsApp", () => {
  it("restringe o início à sessão privada habilitada e ao modo de escrita do wacli", async () => {
    const { settings, send } = setup();
    expect((await send("start", { mode: "qr" }, "")).statusCode).toBe(401);
    settings.enabled = false;
    expect((await send("start", { mode: "qr" })).statusCode).toBe(403);
    settings.enabled = true;
    vi.stubEnv("WACLI_READONLY", "1");
    expect((await send("start", { mode: "sync" })).statusCode).toBe(403);
    expect(spawn).not.toHaveBeenCalled();
  });
  it.each([
    { mode: "phone", phone: "--help" },
    { mode: "phone", phone: "001" },
    { mode: "phone", phone: "1234567890123456" },
    { mode: "qr", phone: "5511000000000" },
    { mode: "sync", follow: true },
    { mode: "logout" },
  ])("rejeita opções inválidas antes de chamar o wacli %j", async (input) => {
    const { send } = setup();
    expect((await send("start", input)).statusCode).toBe(400);
    expect(spawn).not.toHaveBeenCalled();
  });
  it("gera imagem local por evento fragmentado, isolada da outra sessão", async () => {
    const { start, clients, send } = setup();
    const ticket = await start();
    expect(spawn).toHaveBeenCalledWith(
      "wacli",
      ["--read-only", "--json", "auth", "status"],
      expect.objectContaining({ shell: false }),
    );
    expect((await send("start", { mode: "qr" }, "two")).statusCode).toBe(409);
    clients[0].complete({ authenticated: false });
    expect(spawn.mock.calls[1][1]).toEqual(["--events", "--json", "auth", "--idle-exit", "15s"]);
    clients[1].stderr.write('ruído privado\n{"event":"qr_');
    clients[1].stderr.write('code","data":{"code":"qr-dados-ficticios"}}\n');
    await vi.waitFor(async () => {
      const status = await send("status", ticket);
      expect(status.headers["cache-control"]).toBe("no-store");
      expect(status.json().image).toMatch(/^data:image\/png;base64,/);
      expect(status.body).not.toMatch(/privado|qr-dados-ficticios/);
    });
    expect((await send("status", ticket, "two")).statusCode).toBe(404);
    expect((await send("cancel", ticket, "two")).statusCode).toBe(404);
    expect(clients[1].kill).not.toHaveBeenCalled();
    clients[1].complete({ authenticated: true, messages_stored: 12 });
    expect((await send("status", ticket)).json()).toEqual({ ...ticket, mode: "qr", state: "done" });
  });
  it("usa telefone sem expor número, descarta eventos de outro método e apaga o código ao conectar", async () => {
    const { start, clients, send } = setup();
    const phone = "5511000000000";
    const ticket = await start("phone", phone);
    clients[0].complete({ authenticated: false });
    expect(spawn.mock.calls[1][1]).toEqual(["--events", "--json", "auth", "--phone", phone, "--idle-exit", "15s"]);
    clients[1].event("qr_code", { code: "privado" });
    clients[1].event("pair_code", { phone, code: "ABCD-3456" });
    const state = await send("status", ticket);
    expect(state.json().code).toBe("ABCD-3456");
    expect(state.body).not.toContain(phone);
    expect(state.json().image).toBeUndefined();
    clients[1].event("connected", {});
    expect((await send("status", ticket)).json()).toEqual({ ...ticket, mode: "phone", state: "syncing" });
  });
  it.each([
    ["sync", false],
    ["qr", true],
    ["phone", true],
  ] as const)("protege sessão preexistente em %s", async (mode, authenticated) => {
    const { start, clients, send } = setup();
    const ticket = await start(mode, mode === "phone" ? "5511000000000" : undefined);
    clients[0].complete({ authenticated, phone: "privado" });
    const state = await send("status", ticket);
    expect(state.body).not.toContain("privado");
    expect(state.json().state).toBe("error");
    expect(spawn).toHaveBeenCalledTimes(1);
  });
  it("sincroniza uma única vez, em modo discreto e sem conteúdo na resposta", async () => {
    const { start, clients, send } = setup();
    const ticket = await start("sync");
    clients[0].complete({ authenticated: true });
    expect(spawn.mock.calls[1][1]).toEqual([
      "--events",
      "--json",
      "sync",
      "--once",
      "--presence-mode",
      "quiet",
      "--idle-exit",
      "15s",
    ]);
    clients[1].complete({ synced: true, messages_stored: 24 });
    expect((await send("status", ticket)).json()).toEqual({ ...ticket, mode: "sync", state: "done" });
  });
  it("interrompe a operação cancelada, mantendo a trava até a saída", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "setTimeout", "clearInterval", "clearTimeout", "Date"] });
    const { start, clients, send } = setup();
    const ticket = await start("phone", "5511000000000");
    clients[0].complete({ authenticated: false });
    clients[1].event("pair_code", { code: "ABCD-3456" });
    expect((await send("cancel", ticket)).json()).toEqual({ ok: true });
    expect(clients[1].kill).toHaveBeenCalledWith("SIGTERM");
    expect((await send("status", ticket)).body).not.toContain("ABCD-3456");
    expect((await send("start", { mode: "qr" })).statusCode).toBe(409);
    vi.advanceTimersByTime(2100);
    expect(clients[1].kill).toHaveBeenCalledWith("SIGKILL");
    clients[1].emit("close", null);
    vi.advanceTimersByTime(32000);
    expect((await send("status", ticket)).statusCode).toBe(404);
  });
  it("interrompe a sessão ao desativar o recurso, inclusive durante a pré-consulta", async () => {
    const { settings, start, clients, send } = setup();
    const ticket = await start();
    settings.enabled = false;
    clients[0].complete({ authenticated: false });
    expect((await send("status", ticket)).json().state).toBe("error");
    expect(spawn).toHaveBeenCalledTimes(1);
  });
  it("limita duração mesmo com consultas periódicas", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    const { start, clients, send } = setup();
    const ticket = await start();
    clients[0].complete({ authenticated: false });
    for (let i = 0; i < 4; i++) {
      vi.advanceTimersByTime(40000);
      expect((await send("status", ticket)).json().state).toBe("waiting");
    }
    vi.advanceTimersByTime(20000);
    expect((await send("status", ticket)).json().state).toBe("error");
    expect(clients[1].kill).toHaveBeenCalledWith("SIGTERM");
  });
  it("impede início depois de cancelar a consulta inicial", async () => {
    const { start, clients, send } = setup();
    const ticket = await start();
    await send("cancel", ticket);
    clients[0].complete({ authenticated: false });
    expect(spawn).toHaveBeenCalledTimes(1);
  });
  it("rejeita saídas ambíguas e limita dados de diagnóstico", async () => {
    const { start, clients, send } = setup();
    const first = await start();
    clients[0].complete({ authenticated: "false" });
    expect((await send("status", first)).json().state).toBe("error");
    const second = await start();
    clients[1].complete({ authenticated: false });
    clients[2].stderr.write("privado".repeat(10000));
    const status = await send("status", second);
    expect(status.body).not.toContain("privado");
    expect(status.json().state).toBe("error");
    expect(clients[2].kill).toHaveBeenCalledWith("SIGTERM");
  });

  it("interrompe ao encerrar o servidor e ignora segredos pendentes", async () => {
    const { app, start, clients } = setup();
    await start();
    clients[0].complete({ authenticated: false });
    clients[1].event("qr_code", { code: "somente-no-processo" });
    await app.close();
    expect(clients[1].kill).toHaveBeenCalledWith("SIGTERM");
    clients[1].emit("close", 0);
  });
  it("encerra uma sessão abandonada mesmo sem novos pedidos", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    const { start, clients, send } = setup();
    const ticket = await start("phone", "5511000000000");
    clients[0].complete({ authenticated: false });
    clients[1].event("pair_code", { code: "ABCD-5678" });
    vi.advanceTimersByTime(46000);
    expect(clients[1].kill).toHaveBeenCalledWith("SIGTERM");
    const result = await send("status", ticket);
    expect(result.body).not.toContain("ABCD-5678");
    expect(result.json().state).toBe("error");
  });
  it("limpa o código após um minuto mesmo se a sessão continuar ativa", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    const { start, clients, send } = setup();
    const ticket = await start("phone", "5511000000000");
    clients[0].complete({ authenticated: false });
    clients[1].event("pair_code", { code: "ABCD-5678" });
    vi.advanceTimersByTime(30000);
    expect((await send("status", ticket)).json().code).toBe("ABCD-5678");
    vi.advanceTimersByTime(30000);
    expect((await send("status", ticket)).json()).toEqual({ ...ticket, mode: "phone", state: "waiting" });
  });
  it("impede diagnósticos do processo na resposta pública", async () => {
    const { start, clients, send } = setup();
    const ticket = await start();
    clients[0].emit("error", Error("dados privados da sessão"));
    clients[0].emit("close", 1);
    const result = await send("status", ticket);
    expect(result.body).not.toContain("dados privados");
    expect(result.json().state).toBe("error");
  });
});
