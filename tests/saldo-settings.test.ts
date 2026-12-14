import Fastify from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerSaldo } from "../src/connections/saldo.ts";

type Runner = NonNullable<Parameters<typeof registerSaldo>[2]>;
const demo = {
  clientId: "ficticio-app",
  clientSecret: "segredo-simulado",
  itemIds: ["item-ficticio", "item-ficticio"],
};
const api = "/api/ai/saldo/";
async function setup(runner: Runner, enabled = true) {
  const app = Fastify();
  const state = new Map<string, string>();
  const run = vi.fn(runner);
  await registerSaldo(
    app,
    {
      enabled: () => enabled,
      get: (key) => state.get(key),
      set: (key, value) => {
        if (value) state.set(key, value);
        else state.delete(key);
      },
    },
    run,
  );
  const get = (path: string) => app.inject({ method: "GET", url: api + path });
  const post = (path: string, data: object) => app.inject({ method: "POST", url: api + path, payload: data });
  return { get, post, run, state };
}
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("configuração do Saldo", () => {
  it("allows first sync on a new Saldo profile", async () => {
    const { get } = await setup(async () => ({ code: 3, json: null }));
    expect((await get("status")).json()).toMatchObject({
      available: true,
      missingProfile: true,
      connected: false,
      accounts: 0,
      latestSync: "never",
    });
  });
  it("explica a falta do perfil sem expor caminhos nos diagnósticos", async () => {
    const { post } = await setup(async () => ({
      code: 4,
      json: {
        mode: "local",
        healthy: false,
        checks: [
          { id: "database.access", status: "fail", summary: "/privado" },
          { id: "doctor.remaining", status: "skipped" },
        ],
      },
    }));
    const response = await post("diagnose", { online: false });
    expect(response.json().checks).toEqual([
      { label: "Acesso ao perfil local", status: "fail" },
      { label: "Outras verificações", status: "skipped" },
    ]);
    expect(response.body).not.toContain("/privado");
  });
  it("ignora todas as operações quando desativado", async () => {
    const { get, post, run, state } = await setup(async () => {
      throw Error("Não executar");
    }, false);
    for (const path of ["accounts", "status"]) expect((await get(path)).statusCode).toBe(403);
    for (const path of ["credentials", "diagnose", "sync", "remove"])
      expect((await post(path, demo)).statusCode).toBe(403);
    expect(state.size).toBe(0);
    expect(run).not.toHaveBeenCalled();
  });
  it("informa somente o resumo permitido do perfil local", async () => {
    const { get, run } = await setup(async () => ({
      code: 0,
      json: {
        database: "dado-privado",
        readOnly: { turnedOnBy: "--read-only" },
        accounts: 2,
        latestSync: { status: "completed", completedAt: "2026-06-01T14:30:00.000Z", error: "dado-privado" },
      },
    }));
    const status = await get("status");
    expect(status.json()).toMatchObject({
      connected: true,
      accounts: 2,
      configured: false,
      latestSync: "completed",
      completedAt: "2026-06-01T14:30:00.000Z",
    });
    expect(status.body).not.toContain("dado-privado");
    expect(run.mock.calls[0][0]).toEqual(["--json", "--redact", "--read-only", "status"]);
    expect(status.headers["cache-control"]).toBe("no-store");
  });
  it("confere o esquema e consulta IDs opacos sem metadados financeiros", async () => {
    const { get, run } = await setup(async (args) =>
      args.includes("schema")
        ? { code: 0, json: { tables: [{ name: "accounts", columns: [{ name: "id" }, { name: "name" }] }] } }
        : {
            code: 0,
            json: { rows: [{ id: "conta-simulada", name: "Cartão de exemplo", balance: 1000 }], truncated: false },
          },
    );
    expect((await get("accounts")).json()).toEqual([{ id: "conta-simulada", name: "Cartão de exemplo" }]);
    expect(run.mock.calls[0][0]).toEqual(["--json", "--redact", "--read-only", "query", "schema"]);
    expect(run.mock.calls[1][0]).toEqual(["--json", "--redact", "--read-only", "query", "run", "--max-rows", "5000"]);
    expect(run.mock.calls[1][2]).toBe("SELECT id, name FROM accounts ORDER BY name, id");
  });
  it("recusa esquema incompatível, lista duplicada e leituras parciais", async () => {
    const invalid = await setup(async () => ({ code: 0, json: { tables: [] } }));
    expect((await invalid.get("accounts")).statusCode).toBe(409);
    expect(invalid.run).toHaveBeenCalledTimes(1);
    for (const truncated of [true, false]) {
      const { get } = await setup(async (args) => ({
        code: 0,
        json: args.includes("schema")
          ? { tables: [{ name: "accounts", columns: [{ name: "id" }, { name: "name" }] }] }
          : {
              rows: [
                { id: "a", name: "A" },
                { id: truncated ? "b" : "a", name: "B" },
              ],
              truncated,
            },
      }));
      expect((await get("accounts")).statusCode).toBe(409);
    }
  });
  it("salva no servidor, altera parcialmente e remove sem consultar a Pluggy nem devolver as chaves", async () => {
    const { post, run, state } = await setup(async () => {
      throw Error("não consultar");
    });
    for (const bad of [
      {},
      { ...demo, itemIds: [] },
      { ...demo, clientSecret: "a\nb" },
      { ...demo, itemIds: ["item 1"] },
      { ...demo, extra: true },
    ]) {
      const result = await post("credentials", bad);
      expect(result.statusCode).toBe(400);
      expect(result.body).not.toContain(demo.clientSecret);
    }
    expect((await post("credentials", demo)).json()).toEqual({ saved: true, items: 1 });
    expect((await post("credentials", { itemIds: ["outra-conexao"] })).json()).toEqual({ saved: true, items: 1 });
    expect(JSON.parse(state.get("saldo.pluggy") ?? "")).toEqual({ ...demo, itemIds: ["outra-conexao"] });
    expect((await post("remove", {})).statusCode).toBe(400);
    expect(state.size).toBe(1);
    expect((await post("remove", { confirm: true })).json()).toEqual({ removed: true });
    expect(state.size).toBe(0);
    expect(run).not.toHaveBeenCalled();
  });
  it("diagnostica offline inclusive quando o CLI sai com conflito, sem expor detalhes privados", async () => {
    const { post, run } = await setup(async (args) => ({
      code: 4,
      json: {
        mode: args.includes("--local") ? "local" : "online",
        healthy: false,
        checks: [
          { id: "config.pluggy", status: "fail", details: demo },
          { id: "dado-privado", status: "warning" },
        ],
      },
    }));
    const result = await post("diagnose", {});
    expect(result.json()).toEqual({ healthy: false, checks: [{ label: "Credenciais e conexões", status: "fail" }] });
    expect(run.mock.calls[0][0]).toEqual(["--json", "--redact", "--read-only", "doctor", "--local"]);
    expect((await post("diagnose", { online: true })).statusCode).toBe(400);
    expect(run).toHaveBeenCalledTimes(1);
    expect((await post("diagnose", { online: true, confirm: true })).statusCode).toBe(200);
    expect(run.mock.calls[1][0]).toContain("--online");
  });
  it("exige consentimento, respeita somente leitura e envia credenciais apenas no ambiente do processo simulado", async () => {
    const { post, run } = await setup(async () => ({
      code: 0,
      json: { mode: "incremental", counts: {}, database: "privado", itemIds: demo.itemIds },
    }));
    await post("credentials", demo);
    expect((await post("sync", {})).statusCode).toBe(400);
    expect((await post("sync", { confirm: true, full: true })).statusCode).toBe(400);
    vi.stubEnv("SALDO_READ_ONLY", "1");
    expect((await post("sync", { confirm: true })).statusCode).toBe(409);
    expect(run).not.toHaveBeenCalled();
    vi.stubEnv("SALDO_READ_ONLY", "0");
    vi.stubEnv("PLUGGY_API_KEY", "chave-simulada");
    vi.stubEnv("CANTEIRO_PASSWORD", "senha-simulada");
    expect((await post("sync", { confirm: true })).json()).toEqual({ synced: true });
    const [args, env, input] = run.mock.calls[0];
    expect(args).toEqual(["--json", "--redact", "sync", "--yes"]);
    expect(input).toBe("");
    expect(env.PLUGGY_CLIENT_ID).toBe(demo.clientId);
    expect(env.PLUGGY_CLIENT_SECRET).toBe(demo.clientSecret);
    expect(env.PLUGGY_ITEM_IDS).toBe("item-ficticio");
    expect(env.PLUGGY_API_KEY).toBeUndefined();
    expect(env.CANTEIRO_PASSWORD).toBeUndefined();
  });
  it("bloqueia concorrência e mantém erros privados", async () => {
    vi.stubEnv("SALDO_READ_ONLY", "0");
    let start!: () => void;
    let finish!: () => void;
    const active = new Promise<void>((resolve) => {
      start = resolve;
    });
    const done = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const { post, run } = await setup(async () => {
      start();
      await done;
      throw Error(demo.clientSecret);
    });
    const first = post("sync", { confirm: true }).then((r) => r);
    await active;
    expect((await post("sync", { confirm: true })).statusCode).toBe(409);
    expect((await post("credentials", demo)).statusCode).toBe(409);
    finish();
    const result = await first;
    expect(result.statusCode).toBe(503);
    expect(result.body).not.toContain(demo.clientSecret);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
