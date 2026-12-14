import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { category, extract, fileAttachment, type Preview } from "../src/automation/attachments.ts";
import { collect, due, merge } from "../src/automation/collect.ts";
import {
  applyAutomation,
  blankRules,
  checkLinks,
  initial,
  media,
  moveTransaction,
  pendingFiles,
} from "../src/automation/model.ts";
import { portal } from "../src/domain/portal.ts";
import { applyOwner } from "../src/domain/workspace.ts";
import { fromMessage, fromMovement } from "../src/intelligence/intake.ts";
import { evidence } from "../src/intelligence/schema.ts";
import { fixture } from "./fixture.ts";

function setup() {
  const ctx = fixture();
  const { project: p, workspace: w, today, now } = ctx;
  const id = "grupo@g.us";
  p.connections = {
    chats: [{ id, kind: "group", name: "Obra", person: "project" }],
    account: { id: "conta", name: "Banco" },
  };
  const rules = { ...blankRules(w), chats: [id], account: "conta" };
  const services = {
    active: () => true,
    options: () => ({ WhatsApp: true, Saldo: true, model: false }),
    syncWhatsApp: vi.fn(async () => true),
    syncSaldo: vi.fn(async () => true),
    ai: vi.fn(() => {
      throw Error("sem credenciais");
    }),
  };
  const m = fromMessage(p, {
    origin: "WhatsApp",
    day: today,
    author: "Equipa",
    ref: "pdf",
    text: "Anexo sem legenda",
    source: { at: now, thread: "grupo", media: "document", missing: true, owner: false },
  });
  const bank = fromMovement(p, "xyz", { amount: 200, day: today, direction: "out", party: "Loja", memo: "Pagamento" });
  const load = vi.fn(async () => ({ items: [m, bank], skipped: 0, syncedAt: now }));
  return { ctx, p, w, today, now, rules, services, m, bank, load };
}
describe("coleta agendada com autorização por obra", () => {
  it("não sincroniza ou aciona o modelo por padrão e mantém as entradas fora dos livros", async () => {
    const { p, w, today, now, rules, services, load } = setup();
    const plan = structuredClone(p);
    const result = await collect(w, p, today, now, rules, services, load);
    expect(result.state.queue).toHaveLength(2);
    expect(p).toEqual(plan);
    expect(services.syncSaldo).not.toHaveBeenCalled();
    expect(services.syncWhatsApp).not.toHaveBeenCalled();
    expect(services.ai).not.toHaveBeenCalled();
    expect(load).toHaveBeenCalledTimes(2);
    p.automation = { ...result.state, rules };
    expect(due(w, p, Date.parse(now) + 86400000)).toBe(false);
    rules.interval = 60;
    expect(due(w, p, Date.parse(now) + 3599999)).toBe(false);
    expect(due(w, p, Date.parse(now) + 3600000)).toBe(true);
    w.defaults = { ...initial, paused: true };
    expect(due(w, p, Date.parse(now) + 3600000)).toBe(false);
  });
  it("respeita filtros, detecta lacunas, vínculos removidos e leitura cancelada", async () => {
    const { p, w, today, now, rules, services, load } = setup();
    rules.sync = true;
    rules.kinds = [];
    const { state } = await collect(w, p, today, now, rules, services, load);
    expect(state.queue).toHaveLength(1);
    expect(services.syncWhatsApp).toHaveBeenCalledOnce();
    expect(services.syncSaldo).toHaveBeenCalledOnce();
    p.automation = { through: "2026-01-01" };
    await expect(collect(w, p, today, now, rules, services, load)).rejects.toThrow("lacuna");
    await expect(collect(w, p, today, now, rules, { ...services, active: () => false }, load)).rejects.toThrow(
      "ativação",
    );
    expect(() => checkLinks(p, { ...rules, chats: ["outro"] })).toThrow();
    expect(() => checkLinks(p, { ...rules, autoSupplier: rules.chats[0] })).toThrow();
  });
  it("interrompe a análise automática em conta compartilhada e transfere o movimento sem um lançamento", async () => {
    const { p, w, today, now, rules, services, bank, load } = setup();
    const other = structuredClone(p);
    other.id = "outra";
    other.automation = { rules };
    w.projects.push(other);
    const { state } = await collect(w, p, today, now, { ...rules, ai: true }, services, load);
    expect(state.lastError).toContain("compartilhadas");
    expect(services.ai).not.toHaveBeenCalled();
    p.automation = { ...state, rules };
    moveTransaction(w, p, { ref: bank.ref, target: other.id });
    expect(other.automation.queue?.[0].ref).toBe(bank.ref);
    expect(merge(w, p, [bank], today).queue.find((c) => c.ref === bank.ref)).toBeUndefined();
    expect(other.finance.payments).toHaveLength(0);
  });
  it("conserva o anexo aprovado como contexto e retira a sugestão importada da fila", () => {
    const { ctx, m, bank, p, w } = setup();
    p.automation = { queue: [m, bank] };
    expect(pendingFiles(p)).toHaveLength(1);
    applyOwner(w, p.id, "ai.triage", { messages: [evidence(m)], items: [bank], replace: [] }, ctx);
    expect(p.automation.queue).toHaveLength(0);
    expect(media(p)).toHaveLength(1);
    expect(pendingFiles(p)).toHaveLength(1);
    applyAutomation(p, "automation.dismiss", { ref: m.ref, undo: false });
    expect(pendingFiles(p)).toHaveLength(0);
    applyAutomation(p, "automation.dismiss", { ref: m.ref, undo: true });
    expect(pendingFiles(p)).toHaveLength(1);
  });
});
describe("arquivos privados", () => {
  function file(ref: string, text: string): Preview {
    const bytes = Buffer.from("%PDF-" + text);
    return {
      ref,
      bytes,
      day: "2026-01-01",
      hash: createHash("sha256").update(bytes).digest("hex"),
      original: "NF.pdf",
      mime: "application/pdf",
      author: "Vendedor",
      meta: { name: "arquivo.pdf", category: "Nota fiscal", description: "interno", amount: 678, party: "Loja" },
    };
  }
  it("guarda um original por obra, conserva o histórico e isola o cliente", () => {
    const { p, now } = setup();
    const storage = { put: vi.fn(), file: () => undefined };
    for (const doc of [file("a", "1"), file("b", "1"), file("c", "2")]) fileAttachment(p, doc, doc.meta, storage, now);
    expect(storage.put).toHaveBeenCalledTimes(2);
    expect(p.files.map((f) => f.intake?.version)).toEqual([1, 2]);
    expect(p.files[0].intake?.refs).toEqual(["a", "b"]);
    expect(portal(p, "Empresa").files).toEqual([]);
    expect(() => fileAttachment(p, file("a", "3"), file("a", "3").meta, storage, now)).toThrow("outro conteúdo");
    expect(() => fileAttachment(p, file("d", "4"), { ...file("d", "4").meta, linked: "outra" }, storage, now)).toThrow(
      "vínculo",
    );
  });
  it("confere a classificação e valida campos extraídos sem aceitar resposta parcial", async () => {
    expect(category("Orçamento maio", "application/pdf")).toBe("Cotação");
    expect(category("PIX", "image/jpeg")).toBe("Comprovante");
    const input = file("a", "teste");
    const fields = {
      ...input.meta,
      freight: null,
      validUntil: null,
      delivery: null,
      lines: [{ name: "Cimento", unit: "saco", quantity: 2, unitCost: 123 }],
    };
    const plan = vi.fn(async (_body: string) => ({
      status: "completed",
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(fields) }] }],
    }));
    expect(await extract(input, { model: "teste", plan })).toEqual(fields);
    const request = JSON.parse(plan.mock.calls[0][0]);
    expect(request.store).toBe(false);
    expect(request.input[0].content[0].type).toBe("input_file");
    expect(request.text.format.strict).toBe(true);
    await expect(extract(input, { model: "teste", plan: async () => ({ status: "incomplete" }) })).rejects.toThrow(
      "incompleta",
    );
  });
});

it("fraciona leituras grandes, identifica inconsistências e não guarda um resultado incompleto", async () => {
  const { p, w, today, now, rules, services, m } = setup();
  rules.account = "";
  const load = vi.fn(async (_job: typeof p, _day: string, period: { from: string; to: string }) => {
    if (period.from === "2026-04-15" && period.to === today) throw Error("Mais de 100 registros. Reduza o período.");
    return { items: [{ ...m, ref: period.from }], syncedAt: now, skipped: 0 };
  });
  const result = await collect(w, p, today, now, rules, services, load);
  expect(load).toHaveBeenCalledTimes(3);
  expect(result.state.queue?.map((c) => c.ref)).toEqual(["2026-04-15", "2026-04-19"]);
  expect(p.automation).toBeUndefined();
});
it("arquivamento automático aceita apenas PDFs recebidos de um fornecedor exclusivo", async () => {
  const { p, w, today, now, rules, services, m } = setup();
  const chat = rules.chats[0];
  p.planning.suppliers.push({ id: "fornecedor", name: "Loja", contact: "" });
  p.connections = { chats: [{ id: chat, kind: "dm", name: "Atendimento", person: "supplier:fornecedor" }] };
  rules.autoSupplier = chat;
  rules.account = "";
  if (!m.source) throw Error("A amostra exige metadados.");
  const source = { ...m.source, thread: createHash("sha256").update(chat).digest("hex"), mime: "application/pdf" };
  const load = async () => ({
    items: [
      { ...m, source },
      { ...m, ref: "minha", source: { ...source, owner: true } },
      { ...m, ref: "planilha", source: { ...source, mime: "application/octet-stream" } },
    ],
    syncedAt: now,
    skipped: 0,
  });
  const fetchDoc = vi.fn(async () => ({ mime: "application/pdf" }) as Preview);
  const result = await collect(w, p, today, now, rules, services, load, fetchDoc);
  expect(result.files).toHaveLength(1);
  expect(fetchDoc).toHaveBeenCalledOnce();
  w.projects.push({ ...p, id: "outra" });
  expect((await collect(w, p, today, now, rules, services, load, fetchDoc)).files).toHaveLength(0);
  expect(fetchDoc).toHaveBeenCalledOnce();
});
it("as propostas preparadas ficam para revisão, sem repetir a análise da mesma fila", async () => {
  const { p, w, today, now, rules, services, m } = setup();
  rules.ai = true;
  rules.account = "";
  const plan = vi.fn(async () => ({
    status: "completed",
    output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ rows: [] }) }] }],
  }));
  const load = async () => ({ items: [{ ...m, text: "Bom dia", source: undefined }], syncedAt: now, skipped: 0 });
  const enabled = { ...services, ai: () => ({ plan, model: "teste" }) };
  const { state } = await collect(w, p, today, now, rules, enabled, load);
  expect(state.proposals).toEqual([]);
  p.automation = state;
  await collect(w, p, today, now, rules, enabled, load);
  expect(plan).toHaveBeenCalledOnce();
  expect(p.inbox.entries).toHaveLength(0);
});

it("agenda no servidor, retoma com sobreposição e interrompe na pausa da empresa", async () => {
  const { w, p, rules, m, now, today } = setup();
  const { archive } = await import("../src/server/storage.ts");
  const { registerAutomation } = await import("../src/automation/routes.ts");
  const { default: fastify } = await import("fastify");
  const live = await import("../src/intelligence/live.ts");
  const commands = await import("../vendor/work-ledger/src/connectors/run.ts");
  const load = vi.spyOn(live, "read").mockResolvedValue({ items: [m], syncedAt: now, skipped: 0 });
  vi.spyOn(commands, "runner").mockReturnValue(async () => ({ ok: false, refusal: "not-installed" }));
  p.automation = { rules: { ...rules, account: "", interval: 60 } };
  const db = archive(":memory:", () => w);
  const app = fastify();
  const start = Date.parse(now);
  let tick = start;
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  try {
    const sync = vi.fn(async () => true);
    registerAutomation(app, {
      db,
      demo: false,
      time: () => tick,
      today: () => today,
      get: db.read,
      project: () => p,
      owner: () => "teste",
      options: () => ({ WhatsApp: true, Saldo: false, model: false }),
      ai: () => {
        throw Error();
      },
      syncSaldo: sync,
      syncWhatsApp: sync,
      checked: (fn) => fn(),
    });
    await vi.advanceTimersByTimeAsync(60000);
    expect(load).toHaveBeenCalledOnce();
    expect(db.read().projects[0].automation?.queue).toHaveLength(1);
    expect(db.events()[0]).toMatchObject({ kind: "automation.scheduled" });
    tick += 3600000;
    await vi.advanceTimersByTimeAsync(60000);
    expect(load).toHaveBeenCalledTimes(2);
    expect(load.mock.calls[1][2]).toMatchObject({ from: "2026-04-20", to: today });
    expect(db.read().projects[0].automation?.queue).toHaveLength(1);
    db.change(
      { id: p.id, type: "automation.defaults", revision: db.read().revision, now, key: "pause", actor: "owner" },
      (state) => {
        state.defaults = { ...initial, paused: true };
        return p.id;
      },
    );
    tick += 3600000;
    await vi.advanceTimersByTimeAsync(60000);
    expect(load).toHaveBeenCalledTimes(2);
    expect(sync).not.toHaveBeenCalled();
  } finally {
    await app.close();
    db.close();
    vi.useRealTimers();
    vi.restoreAllMocks();
  }
});
