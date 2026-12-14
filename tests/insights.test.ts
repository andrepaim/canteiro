import { describe, expect, it, vi } from "vitest";
import { portal } from "../src/domain/portal.ts";
import { createWorkspace } from "../src/domain/workspace.ts";
import { consult } from "../src/intelligence/insightRoutes.ts";
import {
  comparison,
  localEnquiry,
  localScope,
  records,
  relevant,
  scheduleBenchmark,
  similarProjects,
  weekly,
} from "../src/intelligence/insights.ts";
import { fixture } from "./fixture.ts";

function sample() {
  const { project: p, today, workspace: w } = fixture(true);
  p.inbox.messages = [
    {
      origin: "WhatsApp",
      day: today,
      ref: "wa:nao-divulgar",
      text: "Cotação dos azulejos",
      author: "contato privado",
      source: { at: today + "T12:00:00Z", thread: "conversa privada", owner: false, transcript: true },
    },
  ];
  const plan = vi.fn(async (_body: string): Promise<unknown> => ({}));
  const services = { get: () => w, project: () => p, ai: () => ({ model: "teste", plan }), today: () => today };
  const rows = records(p, today);
  const msg = rows.findIndex((r) => r.title.includes("transcrição"));
  const query = {
    mode: "ask",
    consent: true,
    text: "Há cotação?",
    projectId: p.id,
    revision: w.revision,
    selection: [msg],
  };
  const respond = (data: unknown) =>
    plan.mockResolvedValueOnce({
      status: "completed",
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(data) }] }],
    });
  return { p, w, services, query, respond, plan, msg, rows, today };
}
describe("assistente com evidências", () => {
  it("dimensiona os prazos apenas com amostras completas", () => {
    expect(scheduleBenchmark([], [5])).toBeUndefined();
    expect(
      scheduleBenchmark(
        [
          { planned: 10, duration: 15 },
          { planned: 0, duration: 20 },
        ],
        [1, 4],
      ),
    ).toMatchObject({ sample: 1, suggested: [2, 6], sum: 8 });
  });
  it("usa a ordem da seleção e limita o envio aos trechos visíveis", async () => {
    const { services, query, respond, plan, msg, rows } = sample();
    expect(relevant(rows, "Qual a cotação dos azulejos?")[0]).toBe(msg);
    const answer = { claims: [{ claim: "Há uma menção a azulejos.", refs: [1] }], gap: "Valor ausente." };
    respond(answer);
    expect(await consult(query, services)).toEqual(answer);
    const payload = JSON.parse(plan.mock.calls[0][0]);
    expect(payload.store).toBe(false);
    const prompt = JSON.parse(payload.input[0].content[0].text);
    expect(prompt.sources).toEqual([{ ref: 1, title: rows[msg].title, text: "Cotação dos azulejos" }]);
    expect(JSON.stringify(prompt)).not.toMatch(/nao-divulgar|contato privado|conversa privada|Recebido|Financeiro/);
  });
  it("recusa escopo implícito, revisão antiga e citações fora da seleção", async () => {
    const { services, query, respond, plan } = sample();
    for (const data of [{ consent: false }, { selection: [] }, { selection: [8800] }, { revision: 5 }]) {
      await expect(consult({ ...query, ...data }, services)).rejects.toThrow();
    }
    expect(plan).not.toHaveBeenCalled();
    respond({ claims: [{ claim: "Invenção", refs: [3] }], gap: "" });
    await expect(consult(query, services)).rejects.toThrow("fonte válida");
    respond({
      actions: [{ name: "Pintar", kind: "Alterar", task: 500, reason: "Sem correspondência" }],
      questions: [],
    });
    await expect(
      consult(
        { mode: "scope", text: "Pintar", consent: true, projectId: query.projectId, revision: query.revision },
        services,
      ),
    ).rejects.toThrow("fonte válida");
  });
  it("traz apenas adições, correções e exclusões explícitas", () => {
    const { p } = sample();
    const [a, b, c] = p.planning.tasks;
    const result = localScope(
      p,
      [a.name, b.name + " -> Reformar piso", "Excluir · " + c.name, "Nova tarefa"].join("\n"),
    );
    expect(result.actions.map((row) => [row.kind, row.task])).toEqual([
      ["Alterar", 2],
      ["Retirar", 3],
      ["Adicionar", null],
    ]);
    expect(localScope(p, "Excluir · inexistente").actions).toHaveLength(0);
  });
  it("rascunho de orçamento não cria outra obra e detecta coincidências", () => {
    const { w, p } = sample();
    const lead = localEnquiry("Cliente · " + p.client + "\nEndereço · Rua dos Jacarandás, 135\nTrocar piso");
    expect(lead.address).toBe("Rua dos Jacarandás, 135");
    expect(similarProjects(w, lead.client, lead.address, lead.name)).toEqual([p]);
    expect(w.projects).toHaveLength(1);
  });
  it("resumo ao cliente usa somente publicações recentes e dados do portal", () => {
    const { w, p, today } = sample();
    p.site.notes.push({
      id: "old",
      day: "2022-01-01",
      text: "muito antigo",
      files: [],
      next: "",
      phaseId: "",
      published: true,
    });
    for (const n of p.site.notes.filter((n) => !n.published)) n.text = "assunto privado";
    const text = weekly(portal(p, w.business), today);
    expect(text).toContain("pontos de água");
    expect(text).not.toMatch(/assunto privado|antigo|Cotação dos azulejos|contato privado/);
  });
  it("compara somente a mesma unidade e mantém a proposta aprovada", () => {
    const { id, today } = fixture();
    const w = createWorkspace(today, id, true);
    const [p, older] = w.projects;
    const base = structuredClone(p.finance);
    const m = p.planning.materials.find((m) => !m.reimbursable && m.order);
    if (!m?.order) throw Error("Amostra inválida");
    m.order.unitCost += 100;
    const estimate = () => comparison(p, w).items.find((row) => row.m.id === m.id);
    expect(estimate()?.ref?.sample).toBe(1);
    expect(estimate()?.delta).toBe(Math.round(m.quantity * 100));
    expect(comparison(p, w, [older.id]).items.every((i) => !i.ref)).toBe(true);
    m.unit = "unidade diferente";
    expect(estimate()?.delta).toBeUndefined();
    expect(estimate()?.ref).toBeUndefined();
    expect(p.finance).toEqual(base);
  });
});
