import { expect, it } from "vitest";
import { provider } from "../src/agent/providers.ts";
import { fromMessage, fromMovement } from "../src/inbox/intake.ts";
import { lookups } from "../src/operator/lookups.ts";
import { operatorTask, runOperator } from "../src/operator/model.ts";
import { handoffs, proposals } from "../src/operator/proposals.ts";
import { capabilities, type Rules } from "../src/operator/registry.ts";
import { fixture } from "./fixture.ts";

function sample() {
  const { workspace: w, project: p, today, now } = fixture(true);
  const source = fromMessage(p, {
    origin: "WhatsApp",
    ref: "secret-ref",
    day: today,
    author: p.client,
    text: "Conferir energia elétrica com Helena Duarte.",
    source: { owner: false, thread: "hidden-thread", at: now },
  });
  const movement = fromMovement(p, "secret-bank", {
    day: today,
    direction: "out",
    amount: 23560,
    party: "Segredo",
    memo: "Extrato secreto",
  });
  p.automation = { queue: [source, movement, { ...source, ref: "unselected", text: "Never sent" }] };
  const rules: Rules = Object.fromEntries(
    capabilities
      .filter((c) => c.level === "read" || c.level === "auto" || c.level === "review")
      .map((c) => [c.key, { mode: c.level === "read" ? "read" : "review" }]),
  );
  return { p, w, rules, today, goal: "Consultar a obra", refs: [source.ref, movement.ref], scheduled: false };
}

it("mapeia as leituras e propostas de cada permissão, sem cadastrar decisões humanas como ferramentas", () => {
  const scope = sample();
  const reads = lookups(scope);
  const entries = proposals(scope, reads);
  expect(new Set(reads.keys)).toEqual(
    new Set(capabilities.filter((c) => c.level === "read" && !c.calculation).map((c) => c.key)),
  );
  expect(new Set([...Object.keys(entries), ...handoffs])).toEqual(
    new Set(capabilities.filter((c) => c.level === "auto" || c.level === "review").map((c) => c.key)),
  );
  const before = structuredClone(scope.w);
  const { task } = operatorTask(scope);
  const payload = JSON.stringify([task, ...reads.keys.map((key) => reads.page(key, 0))]);
  for (const hidden of [
    "Never sent",
    "secret-ref",
    "secret-bank",
    "Extrato secreto",
    "hidden-thread",
    scope.p.client,
    scope.p.id,
    scope.p.address,
    scope.p.name,
    "finance.approve",
    "ai.confirm",
    "contract.apply",
  ])
    expect(payload).not.toContain(hidden);
  expect(scope.w).toEqual(before);
});

it("limita o escopo antes de enviar qualquer dado e bloqueia referências que não passaram por consulta", () => {
  const scope = sample();
  const { task } = operatorTask(scope);
  const [read, send] = task.tools;
  const submit = (key: string, data: object, evidence: string[] = []) =>
    send.execute({ finding: { answer: "Confirme.", operations: [{ key, data, evidence }] } });
  expect(() => submit("issue.create", { title: "Teste", detail: "Teste" }, ["R1"])).toThrow();
  expect(() => submit("diary.private", { day: scope.today, text: "Relato", published: true })).toThrow();
  expect(() => submit("diary.private", { day: scope.today, text: "Relato", files: ["R1"] })).toThrow();
  expect(() => submit("supplier.create", { name: "Teste", whatsapp: {} })).toThrow();
  expect(() => submit("finance.approve", { version: 2 })).toThrow();
  expect(() => submit("task.progress.increase", { taskId: scope.p.planning.tasks[0].id, progress: 99 })).toThrow();
  const { items } = read.execute({ key: "tasks.read" }) as { items: { id: string; progress: number }[] };
  expect(() => submit("task.progress.increase", { taskId: items[0].id, progress: 0 })).toThrow();
  expect(() => submit("task.update", { id: items[0].id, progress: 0 })).toThrow();
  expect(() => submit("invoice.link", { fileId: items[0].id, targetId: items[0].id })).toThrow();
  expect(() => read.execute({ key: "__proto__" })).toThrow();
  expect(() => operatorTask({ ...scope, refs: ["foreign-ref"] })).toThrow();
  expect(() => operatorTask({ ...scope, refs: ["project:foreign"] })).toThrow();
  expect(() => operatorTask({ ...scope, scheduled: true })).toThrow();
  expect(() => operatorTask({ ...scope, rules: { "messages.read": { mode: "read" } } })).toThrow();
  const blocked = operatorTask({ ...scope, refs: [], rules: { "tasks.read": { mode: "read" } } });
  expect(() => blocked.task.tools[0].execute({ key: "bills.read" })).toThrow();
  expect(() =>
    blocked.task.tools[1].execute({
      finding: { answer: "Teste", operations: [{ key: "issue.create", data: {}, evidence: [] }] },
    }),
  ).toThrow();
});

it("preserva o identificador original do extrato para conciliação e só expõe a seleção", () => {
  const scope = sample();
  const { task, result } = operatorTask(scope);
  const [read, send] = task.tools;
  const first = (key: string) => (read.execute({ key }) as { items: { id: string; ref: string }[] }).items[0];
  const bank = first("saldo.read");
  const account = first("bills.read");
  const finding = {
    answer: "Conferir",
    operations: [
      {
        key: "reconcile.out",
        data: { id: bank.id, parts: [{ targetId: account.id, amount: 23560 }] },
        evidence: [bank.ref],
      },
    ],
  };
  send.execute({ finding });
  expect(result().operations[0]).toMatchObject({
    key: "reconcile.out",
    data: { id: scope.refs[1] },
    evidence: [scope.refs[1]],
  });
});

it.each([true, false])("executa o ciclo Pi de uma solicitação, com permissão de escrita %s", async (write) => {
  const scope = sample();
  const before = structuredClone(scope.w);
  const usage = { calls: 0, tools: 0, input: 0, output: 0 };
  const requests: string[] = [];
  const source = provider(() => ({
    key: "fake",
    model: "fixture",
    fetcher: async (_, init) => {
      const body = String(init?.body);
      requests.push(body);
      const call = (name: string, args: unknown) => ({
        name,
        type: "function_call",
        call_id: `turn${requests.length}`,
        arguments: JSON.stringify(args),
      });
      const reply = () => {
        const row = JSON.parse(JSON.parse(body).input.at(-1).output).items[0];
        const operations = write
          ? [
              { key: "issue.create", data: { title: "Energia", detail: row.text }, evidence: [row.ref] },
              { key: "diary.private", data: { day: row.day, text: row.text }, evidence: [row.ref] },
            ]
          : [];
        return call("submitFinding", { finding: { answer: "Conferir energia", operations } });
      };
      const output = [requests.length === 1 ? call("consult", { key: "messages.read" }) : reply()];
      return new Response(
        `data: ${JSON.stringify({ type: "response.completed", response: { status: "completed", output } })}\n\n`,
      );
    },
  }));
  const rules: Rules = write ? scope.rules : { "messages.read": { mode: "read" } };
  const output = await runOperator({
    ...scope,
    rules,
    source,
    refs: [scope.refs[0]],
    guard() {},
    signal: new AbortController().signal,
    usage,
  });
  expect(output.answer).toBe("Conferir energia");
  expect(output.operations).toHaveLength(write ? 2 : 0);
  if (write) expect(output.operations.map((op) => op.evidence)).toEqual([[scope.refs[0]], [scope.refs[0]]]);
  expect(usage).toMatchObject({ tools: 2, calls: 2 });
  expect(requests.join("")).not.toMatch(/Never sent|Helena Duarte|secret-ref|Extrato secreto/);
  expect(scope.w).toEqual(before);
});

it("resolve no servidor o fornecedor e o arquivo exatos, preservando vencimentos do comprovante", () => {
  const scope = sample();
  const { p, today } = scope;
  p.files.push({
    id: "nota-privada",
    hash: "digest",
    mime: "application/pdf",
    name: "nota.pdf",
    day: today,
    size: 124,
    intake: {
      category: "Nota fiscal",
      amount: 44000,
      party: "Fornecedor sigiloso",
      description: "Argamassa 21/04/2026",
      version: 1,
      hash: "digest",
      refs: [],
      original: "nota.pdf",
      authors: [],
      saved: today,
    },
  });
  const { task, result } = operatorTask({ ...scope, refs: ["nota-privada"] });
  const [read, send] = task.tools;
  const doc = (
    read.execute({ key: "documents.read" }) as {
      items: { id: string; ref: string; party: string; description: string }[];
    }
  ).items[0];
  expect(JSON.stringify(doc)).not.toMatch(/Fornecedor sigiloso|nota-privada/);
  expect(doc.description).toContain("21/04/2026");
  send.execute({
    finding: {
      answer: "Confira.",
      operations: [
        {
          key: "expense.create",
          data: { name: "Argamassa", party: doc.party, amount: 44000, due: today, fileId: doc.id },
          evidence: [doc.ref],
        },
      ],
    },
  });
  expect(result().operations[0]).toMatchObject({
    key: "expense.create",
    data: { party: "Fornecedor sigiloso", fileId: "nota-privada" },
    evidence: ["nota-privada"],
  });
});

it("apenas propostas sustentadas em registros consultados podem vir de agendamento", () => {
  const scope = sample();
  const rules: Rules = {
    "messages.read": { mode: "read", scheduled: true },
    "diary.private": { mode: "review", scheduled: true },
    "tasks.read": { mode: "read" },
  };
  const { task, result } = operatorTask({ ...scope, rules, scheduled: true, refs: [scope.refs[0]] });
  const [read, send] = task.tools;
  const operation = { key: "diary.private", data: { day: scope.today, text: "Texto de exemplo." } };
  const submit = (evidence: string[]) =>
    send.execute({ finding: { answer: "Confira.", operations: [{ ...operation, evidence }] } });
  expect(() => read.execute({ key: "tasks.read" })).toThrow();
  expect(() => submit([])).toThrow();
  expect(() => submit([scope.refs[0]])).toThrow();
  const row = (read.execute({ key: "messages.read" }) as { items: { ref: string }[] }).items[0];
  expect(() => submit([row.ref, row.ref])).toThrow();
  submit([row.ref]);
  expect(result().operations[0].evidence).toEqual([scope.refs[0]]);
});

it("consulta apenas a visão publicada do período e limita valores ao escopo financeiro", () => {
  const scope = sample();
  const { p, today } = scope;
  p.site.notes.push(
    { id: "id-privado", files: [], published: false, text: "Nunca divulgar", next: "Oculto", day: today, phaseId: "" },
    {
      id: "id-publico",
      files: [],
      published: true,
      text: "Porta instalada",
      next: "Vistoria",
      day: today,
      phaseId: "",
    },
  );
  const view = lookups({ ...scope, refs: [], rules: { "reports.read": { mode: "read" } } }).page("reports.read", 0);
  expect(view.items).toContainEqual(
    expect.objectContaining({ kind: "publishedThisWeek", text: "Porta instalada", next: "Vistoria" }),
  );
  expect(JSON.stringify(view)).not.toMatch(/Nunca divulgar|Oculto|id-privado|id-publico|receivable|price|unitCost/);
  expect(lookups(scope).page("reports.read", 0).items[0]).toHaveProperty("receivable");
});

it("vincula eventos à obra e exclui provas e dados privados do histórico", () => {
  const scope = sample();
  const event = {
    rev: 1234,
    actor: "owner",
    kind: "operator.apply",
    project: scope.p.id,
    created: "2026-04-21T15:45:00.000Z",
    proof: "private",
  };
  const events = [event, { ...event, rev: 9834, project: "other" }];
  const task = lookups({ ...scope, events });
  const history = task.page("history.read", 0);
  expect(history.items).toContainEqual({ revision: 1234, at: event.created, actor: "owner", action: "operator.apply" });
  expect(JSON.stringify(history)).not.toMatch(/private|9834|proof/);
});

it("compara contrato selecionado, plano e custos sem divulgar o PDF ou dados financeiros fora da permissão", () => {
  const scope = sample();
  const { p, today } = scope;
  const fileId = "fixture-pdf";
  p.files.push({ id: fileId, name: "Anexo.pdf", hash: "digest", mime: "application/pdf", day: today, size: 500 });
  const row = { name: "Fiação", start: "2026-04-21", end: "2026-04-23", price: 9000 };
  p.planning.phases.push({ name: "Fiação", id: "phase-private", start: row.start, end: "2026-04-25" });
  const receipt = {
    fileId,
    projectId: p.id,
    revision: 567,
    now: today,
    phaseIds: ["phase-private"],
    lineIds: ["hidden"],
    taskIds: [],
    accepted: { version: 1, signed: today, proof: "private proof" },
  };
  const draft = {
    receipt,
    fileId,
    id: "draft",
    projectId: p.id,
    hash: "digest",
    filename: "Anexo.pdf",
    version: 1,
    expires: 0,
    original: {
      pageCount: 2,
      pages: [],
      phases: [{ ...row, page: 2, excerpt: "private excerpt" }],
      total: 9000,
      terms: [],
      warnings: [],
    },
    data: {
      project: { name: p.name, address: p.address, client: p.client, start: p.start, end: p.end },
      updateDates: false,
      phases: [{ ...row, phaseId: "phase-private", cost: null, skip: false }],
      budget: true,
      total: 9000,
      terms: "private terms",
    },
  };
  const compare = { ...scope, refs: [fileId], contracts: [draft] };
  const selected = { ...compare, contracts: [{ ...draft, receipt: undefined }] };
  const route = operatorTask(selected);
  const [read, submit] = route.task.tools;
  const doc = (read.execute({ key: "documents.read" }) as { items: { id: string; ref: string; draft?: boolean }[] })
    .items[0];
  expect(doc.draft).toBe(true);
  const op = { key: "contract.apply", data: { fileId: doc.id }, evidence: [doc.ref] };
  const send = (operations: unknown[]) => submit.execute({ finding: { answer: "Confira o contrato.", operations } });
  expect(() => send([op, op])).toThrow();
  expect(() => send([{ ...op, evidence: [] }])).toThrow();
  send([op]);
  expect(route.result()).toMatchObject({ operations: [], contractIds: [draft.id] });
  expect(
    JSON.stringify(operatorTask({ ...selected, rules: { "documents.read": { mode: "read" } } }).task),
  ).not.toContain("contract.apply");
  expect(JSON.stringify(operatorTask(compare).task)).not.toContain("contract.apply");
  const rows = lookups(compare).page("documents.read", 0).items;
  expect(rows).toContainEqual(
    expect.objectContaining({
      kind: "importedPhase",
      name: "Fiação",
      documentPrice: 9000,
      page: 2,
      finishShiftDays: 2,
      importCost: null,
      actualCost: 0,
    }),
  );
  expect(JSON.stringify(rows)).not.toMatch(/private|hidden|digest|fixture-pdf/);
  expect(lookups({ ...compare, refs: [] }).page("documents.read", 0).items).toEqual([]);
  const restricted = lookups({ ...compare, rules: { "documents.read": { mode: "read" } } }).page("documents.read", 0);
  expect(JSON.stringify(restricted)).not.toMatch(/documentPrice|actualCost|currentPrice|Fiação|finishShift/);
  const extra = { ...draft, annexes: [{ fileId: "missing", filename: "other.pdf", hash: "digest", offset: 2 }] };
  const hidden = lookups({ ...compare, contracts: [extra] }).page("documents.read", 0);
  expect(hidden.items).toContainEqual(expect.objectContaining({ missingAnnexConsent: true }));
  expect(JSON.stringify(hidden)).not.toMatch(/Fiação|9000/);
});
