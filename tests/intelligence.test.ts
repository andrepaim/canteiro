import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { brl } from "../src/domain/common.ts";
import { apply as manualPayment, summary, targets } from "../src/finance/model.ts";
import { examples, fromMessage, fromMovement, manualStatement, probableProject } from "../src/intelligence/intake.ts";
import { answer, estimate, localDraft } from "../src/intelligence/local.ts";
import { apply, empty, pending, suggestInbox } from "../src/intelligence/model.ts";
import { draftSchema } from "../src/intelligence/schema.ts";
import { fixture } from "./fixture.ts";

function proposal(
  description = "Remover o piso da cozinha de 12 m² e instalar porcelanato, trocar 6 tomadas e pintar.",
) {
  return { ...localDraft(description), description, markup: 25, method: "Regras locais", validated: true };
}

describe("planejamento assistido", () => {
  it("propõe quantidades, equipe e custos editáveis e mantém a origem do plano", () => {
    const ctx = fixture(),
      p = ctx.project;
    const data = proposal();
    expect(data.plan.materials.find((m) => m.name === "Porcelanato")?.quantity).toBe(14);
    expect(data.plan.materials.find((m) => m.name.startsWith("Tomada"))?.quantity).toBe(6);
    expect(data.plan.phases.map((phase) => phase.name)).toContain("Pintura");
    expect(data.questions.length).toBeGreaterThan(0);
    expect(() => apply(ctx, "ai.plan", { ...data, validated: false })).toThrow();
    expect(p.planning.tasks).toHaveLength(0);
    data.plan.phases[0].tasks[0] = "Proteger elevador";
    data.plan.workers[0].dailyRate = 31500;
    apply(ctx, "ai.plan", data);
    expect(p.planning.tasks[0].name).toBe("Proteger elevador");
    expect(p.inbox.briefs[0]).toMatchObject(data);
    expect(p.finance.lines.every((line) => line.source.includes("Regras locais"))).toBe(true);
    expect(p.finance.lines).toHaveLength(data.plan.workers.length + data.plan.materials.length);
    expect(summary(p).estimated).toBe(estimate(data.plan));
    expect(p.finance.payments).toEqual([]);
  });
  it("protege a proposta aprovada e prepara um aditivo sem alterar o preço contratado", () => {
    const ctx = fixture(true),
      p = ctx.project;
    const previous = structuredClone(p.finance);
    const price = summary(p).price;
    apply(ctx, "ai.plan", proposal("Trocar piso de 8,5 m² e pontos hidráulicos"));
    expect(p.finance.lines).toEqual(previous.lines);
    expect(p.finance.proposals).toEqual(previous.proposals);
    expect(p.finance.changes.at(-1)?.status).toBe("Rascunho");
    expect(summary(p).price).toBe(price);
  });
  it("explicita hipóteses quando o escopo é genérico e rejeita limites inválidos", () => {
    const ctx = fixture();
    const d = proposal("Melhorar a varanda");
    expect(d.assumptions.join(" ")).toContain("provisória");
    expect(() => localDraft("Reformar 0m²")).toThrow();
    expect(() => localDraft("Reformar 10001m²")).toThrow();
    expect(() => apply(ctx, "ai.plan", { ...d, markup: 501 })).toThrow();
    d.plan.materials[0].quantity = 1.0001;
    expect(() => apply(ctx, "ai.plan", d)).toThrow();
    d.plan.materials[0].quantity = 1_000_000;
    d.plan.materials[0].unitCost = 999_999_999_999;
    expect(() => apply(ctx, "ai.plan", d)).toThrow();
  });
  it("produz planos limitados para áreas variadas e diversos serviços", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1000 }),
        fc.constantFrom("pintar", "elétrica", "demolir", "instalar pia", "piso"),
        (area, scope) => {
          const draft = localDraft(`${scope} em ${area} metros quadrados`);
          expect(draftSchema.safeParse(draft).success).toBe(true);
          expect(Number.isSafeInteger(estimate(draft.plan))).toBe(true);
        },
      ),
    );
  });
});

describe("evidências revisáveis", () => {
  it("ensaiar não altera caixa ou execução, confirmar cada tipo aplica somente a mudança revisada", () => {
    const ctx = fixture(true),
      p = ctx.project;
    const before = structuredClone(p);
    const items = examples(p, ctx.today);
    expect(items.map((i) => i.suggestion.kind).sort()).toEqual([
      "change",
      "delay",
      "delivery",
      "issue",
      "material",
      "payment",
      "progress",
      "worker",
    ]);
    apply(ctx, "ai.import", { items });
    expect(p.finance).toEqual(before.finance);
    expect(p.planning).toEqual(before.planning);
    expect(p.site).toEqual(before.site);
    const count = pending(p);
    apply(ctx, "ai.import", { items });
    expect(pending(p)).toBe(count);
    for (const entry of p.inbox.entries) {
      const suggestion = entry.suggestion.kind === "worker" ? { ...entry.suggestion, name: "Edna" } : entry.suggestion;
      apply(ctx, "ai.confirm", { id: entry.id, suggestion });
      expect(() => apply(ctx, "ai.confirm", { id: entry.id, suggestion })).toThrow();
      expect(() => apply(ctx, "ai.reject", { id: entry.id })).toThrow();
    }
    expect(pending(p)).toBe(0);
    expect(p.finance.payments).toHaveLength(before.finance.payments.length + 1);
    expect(p.planning.workers.at(-1)?.name).toBe("Edna");
    expect(p.inbox.entries.find((e) => e.original.kind === "worker")?.original).toMatchObject({
      name: "Caio • WhatsApp",
    });
    expect(p.site.issues).toHaveLength(before.site.issues.length + 1);
    expect(p.inbox.entries.every((e) => e.decided === ctx.now)).toBe(true);
    apply(ctx, "ai.import", { items });
    expect(pending(p)).toBe(0);
  });
  it("recusar preserva a evidência, bloqueia confirmação, e resiste à reimportação", () => {
    const ctx = fixture(),
      p = ctx.project;
    const item = fromMessage(p, {
      origin: "WhatsApp",
      day: ctx.today,
      author: "Ana",
      text: "Quero incluir uma torneira adicional por R$ 120,00",
      ref: "id",
    });
    expect(item.suggestion).toMatchObject({ kind: "change", price: 12000 });
    apply(ctx, "ai.import", { items: [item] });
    const entry = p.inbox.entries[0];
    expect(() =>
      apply(ctx, "ai.confirm", { id: entry.id, suggestion: { kind: "worker", name: "Pessoa", dailyRate: 100 } }),
    ).toThrow();
    apply(ctx, "ai.reject", { id: entry.id });
    apply(ctx, "ai.import", { items: [item] });
    expect(p.inbox.entries).toHaveLength(1);
    expect(entry.status).toBe("Recusada");
    expect(entry.text).toBe(item.text);
    expect(() => apply(ctx, "ai.confirm", { id: entry.id, suggestion: item.suggestion })).toThrow();
    expect(p.finance.changes).toEqual([]);
  });
  it("bloqueia comandos desconhecidos, clientes e anexos de outra obra", () => {
    const ctx = fixture();
    const item = examples(ctx.project, ctx.today)[0];
    expect(() => apply(ctx, "ai.import", { items: [{ ...item, fileId: "outra" }] })).toThrow();
    expect(() => apply(ctx, "ai.alterar", {})).toThrow();
    ctx.actor = "client";
    expect(() => apply(ctx, "ai.import", { items: [item] })).toThrow();
    expect(() => suggestInbox(ctx, item.suggestion, "relato")).toThrow();
  });
  it("não cria pagamento a partir de texto e não deduz conclusão negada", () => {
    const ctx = fixture(true);
    for (const text of [
      "Fiz um PIX de R$ 400",
      "Não terminei os pontos de luz",
      "O porcelanato acetinado não chegou",
    ]) {
      const result = fromMessage(ctx.project, { origin: "Campo", day: ctx.today, author: "Ana", ref: "msg", text });
      expect(result.suggestion.kind).toBe("issue");
    }
  });
});

describe("conciliação", () => {
  it("analisa extrato local com decimais brasileiros e bloqueia dados ambíguos", () => {
    const ctx = fixture(),
      p = ctx.project;
    const lines = manualStatement(p, "id;2026-04-20;-1.000,20;Loja;Pisos\nid2;2026-04-20;100;Cliente;Sinal", ctx.today);
    expect(lines[0].suggestion).toMatchObject({ amount: 100020, direction: "out", sourceId: "saldo:id" });
    expect(lines[1].suggestion).toMatchObject({ amount: 10000, direction: "in" });
    for (const row of [
      "id;2026-02-31;10;Ana;PIX",
      "id;2026-04-22;10;Ana;PIX",
      "id;2026-04-20;0;A;B",
      "id;2026-04-20;10,200;A;B",
      ";2026-04-20;10;A;B",
    ]) {
      expect(() => manualStatement(p, row, ctx.today)).toThrow("Linha 1");
    }
  });
  it("impede alterações em fatos bancários e duplicatas em toda a empresa", () => {
    const ctx = fixture(),
      p = ctx.project;
    const other = { ...fixture().project, id: "outra", inbox: empty(), name: "Consultório", client: "Carolina Silva" };
    ctx.workspace.projects.push(other);
    const items = manualStatement(p, "id;2026-04-20;-123,45;Carolina Silva;Pix", ctx.today);
    expect(probableProject(ctx.workspace, items[0])).toBe(other);
    apply(ctx, "ai.import", { items });
    const { id, suggestion } = p.inbox.entries[0];
    for (const edit of [{ amount: 1 }, { day: "2026-04-19" }, { direction: "in" }, { sourceId: "x" }]) {
      expect(() => apply(ctx, "ai.confirm", { id, suggestion: { ...suggestion, ...edit } })).toThrow("extrato");
    }
    apply(ctx, "ai.confirm", { id, suggestion });
    apply({ ...ctx, project: other }, "ai.import", { items });
    expect(other.inbox.entries).toEqual([]);
    expect(summary(p).paid).toBe(12345);
  });
  it("sugere vínculo de mesmo valor e sentido", () => {
    const { project, today } = fixture(true);
    const t = targets(project)[0];
    const item = fromMovement(project, "01", {
      direction: t.direction,
      amount: t.open,
      day: today,
      party: t.party,
      memo: "teste",
    });
    expect(item.suggestion).toMatchObject({ targetId: t.id });
  });
});

it("responde com registros reais, inclusive vencimentos de sexta-feira e caixa", () => {
  const ctx = fixture(true),
    p = ctx.project;
  const ask = (q: string) => answer(q, p, ctx.workspace, ctx.today);
  expect(ask("O que vence até sexta-feira?").title).toContain("24/04/2026");
  expect(ask("Quanto falta gastar e receber?").lines.join(" ")).toContain(brl(summary(p).remaining));
  expect(ask("Quanto a empresa adiantou?").title).toContain(brl(summary(p).advanced));
  expect(ask("Caixa nos próximos 30 dias").lines.length).toBe(3);
  expect(ask("Avanço físico").page).toBe("plan");
  expect(ask("Materiais da obra").lines.join(" ")).toContain("Porcelanato acetinado");
  expect(ask("Pontos de atenção").lines.length).toBeGreaterThan(0);
  expect(ask("Qual o clima?").title).toContain("Não identifiquei");
});

it("anexa a evidência à ocorrência e conserva o conteúdo original", () => {
  const ctx = fixture();
  const file = { id: "imagem-1", name: "ponto.jpg", mime: "image/jpeg", size: 80, day: ctx.today };
  ctx.project.files.push(file);
  const item = fromMessage(ctx.project, {
    origin: "Campo",
    ref: "foto",
    author: "Ana",
    day: ctx.today,
    text: "O ponto ficou sem acabamento",
    fileId: file.id,
  });
  apply(ctx, "ai.import", { items: [item] });
  const entry = ctx.project.inbox.entries[0];
  apply(ctx, "ai.confirm", { id: entry.id, suggestion: { ...entry.suggestion, title: "Rever acabamento" } });
  expect(ctx.project.site.issues[0]).toMatchObject({ title: "Rever acabamento", files: [file.id] });
  expect(entry.original).toMatchObject({ title: item.text });
  expect(() => apply(ctx, "ai.import", { items: [{ ...item, day: "2026-04-22", ref: "futura" }] })).toThrow();
});

it("associa o movimento a uma baixa manual compatível sem contabilizar o pagamento duas vezes", () => {
  const ctx = fixture();
  const movement = { direction: "out" as const, amount: 8250, day: ctx.today, party: "Tintas", memo: "Lata" };
  manualPayment(ctx, "finance.payment", movement);
  const item = fromMovement(ctx.project, "id-1", movement);
  apply(ctx, "ai.import", { items: [item] });
  const entry = ctx.project.inbox.entries[0];
  apply(ctx, "ai.confirm", { id: entry.id, suggestion: entry.suggestion });
  expect(ctx.project.finance.payments).toHaveLength(1);
  expect(ctx.project.finance.payments[0].sourceId).toBe("saldo:id-1");
  expect(summary(ctx.project).paid).toBe(movement.amount);
});

describe("contraparte e vínculo na conciliação", () => {
  function setup() {
    const ctx = fixture();
    const p = ctx.project;
    const movement = {
      direction: "out" as const,
      amount: 8500,
      day: ctx.today,
      party: "José dos Santos",
      memo: "Frete",
    };
    function bill(party: string, amount = movement.amount) {
      manualPayment(ctx, "finance.bill.add", { name: "Conta de frete", party, amount, due: ctx.today });
      return `cost:${p.finance.bills.at(-1)?.id}`;
    }
    function review(party: string, id = "pix") {
      const candidate = fromMovement(p, id, { ...movement, party });
      apply(ctx, "ai.import", { items: [candidate] });
      const entry = p.inbox.entries[0];
      if (entry.suggestion.kind !== "payment") throw new Error("Movimento não encontrado");
      const suggestion = entry.suggestion;
      return {
        suggestion,
        confirm: (targetId = suggestion.targetId) =>
          apply(ctx, "ai.confirm", { id: entry.id, suggestion: { ...suggestion, targetId } }),
      };
    }
    return { ctx, p, movement, bill, review };
  }
  it("mantém a despesa de outra pessoa quando data, sentido e centavos são iguais", () => {
    const { ctx, p, movement, review } = setup();
    manualPayment(ctx, "finance.payment", movement);
    const incoming = review("Maria dos Santos");
    expect(incoming.suggestion.targetId).toBeUndefined();
    incoming.confirm();
    expect(summary(p).paid).toBe(2 * movement.amount);
    expect(p.finance.payments.map((t) => [t.party, t.sourceId])).toEqual([
      [movement.party, ""],
      ["Maria dos Santos", "saldo:pix"],
    ]);
  });
  it("prioriza a baixa quitada sobre contas abertas de mesmo valor, inclusive da mesma pessoa", () => {
    const { ctx, p, movement, review, bill } = setup();
    manualPayment(ctx, "finance.payment", movement);
    const other = bill("Fornecedor diferente");
    const same = bill(movement.party);
    const item = review(" JOSE  DOS  SANTOS ");
    expect(item.suggestion.targetId).toBe(p.finance.payments[0].targetId);
    item.confirm();
    expect(p.finance.payments).toHaveLength(1);
    expect(p.finance.payments[0].sourceId).toBe("saldo:pix");
    expect(targets(p).map((t) => t.id)).toEqual([other, same]);
  });
  it("exige o vínculo correto quando duas baixas manuais da mesma pessoa são compatíveis", () => {
    const { ctx, p, movement, review, bill } = setup();
    const a = bill(movement.party, 17000),
      b = bill(movement.party, 17000);
    for (const targetId of [a, b]) manualPayment(ctx, "finance.payment", { ...movement, targetId });
    const item = review(movement.party);
    expect(item.suggestion.targetId).toBeUndefined();
    expect(() => item.confirm()).toThrow("Mais de uma baixa");
    item.confirm(b);
    expect(p.finance.payments.map((t) => t.sourceId)).toEqual(["", "saldo:pix"]);
    expect(summary(p).paid).toBe(17000);
  });
  it("não sugere conta de terceiro só porque o saldo coincide", () => {
    const { p, review, bill } = setup();
    const other = bill("Transportadora da Vila");
    const item = review("José dos Santos");
    expect(item.suggestion.targetId).toBeUndefined();
    item.confirm();
    expect(targets(p).map((t) => t.id)).toEqual([other]);
  });
  it("pede uma escolha antes de liquidar contas abertas indistinguíveis", () => {
    const { p, review, movement, bill } = setup();
    const first = bill(movement.party),
      second = bill(movement.party);
    const item = review(movement.party);
    expect(item.suggestion.targetId).toBeUndefined();
    expect(() => item.confirm()).toThrow("Selecione o vínculo");
    item.confirm(second);
    expect(targets(p).map((t) => t.id)).toEqual([first]);
  });
  it("ignora estornos e nomes desconhecidos na associação automática", () => {
    const { ctx, p, movement, review } = setup();
    manualPayment(ctx, "finance.payment", movement);
    manualPayment(ctx, "finance.reverse", { id: p.finance.payments[0].id, reason: "Cadastro incorreto" });
    manualPayment(ctx, "finance.payment", { ...movement, party: "Sem identificação" });
    const item = review("Sem identificação");
    expect(item.suggestion.targetId).toBeUndefined();
    item.confirm();
    expect(p.finance.payments.map((t) => t.sourceId)).toEqual(["", "", "saldo:pix"]);
    expect(summary(p).paid).toBe(17000);
  });
  it("respeita o destino selecionado sem anexar o extrato à baixa de outra pessoa na mesma conta", () => {
    const { ctx, p, movement, review, bill } = setup();
    const account = bill(movement.party, 17000);
    manualPayment(ctx, "finance.payment", { ...movement, targetId: account });
    const item = review("Ana dos Santos");
    expect(item.suggestion.targetId).toBeUndefined();
    item.confirm(account);
    expect(p.finance.payments.map((t) => t.sourceId)).toEqual(["", "saldo:pix"]);
    expect(summary(p).paid).toBe(17000);
    expect(targets(p)).toEqual([]);
  });
});
