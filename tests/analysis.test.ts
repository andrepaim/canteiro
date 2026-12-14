import { describe, expect, it, vi } from "vitest";
import { accounts } from "../src/finance/model.ts";
import { analyze } from "../src/intelligence/analyze.ts";
import { fromMessage, fromMovement } from "../src/intelligence/intake.ts";
import { tasks } from "../src/planning/model.ts";
import { fixture } from "./fixture.ts";

function sample() {
  const { project: p, today } = fixture(true);
  const chat = fromMessage(p, {
    origin: "WhatsApp",
    day: today,
    author: "Francisca Monteiro",
    ref: "mensagem-privada",
    text: "O serviço avançou para 85%. Francisca Monteiro enviou R$ 12,34. Fone +55 (11) 98888-7766, CPF 123.456.789-10. Email pessoa@exemplo.com.",
    context: "grupo-privado",
  });
  const payment = fromMovement(p, "referencia-secreta", {
    day: today,
    amount: 1234,
    direction: "out",
    party: "Francisca Monteiro",
    memo: "extrato-sigiloso",
  });
  payment.context = "conta-privada";
  const account = accounts(p).filter((a) => a.open > 0);
  const target = account.find((a) => a.direction === "out" && a.open >= 1234);
  if (!target) throw Error("A amostra precisa de uma conta a pagar.");
  const alias = `C${account.indexOf(target) + 1}`;
  const items = [chat, payment];
  const progress = {
    row: "R1",
    proposal: { kind: "progress", taskId: "T1", progress: 85 },
    uncertain: false,
    related: "R2",
    rationale: "Percentual explícito na mensagem.",
  };
  const link = {
    row: "R2",
    proposal: { kind: "link", target: alias },
    uncertain: false,
    related: "R1",
    rationale: "Data e contraparte conferem.",
  };
  return { p, today, items, progress, link, target, account };
}
function fake(rows: unknown[]) {
  const fetcher = vi.fn(async (_url: unknown, _init?: RequestInit) =>
    Response.json({
      status: "completed",
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ rows }) }] }],
    }),
  );
  return { fetcher, key: "simulada", model: "simulado" };
}
describe("interpretação conjunta de WhatsApp e Saldo", () => {
  it("preserva evidência e fatos bancários, reordena a saída e resolve somente códigos da obra", async () => {
    const { p, today, items, progress, link, target } = sample();
    const before = structuredClone({ p, items });
    const options = fake([link, progress]);
    const result = await analyze(p, today, items, options);
    expect({ p, items }).toEqual(before);
    expect(result.map((r) => r.ref)).toEqual(items.map((r) => r.ref));
    expect(result[0].suggestion).toEqual({
      kind: "progress",
      progress: 85,
      taskId: tasks(p).find((t) => t.progress < 100)?.id,
    });
    expect(result[0].context).toContain("grupo-privado");
    expect(result[1].context).toContain("Mensagem relacionada");
    expect(result[1].context).toContain("serviço avançou");
    expect(result[1].context).toContain("conta-privada");
    expect(result[1].context).toContain(target.name);
    expect(result[1].suggestion).toEqual({ ...items[1].suggestion, targetId: target.id });
    expect(options.fetcher).toHaveBeenCalledOnce();
    const payload = JSON.parse(String(options.fetcher.mock.calls[0][1]?.body));
    expect(payload.store).toBe(false);
    expect(payload.tools).toBeUndefined();
    expect(payload.text.format.strict).toBe(true);
    const input = payload.input[0].content[0].text;
    for (const secret of [
      "referencia-secreta",
      "extrato-sigiloso",
      "conta-privada",
      "grupo-privado",
      "mensagem-privada",
      "Francisca",
      "Monteiro",
      "123.456",
      "98888",
      "pessoa@",
      "exemplo.com",
      target.id,
      p.id,
      p.client,
      p.address,
    ])
      expect(input).not.toContain(secret);
    const [message, bank] = JSON.parse(input).rows;
    expect(message.text).toContain("serviço avançou");
    expect(message.text).not.toContain("12,34");
    expect(bank.party).toBe(message.author);
    expect(bank.amount).toBe(message.amounts[0]);
    expect(bank).toMatchObject({ direction: "out", dayOffset: 0 });
    expect(Object.keys(bank).sort()).toEqual([
      "amount",
      "dayOffset",
      "direction",
      "eligible",
      "party",
      "row",
      "source",
    ]);
    expect(JSON.stringify(bank)).not.toContain("1234");
  });
  it("conserva o vínculo local quando a resposta declara ambiguidade", async () => {
    const { p, today, items, progress, link } = sample();
    const result = await analyze(p, today, items, fake([progress, { ...link, uncertain: true }]));
    expect(result[1].suggestion).toEqual(items[1].suggestion);
    expect(result[1].context).toContain("Ambíguo");
  });
  it("recusa referências inventadas, contas incompatíveis e alteração de identidade ou dinheiro", async () => {
    const { p, today, items, progress, link, account } = sample();
    const wrong = `C${account.findIndex((a) => a.direction === "in") + 1}`;
    for (const rows of [
      [progress, progress],
      [link],
      [link, { ...progress, related: "R1" }],
      [link, { ...progress, related: "R8" }],
      [link, { ...progress, proposal: { ...progress.proposal, taskId: "T999" } }],
      [link, { ...progress, proposal: { ...progress.proposal, progress: -1 } }],
      [link, { ...progress, proposal: link.proposal }],
      [progress, { ...link, proposal: { kind: "payment", amount: 500 } }],
      [progress, { ...link, proposal: { ...link.proposal, target: wrong } }],
      [progress, { ...link, proposal: { ...link.proposal, sourceId: "novo" } }],
      [progress, { ...link, proposal: { kind: "issue", title: "Nota", detail: "Teste" } }],
      [progress, { ...link, uncertain: "talvez" }],
    ])
      await expect(analyze(p, today, items, fake(rows))).rejects.toThrow("prévia local");
  });
  it("limita a consulta antes da rede e não reclassifica extrato como texto", async () => {
    const { p, today, items } = sample();
    const options = fake([]);
    for (const input of [
      [],
      [items[0], items[0]],
      Array.from({ length: 21 }, (_, n) => ({ ...items[0], ref: String(n) })),
      [{ ...items[1], ref: "outra" }],
      [{ ...items[1], suggestion: items[0].suggestion }],
      [{ ...items[0], fileId: "foto" }],
    ]) {
      await expect(analyze(p, today, input, options)).rejects.toThrow();
    }
    expect(options.fetcher).not.toHaveBeenCalled();
  });
  it("mantém a seleção intacta se o provedor falhar ou responder parcialmente", async () => {
    const { p, today, items } = sample();
    const original = structuredClone(items);
    for (const fetcher of [
      async () => Response.json({ status: "incomplete" }),
      async () => {
        throw Error("Erro privado");
      },
    ]) {
      await expect(analyze(p, today, items, { ...fake([]), fetcher })).rejects.toThrow(
        /prévia local|Falha ao consultar/,
      );
      expect(items).toEqual(original);
    }
  });
});

it("exige sessão e consentimento por consulta e não grava a análise antes da importação", async () => {
  const { buildApp } = await import("../src/server/app.ts");
  const password = "somente-testes-locais";
  const { items, today, p } = sample();
  const { fetcher } = fake([
    { row: "R1", related: null, proposal: { kind: "keep" }, uncertain: true, rationale: "Conferir contexto." },
  ]);
  vi.stubGlobal("fetch", fetcher);
  vi.stubEnv("CANTEIRO_OPENAI_KEY", "teste-simulado");
  vi.stubEnv("CANTEIRO_OPENAI_MODEL", "teste-modelo");
  const app = await buildApp({
    file: ":memory:",
    demo: false,
    password,
    clock: () => Date.parse(`${today}T15:00:00Z`),
  });
  try {
    const headers = { origin: "http://localhost", host: "localhost" };
    const url = "/api/ai/analyze";
    const anonymous = await app.inject({ method: "POST", headers, url, payload: {} });
    expect(anonymous.statusCode).toBe(401);
    const login = await app.inject({ method: "POST", headers, url: "/api/login", payload: { password } });
    const auth = { ...headers, cookie: String(login.headers["set-cookie"]).split(";")[0] };
    const created = await app.inject({
      method: "POST",
      headers: auth,
      url: "/api/command",
      payload: { projectId: "", key: crypto.randomUUID(), revision: 0, type: "project.new", data: p },
    });
    expect(created.statusCode).toBe(200);
    const payload = { projectId: created.json().selected, items: items.slice(0, 1) };
    for (const input of [payload, { ...payload, consent: false }]) {
      const rejected = await app.inject({ method: "POST", headers: auth, url, payload: input });
      expect(rejected.statusCode).toBe(400);
    }
    expect(fetcher).not.toHaveBeenCalled();
    const preview = await app.inject({ method: "POST", headers: auth, url, payload: { ...payload, consent: true } });
    expect(preview.statusCode).toBe(200);
    expect(preview.json()[0].context).toContain("Conferir contexto.");
    expect(fetcher).toHaveBeenCalledOnce();
    const state = await app.inject({ method: "GET", headers: auth, url: "/api/workspace" });
    expect(state.json().workspace).toEqual(created.json().workspace);
  } finally {
    await app.close();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
