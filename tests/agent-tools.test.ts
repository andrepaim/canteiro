import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { prepare } from "../src/agent/tools.ts";
import { fromMessage, fromMovement } from "../src/inbox/intake.ts";
import { fixture } from "./fixture.ts";

const link = { kind: "link", movement: "T1", bill: "B1", evidence: ["T1", "M1"], reason: "Sinal da cozinha." };
function sample() {
  const { today, project: p, now } = fixture();
  p.finance.milestones.push({ id: "privado", name: "Sinal da cozinha", due: today, amount: 260000 });
  const tx = fromMovement(p, "movimento-secreto", {
    day: today,
    party: p.client,
    amount: 260000,
    direction: "in",
    memo: "Banco secreto",
  });
  const chat = "fulano@example.org";
  const thread = createHash("sha256").update(chat).digest("hex");
  const m = fromMessage(p, {
    origin: "WhatsApp",
    ref: "mensagem-secreta",
    day: today,
    author: p.client,
    context: "Segredo",
    text: "Paguei o sinal da cozinha. R$ 2.600,00. Helena Duarte. Contato +55 11 98888 7777.",
    source: { thread, at: now, owner: false },
  });
  if (!m.source) throw Error();
  return { p, today, m: { ...m, source: m.source }, tx, chat, now };
}
describe("Escopo da investigação da obra", () => {
  it("só usa códigos na consulta, resolve o vínculo localmente e não grava alterações", () => {
    const { p, tx, m, today } = sample();
    const unselected = { ...m, ref: "oculta", text: "Outra mensagem particular" };
    p.automation = { queue: [tx, m, unselected] };
    const before = structuredClone(p);
    const run = prepare(p, "payment", [tx, m], today);
    expect(run.tools.map((t) => t.name)).toEqual([
      "readMessages",
      "readMovement",
      "listEligibleBills",
      "checkExistingPayment",
      "submitFinding",
    ]);
    const [messages, movement, bills, previous, submit] = run.tools;
    const payload = JSON.stringify([
      run.instructions,
      run.prompt,
      messages.execute({}),
      movement.execute({}),
      bills.execute({}),
      previous.execute({}),
      run.tools,
    ]);
    for (const secret of [
      p.client,
      p.id,
      m.source?.thread,
      m.ref,
      tx.ref,
      "Segredo",
      "Banco secreto",
      unselected.text,
      "260000",
      "2.600",
      "98888",
      "part:privado",
    ])
      expect(payload).not.toContain(secret);
    expect(messages.execute({})).toMatchObject([
      { id: "M1", author: "P1", text: expect.stringContaining("[valor V1]") },
    ]);
    expect(movement.execute({})).toEqual({ id: "T1", party: "P1", amount: "V1", day: today, direction: "in" });
    expect(bills.execute({})).toMatchObject([{ id: "B1", party: "P1", open: "V1", exact: true, sameParty: true }]);
    expect(submit.execute({ finding: link })).toEqual({ ok: true });
    expect(run.validate(link)).toEqual({
      reason: link.reason,
      evidence: [tx.ref, m.ref],
      candidate: { ...tx, suggestion: { ...tx.suggestion, targetId: "part:privado" } },
    });
    expect(p).toEqual(before);
  });

  it("exige as consultas correspondentes antes de uma proposta positiva", () => {
    const { p, tx, m, today } = sample();
    for (const omitted of ["readMovement", "readMessages", "listEligibleBills", "checkExistingPayment"]) {
      const { tools } = prepare(p, "payment", [tx, m], today);
      const submit = tools.find((t) => t.name === "submitFinding");
      const unread = tools.find((t) => t.name === omitted);
      if (!submit || !unread) throw Error();
      for (const t of tools) if (t !== submit && t !== unread) t.execute({});
      expect(() => unread.execute({ projectId: "inventado" })).toThrow();
      expect(() => submit.execute({ finding: link })).toThrow();
      unread.execute({});
      expect(submit.execute({ finding: link })).toEqual({ ok: true });
    }
  });
  it("nega novos escopos, registros ausentes, datas futuras, fontes forjadas e citações inventadas", () => {
    const { p, tx, m, today } = sample();
    const run = prepare(p, "payment", [tx, m], today);
    for (const tool of run.tools) expect(() => tool.execute({ projectId: p.id })).toThrow();
    for (const finding of [
      { ...link, evidence: ["M1"] },
      { ...link, evidence: ["T1", "T1"] },
      { ...link, evidence: ["T1", "M2"] },
      { ...link, amount: 2 },
      { ...link, bill: "B2" },
      { ...link, reason: "a".repeat(301) },
      { kind: "no_match", movement: "T2", reason: "Sem conta", evidence: ["T1"] },
      { kind: "progress", task: "A1", progress: 70, evidence: ["M1"], reason: "Outra tarefa." },
    ])
      expect(() => run.validate(finding)).toThrow();
    for (const items of [
      [],
      [tx, tx],
      [tx, m, m],
      [m],
      [{ ...tx, ref: "outro" }],
      [tx, { ...m, day: "2030-01-01" }],
      [tx, { ...m, fileId: "file" }],
      [tx, { ...m, source: { ...m.source, missing: true } }],
    ])
      expect(() => prepare(p, "payment", items, today)).toThrow();
    expect(run.validate({ kind: "ambiguous", movement: "T1", question: "Qual parcela?", evidence: ["T1"] })).toEqual({
      reason: "Qual parcela?",
      evidence: [tx.ref],
    });
    expect(run.validate({ kind: "no_match", movement: "T1", reason: "Sem vínculo.", evidence: ["T1"] })).toEqual({
      reason: "Sem vínculo.",
      evidence: [tx.ref],
    });
  });

  it("exige contraparte, valor e uma referência que distinga parcelas iguais", () => {
    const { p, tx, m, today } = sample();
    p.finance.milestones.push({ id: "outro", name: "Sinal da sala", due: today, amount: 260000 });
    const run = prepare(p, "payment", [tx, m], today);
    expect(run.validate(link).candidate?.suggestion).toMatchObject({ targetId: "part:privado" });
    for (const f of [
      { ...link, evidence: ["T1"] },
      { ...link, bill: "B2" },
    ])
      expect(run.validate(f).candidate).toBeUndefined();
    for (const text of ["Paguei o sinal", "Paguei cozinha e sala", "Não paguei a cozinha", "Discussão do preço"]) {
      expect(prepare(p, "payment", [tx, { ...m, text }], today).validate(link).candidate).toBeUndefined();
    }
    p.finance.milestones.pop();
    p.finance.milestones[0].amount++;
    expect(prepare(p, "payment", [tx, m], today).validate(link).candidate).toBeUndefined();
    p.finance.milestones[0].amount--;
    p.client = "Outra Pessoa";
    expect(prepare(p, "payment", [tx, m], today).validate(link).candidate).toBeUndefined();
  });
  it("encaminha estornos e movimentos já lançados para revisão manual", () => {
    const { p, tx, m, today, now } = sample();
    if (tx.suggestion.kind !== "payment") throw Error();
    tx.suggestion.memo = "Estorno";
    expect(prepare(p, "payment", [tx, m], today).validate(link).candidate).toBeUndefined();
    tx.suggestion.memo = "Crédito";
    p.finance.milestones.push({ ...p.finance.milestones[0], id: "outro" });
    p.finance.payments.push({
      ...tx.suggestion,
      targetId: "part:outro",
      sourceId: "",
      id: "baixa",
      fileId: "",
      created: now,
    });
    const run = prepare(p, "payment", [tx, m], today);
    expect(run.tools[3].execute({})).toMatchObject({ manual: 1 });
    expect(run.validate(link).candidate).toBeUndefined();
    p.finance.payments[0].sourceId = tx.ref;
    expect(prepare(p, "payment", [tx, m], today).validate(link).candidate).toBeUndefined();
  });
});
describe("Investigação de campo", () => {
  it("só aceita avanço explícito de uma tarefa identificada, com referências da conversa", () => {
    const { p, m, today } = sample();
    p.planning.tasks.push({
      id: "eletrica",
      name: "Elétrica",
      phaseId: "fase",
      progress: 10,
      serviceId: "",
      roomId: "",
      workerId: "",
      start: today,
      end: today,
      dependencies: [],
    });
    m.text = "Elétrica ficou em 70%";
    const context = {
      ...m,
      ref: "contexto",
      text: "Obra em execução.",
      source: { ...m.source, at: `${today}T10:00:00Z` },
    };
    const report = { kind: "progress", task: "A1", progress: 70, evidence: ["M2", "M1"], reason: "Avanço informado." };
    const run = prepare(p, "progress", [m, context], today);
    expect(run.tools.map((t) => t.name)).toEqual(["readMessages", "listTasks", "submitFinding"]);
    expect(run.validate(report).candidate).toMatchObject({
      ref: m.ref,
      supporting: [context.ref],
      suggestion: { kind: "progress", taskId: "eletrica", progress: 70 },
    });
    expect(run.validate({ ...report, progress: 90 }).candidate).toBeUndefined();
    expect(() => run.validate({ ...report, task: "A2" })).toThrow();
    expect(() =>
      prepare(p, "progress", [m, { ...context, source: { ...context.source, thread: "outro" } }], today),
    ).toThrow();
    expect(
      prepare(p, "progress", [m, { ...context, text: "Correção! Apenas 40%" }], today).validate(report).candidate,
    ).toBeUndefined();
    expect(p.planning.tasks[0].progress).toBe(10);
  });
  it("verifica fornecedor, pedido, unidade e saldo e separa o acompanhamento", () => {
    const { p, m, today, chat } = sample();
    p.connections = { chats: [{ id: chat, kind: "dm", person: "supplier:s1", name: "Fornecedor" }] };
    p.planning.suppliers.push({ id: "s1", name: "Fornecedor", contact: "" });
    p.planning.materials.push({
      id: "cimento",
      name: "Cimento",
      phaseId: "",
      reimbursable: false,
      unit: "saco",
      quantity: 40,
      unitCost: 500,
      quotes: [{ id: "q", supplierId: "s1", requested: today, unitCost: 500, expected: today }],
      order: { quoteId: "q", unitCost: 500, day: today, due: today, expected: today },
      movements: [],
    });
    m.text = "Entreguei 20 dos 40 sacos. O restante chega sexta.";
    const run = prepare(p, "delivery", [m], today);
    const finding = { kind: "delivery", order: "O1", quantity: 20, evidence: ["M1"], reason: "Entrega parcial." };
    expect(run.validate(finding).candidate?.suggestion).toEqual({
      kind: "delivery",
      materialId: "cimento",
      day: today,
      quantity: 20,
    });
    expect(run.validate({ ...finding, quantity: 21 }).candidate).toBeUndefined();
    for (const text of ["Entreguei 20 caixas", "Entreguei 20 dos 45 sacos", "Vou entregar 20 sacos amanhã"])
      expect(prepare(p, "delivery", [{ ...m, text }], today).validate(finding).candidate).toBeUndefined();
    const followup = prepare(p, "followup", [m], today);
    expect(
      followup.validate({
        kind: "followup",
        title: "Conferir restante",
        reason: "Aguardar outra entrega",
        evidence: ["M1"],
      }).candidate?.suggestion,
    ).toMatchObject({ kind: "followup", owner: "", due: "" });
    expect(() => followup.validate(finding)).toThrow();
    expect(p.planning.materials[0].movements).toHaveLength(0);
    const reply = {
      ...m,
      ref: "revisao",
      text: "Foram apenas 18",
      source: { ...m.source, reply: m.ref, at: `${today}T14:00:00Z` },
    };
    p.automation = { queue: [m, reply] };
    // Even an unselected response forces review without exposing its content.
    const partial = prepare(p, "delivery", [m], today);
    expect(JSON.stringify(partial.tools[0].execute({}))).not.toContain(reply.text);
    expect(partial.validate(finding).candidate).toBeUndefined();
    expect(prepare(p, "delivery", [m, reply], today).validate(finding).candidate).toBeUndefined();
    p.automation.queue = [m];
    p.planning.materials[0].movements.push({ id: "1", kind: "Recebimento", quantity: 25, day: today, note: "" });
    expect(prepare(p, "delivery", [m], today).validate(finding).candidate).toBeUndefined();
    p.connections.chats[0].person = "supplier:s2";
    expect(() => prepare(p, "delivery", [m], today).validate(finding)).toThrow();
  });
});
