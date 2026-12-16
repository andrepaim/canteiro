import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import type { Dependencies } from "../../src/agent/harness.ts";
import { blankRules } from "../../src/automation/model.ts";
import { applyOwner } from "../../src/domain/workspace.ts";
import { fromMessage } from "../../src/inbox/intake.ts";
import { canDelegate } from "../../src/operator/authorization.ts";
import { executeBatch } from "../../src/operator/execute.ts";
import { evaluate } from "../../src/operator/policy.ts";
import type { Operation, Rules } from "../../src/operator/registry.ts";
import { operatorStore } from "../../src/operator/store.ts";
import { apply } from "../../src/planning/model.ts";
import { inventory, materialCost } from "../../src/planning/resources.ts";
import { archive } from "../../src/server/storage.ts";
import { fixture } from "../fixture.ts";

it("posts each supplier message once even when a partial delivery becomes the full balance", () => {
  const ctx = fixture();
  const { project: p, today: day, now, workspace } = ctx;
  apply(ctx, "plan.supplier.save", { name: "Loja" });
  const supplierId = p.planning.suppliers[0].id;
  apply(ctx, "plan.material.save", { name: "Cimento", unit: "saco", quantity: 4, unitCost: 1500 });
  const materialId = p.planning.materials[0].id;
  apply(ctx, "plan.quote.request", { materialId, supplierId });
  const quoteId = p.planning.materials[0].quotes[0].id;
  apply(ctx, "plan.quote.answer", { materialId, quoteId, unitCost: 1200, expected: day });
  apply(ctx, "plan.order.create", { materialId, quoteId, expected: day, due: day });
  const chat = "dm";
  p.connections = { chats: [{ id: chat, kind: "dm", name: "Loja", person: "supplier:" + supplierId }] };
  const source = { thread: createHash("sha256").update(chat).digest("hex"), owner: false, at: now };
  const send = (ref: string, text: string) =>
    fromMessage(p, { origin: "WhatsApp", day, ref, text, author: "Loja", source });
  p.automation = {
    rules: { ...blankRules(workspace), chats: [chat] },
    queue: [
      send("first", "Entreguei 2 sacos"),
      send("uncertain", "Amanhã entregarei 2 sacos?"),
      send("second", "Entreguei 2 sacos de cimento agora"),
    ],
  };
  const grant = { mode: "auto", dailyLimit: 4, maxQuantity: 4, amountLimit: 5000, dailyAmount: 10000 } as const;
  const rules: Rules = {
    "messages.read": { mode: "read" },
    "orders.read": { mode: "read" },
    "suppliers.read": { mode: "read" },
    "delivery.partial": grant,
    "delivery.full": grant,
  };
  const db = archive(":memory:", () => workspace);
  try {
    const store = operatorStore(db.sql);
    const deps: Dependencies = {
      db,
      demo: false,
      today: () => day,
      time: () => Date.parse(now),
      providerLabel: () => "Fixture",
      options: () => ({ WhatsApp: true, Saldo: false, model: false }),
      ai: () => {
        throw Error("No provider needed");
      },
    };
    const delivery = (key: string, ref: string): Operation => ({
      key,
      evidence: [ref],
      data: { day, materialId, kind: "Recebimento", quantity: 2 },
    });
    const partial = delivery("delivery.partial", "first");
    const repeated = delivery("delivery.full", "first");
    function post(id: string, ...operations: Operation[]) {
      const revision = db.read().revision;
      const draft = {
        id,
        version: 1,
        revision,
        projectId: p.id,
        scheduled: false,
        operations,
        refs: operations.flatMap((o) => o.evidence),
      };
      const stages = operations.map(() => ({}));
      db.change({ id: p.id, revision, key: id, type: "operator.apply", actor: "agent", now }, (w) => {
        const result = executeBatch(deps, store, rules, w, draft, stages, true);
        if (!canDelegate(false, result.visible, result.decisions)) throw Error("Review required");
        return p.id;
      });
    }
    const read = () => {
      const job = db.read().projects[0];
      const m = job.planning.materials[0];
      return {
        stock: inventory(m),
        cost: materialCost(job, m),
        movements: m.movements.length,
        payments: job.finance.payments.length,
      };
    };
    expect(() => post("ambiguous", delivery("delivery.partial", "uncertain"))).toThrow("Review required");
    expect(() => post("mixed", partial, repeated)).toThrow(/evidência já foi usada/);
    expect(read()).toMatchObject({ stock: { remaining: 4 }, cost: { actual: 0 }, movements: 0, payments: 0 });
    expect(store.usage(p.id, day, "delivery.partial")).toEqual({ count: 0, amount: 0 });
    post("one", partial);
    post("one", partial);
    expect(() => post("replayed-as-full", repeated)).toThrow(/evidência já foi usada/);
    expect(read()).toMatchObject({
      stock: { remaining: 2, available: 2 },
      cost: { actual: 2400, committed: 4800 },
      movements: 1,
      payments: 0,
    });
    expect(store.usage(p.id, day, "delivery.partial")).toEqual({ count: 1, amount: 2400 });
    expect(store.usage(p.id, day, "delivery.full")).toEqual({ count: 0, amount: 0 });
    post("two", delivery("delivery.full", "second"));
    expect(read()).toMatchObject({
      stock: { remaining: 0, available: 4 },
      cost: { actual: 4800, committed: 4800 },
      movements: 2,
      payments: 0,
    });
    expect(db.events()).toHaveLength(2);
  } finally {
    db.close();
  }
});

it("keeps an unfinished job open and protects its handover date after completion", () => {
  const ctx = fixture();
  const { project: p, today: day, workspace } = ctx;
  apply(ctx, "plan.phase.save", { name: "Final", start: day, end: day });
  const phaseId = p.planning.phases[0].id;
  apply(ctx, "plan.task.save", { phaseId, name: "Pintura", start: day, end: day });
  const taskId = p.planning.tasks[0].id;
  function handover() {
    applyOwner(workspace, p.id, "site.handover", { day, evidence: "Termo assinado", files: [] }, ctx);
  }
  expect(handover).toThrow(/tarefas/);
  expect(p.status).not.toBe("Entregue");
  apply(ctx, "plan.task.progress", { taskId, progress: 100 });
  apply(ctx, "plan.task.progress", { taskId, progress: 60 });
  expect(handover).toThrow(/tarefas/);
  apply(ctx, "plan.task.progress", { taskId, progress: 100 });
  handover();
  expect(() => apply(ctx, "plan.task.progress", { taskId, progress: 60 })).toThrow(/encerrado/);
  const { name, start, end, client, address, description } = p;
  applyOwner(
    workspace,
    p.id,
    "project.edit",
    { name, start, end, client, address, description, status: "Pausada" },
    ctx,
  );
  expect(p.status).toBe("Entregue");
  expect(p.site.handoverDay).toBe(day);
});

it("links a revised quote to its original supplier and freezes the agreed price on order", () => {
  const ctx = fixture();
  const { project: p, today: day } = ctx;
  const save = (op: string, data: object) => apply(ctx, op, data);
  save("plan.supplier.save", { name: "Oficina" });
  save("plan.material.save", { name: "Porta", unit: "un", quantity: 2, unitCost: 35000 });
  const [supplier] = p.planning.suppliers;
  const [material] = p.planning.materials;
  const materialId = material.id;
  save("plan.quote.request", { materialId, supplierId: supplier.id });
  const quoteId = material.quotes[0].id;
  const answer = { materialId, quoteId, expected: day, unitCost: 31000 };
  save("plan.quote.answer", answer);
  save("plan.supplier.save", { id: supplier.id, name: "Oficina Matriz" });
  save("plan.quote.answer", { ...answer, unitCost: 29000 });
  expect(materialCost(p, material)).toMatchObject({ committed: 0, actual: 0 });
  save("plan.order.create", { materialId, quoteId, expected: day, due: day });
  expect(() => save("plan.quote.answer", answer)).toThrow(/pedido/);
  expect(material.quotes).toHaveLength(1);
  expect(materialCost(p, material)).toMatchObject({ committed: 58000, actual: 0, party: "Oficina Matriz" });
});

it("closes an aftercare defect once without reopening the delivered project", () => {
  const ctx = fixture();
  const { project: p, today, workspace } = ctx;
  const run = (key: string, data: object) => applyOwner(workspace, p.id, key, data, ctx);
  run("site.handover", { day: today, evidence: "Recebido", files: [] });
  const receipt = structuredClone(p.site.acceptance);
  const issue = { title: "Ajuste", detail: "Alinhar porta" };
  expect(() => run("site.issue", { ...issue, files: ["unrelated"] })).toThrow(/Arquivo/);
  run("site.issue", issue);
  const [item] = p.site.issues;
  expect(item.aftercare).toBe(true);
  const done = { id: item.id, resolution: "Porta alinhada" };
  run("site.resolve", done);
  expect(() => run("site.resolve", { ...done, resolution: "Outra versão" })).toThrow(/indisponível/);
  expect(item).toMatchObject({ resolution: done.resolution, resolved: today });
  expect(p.site.acceptance).toEqual(receipt);
  expect(p.status).toBe("Entregue");
});

it("sends a supplier-reported delay to review if it would displace another task", () => {
  const ctx = fixture();
  const { project: p, workspace, today: day, now } = ctx;
  const start = day;
  const end = "2026-04-24";
  apply(ctx, "plan.phase.save", { name: "Final", start, end });
  const phaseId = p.planning.phases[0].id;
  apply(ctx, "plan.task.save", { phaseId, name: "Pintura", start, end: day });
  const taskId = p.planning.tasks[0].id;
  const chat = "dm";
  apply(ctx, "plan.supplier.save", { name: "Loja" });
  p.connections = { chats: [{ id: chat, kind: "dm", name: "Loja", person: `supplier:${p.planning.suppliers[0].id}` }] };
  const ref = "delay";
  const source = { thread: createHash("sha256").update(chat).digest("hex"), owner: false, at: now };
  const message = fromMessage(p, {
    origin: "WhatsApp",
    day,
    ref,
    text: "Atrasou a pintura até 24/04/2026",
    author: "Loja",
    source,
  });
  p.automation = { rules: { ...blankRules(workspace), chats: [chat] }, queue: [message] };
  const rules: Rules = {
    "messages.read": { mode: "read" },
    "tasks.read": { mode: "read" },
    "schedule.read": { mode: "read" },
    "task.delay": { mode: "auto", dailyLimit: 2, maxQuantity: 5 },
  };
  const operation = { key: "task.delay", data: { taskId, end }, evidence: [ref] };
  const check = () => evaluate(workspace, p, operation, rules, day, false, { count: 0, amount: 0 }).decision;
  expect(check()).toBe("auto");
  apply(ctx, "plan.task.save", { phaseId, name: "Limpeza", start: end, end, dependencies: [taskId] });
  expect(check()).toBe("review");
  expect(p.planning.tasks[0].end).toBe(day);
  expect(p.planning.tasks[1].start).toBe(end);
});
