import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import multipart from "@fastify/multipart";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { Dependencies } from "../src/agent/harness.ts";
import { portal } from "../src/domain/portal.ts";
import { applyOwner, createWorkspace } from "../src/domain/workspace.ts";
import { summary } from "../src/finance/accounting.ts";
import { quoteTotals } from "../src/finance/contracts.ts";
import { prepareContract, registerContracts } from "../src/operator/contractRoutes.ts";
import { clearContractBackup, contracts, hash } from "../src/operator/contractStorage.ts";
import type { ContractDraft } from "../src/operator/contractTypes.ts";
import { archive, Refusal } from "../src/server/storage.ts";

const file = readFileSync(new URL("../e2e/fixtures/contract.pdf", import.meta.url));
const today = "2026-10-05";
let now: number;
let app: FastifyInstance;
let deps: Dependencies;
let cookie: string;
beforeEach(async () => {
  now = Date.parse(today + "T14:00:00.000Z");
  const db = archive(":memory:", () => createWorkspace(today, randomUUID, false, true));
  deps = {
    db,
    time: () => now,
    today: () => today,
    demo: true,
    ai: () => {
      throw Error("No external access");
    },
    providerLabel: () => "",
    options: () => ({ WhatsApp: false, Saldo: false, model: false }),
  };
  cookie = "canteiro=" + db.session(now + 86400000);
  app = Fastify();
  app.setErrorHandler((e: unknown, _req: FastifyRequest, reply: FastifyReply) =>
    reply.status(e instanceof Refusal ? e.statusCode : 500).send({ error: e instanceof Error ? e.message : "error" }),
  );
  await app.register(multipart);
  registerContracts(app, deps);
});
afterEach(async () => {
  await app.close();
  deps.db.close();
});
function post(path: string, payload: object) {
  return app.inject({ method: "POST", url: "/api/contracts/" + path, headers: { cookie }, payload });
}
async function success(path: string, payload: object) {
  const result = await post(path, payload);
  expect(result.statusCode, result.body).toBe(200);
  return result.json() as ContractDraft;
}
async function stage(name = "Contrato.pdf") {
  const response = await app.inject({
    method: "POST",
    url: "/api/contracts/new?key=" + randomUUID(),
    headers: { cookie, "content-type": "multipart/form-data; boundary=part" },
    payload: Buffer.concat([
      Buffer.from(
        '--part\r\nContent-Disposition: form-data; name="file"; filename="' +
          name +
          '"\r\nContent-Type: application/pdf\r\n\r\n',
      ),
      file,
      Buffer.from("\r\n--part--\r\n"),
    ]),
  });
  expect(response.statusCode, response.body).toBe(200);
  const draft = response.json() as ContractDraft;
  draft.data.project.name = "Reforma das instalações";
  draft.data.project.client = "Luana";
  return draft;
}
function fileForProject(bytes = file) {
  const { db } = deps;
  const id = db.read().projects[0].id;
  const fileId = randomUUID();
  db.change(
    { id, revision: db.read().revision, actor: "owner", now: today, type: "upload", key: randomUUID() },
    (w) => {
      db.put(id, fileId, "contrato.pdf", "application/pdf", bytes);
      w.projects[0].files.push({
        id: fileId,
        name: "contrato.pdf",
        day: today,
        size: bytes.length,
        hash: hash(bytes),
        mime: "application/pdf",
      });
      return id;
    },
  );
  return { projectId: id, fileId };
}
const preview = (draft: ContractDraft) => success(draft.id + "/preview", { version: draft.version, data: draft.data });
const apply = (draft: ContractDraft) => ({
  version: draft.version,
  digest: draft.preview?.digest,
  key: randomUUID(),
  ack: true,
});
it("stages privately, preserves overlapping contract phases and retries, then separately attests and creates only reviewed installments", async () => {
  const { db } = deps;
  const draft = await stage();
  expect(db.read().revision).toBe(0);
  expect(db.read().projects).toHaveLength(1);
  const checked = await preview(draft);
  expect(checked.preview).toMatchObject({ errors: [], price: 8000000 });
  expect(checked.installments).toMatchObject([
    { name: "Sinal", amount: 1600000, due: "2026-09-01" },
    { name: "Saldo", amount: 6400000, due: "" },
  ]);
  const action = apply(checked);
  const applied = await success(draft.id + "/apply", action);
  expect((await success(draft.id + "/apply", action)).receipt).toEqual(applied.receipt);
  expect((await post(draft.id + "/apply", { ...action, digest: "other" })).statusCode).toBe(409);
  expect((await stage("outro.pdf")).receipt).toEqual(applied.receipt);
  const w = db.read(),
    p = w.projects[0];
  expect(w.revision).toBe(1);
  expect(w.projects).toHaveLength(2);
  expect(p.files).toHaveLength(1);
  expect(db.file(p.id, p.files[0].id)?.bytes).toEqual(file);
  expect(p.planning.tasks).toHaveLength(0);
  expect(p.planning.phases.map((x) => [x.start, x.end])).toEqual([
    ["2026-09-01", "2026-09-05"],
    ["2026-09-04", "2026-09-18"],
    ["2026-09-21", "2026-09-30"],
  ]);
  expect(p.finance.lines.map((x) => x.phaseId)).toEqual(p.planning.phases.map((x) => x.id));
  expect(quoteTotals(p.finance.lines)).toMatchObject({ price: 8000000, costUnknown: true });
  expect(summary(p)).toMatchObject({ price: 0, costUnknown: true, receivable: 0 });
  expect(p.finance.proposals).toHaveLength(0);
  expect(p.finance.payments).toHaveLength(0);
  expect(applied.receipt?.accepted).toBeUndefined();
  expect(portal(p, w.business).files).toHaveLength(0);
  const input = {
    revision: 1,
    key: randomUUID(),
    proof: "Assinaturas conferidas",
    signed: "2026-08-01",
    due: "2026-09-30",
    ack: true,
  };
  const signed = await success(draft.id + "/accept", input);
  expect(signed.receipt?.accepted?.version).toBe(1);
  expect((await success(draft.id + "/accept", input)).receipt).toEqual(signed.receipt);
  const end = db.read();
  const q = end.projects[0];
  expect(q.finance.proposals[0]).toMatchObject({
    status: "Aprovada",
    decision: { who: "owner" },
    external: { signed: input.signed, hash: draft.hash },
  });
  expect(summary(q)).toMatchObject({ price: 8000000, receivable: 8000000, received: 0, costUnknown: true });
  expect(q.finance.milestones).toHaveLength(0);
  expect(q.finance.payments).toHaveLength(0);
  expect(JSON.stringify(portal(q, w.business))).not.toMatch(/Assinaturas|unitCost|hash|costUnknown|Contrato.pdf/);
  applyOwner(
    end,
    q.id,
    "finance.milestone",
    { name: "Sinal", amount: 1600000, due: "2026-09-01" },
    { id: randomUUID, today, now: today },
  );
  expect(q.finance.milestones[0].amount).toBe(1600000);
  expect(summary(q).received).toBe(0);
});
it("blocks one-cent mismatch, allows schedule only, later links price lines without duplicating tasks or phases", async () => {
  const draft = await stage();
  draft.data.total = 8000001;
  const bad = await preview(draft);
  expect(bad.preview?.errors[0]).toMatch(/0,01/);
  expect((await post(draft.id + "/apply", { ...apply(bad), digest: "forged" })).statusCode).toBe(409);
  expect(deps.db.read().revision).toBe(0);
  bad.data.budget = false;
  bad.data.phases[0].tasks = [{ name: "Conferir", start: "2026-09-01", end: "2026-09-02", dependencies: [] }];
  const schedule = await preview(bad);
  const first = await success(draft.id + "/apply", apply(schedule));
  expect(first.receipt?.lineIds).toEqual([]);
  expect(deps.db.read().projects[0].finance.lines).toHaveLength(0);
  const second = await success(first.id + "/continue", { version: first.version });
  second.data.total = 8000000;
  for (const phase of second.data.phases) phase.cost = 0;
  const checked = await preview(second);
  expect(checked.preview?.errors).toEqual([]);
  const completed = await success(second.id + "/apply", apply(checked));
  expect((await post(completed.id + "/continue", { version: completed.version })).statusCode).toBe(409);
  const p = deps.db.read().projects[0];
  expect(p.planning.phases).toHaveLength(3);
  expect(p.planning.tasks).toHaveLength(1);
  expect(quoteTotals(p.finance.lines)).toMatchObject({ price: 8000000, margin: 100 });
  expect(summary(p).costUnknown).toBeFalsy();
});
it("binds live portal exposure and rejects stale revisions, wrong projects and changed links", async () => {
  const { db } = deps;
  const file = fileForProject();
  const input = { ...file, key: randomUUID() };
  expect((await post("extract", { ...input, projectId: "wrong" })).statusCode).toBe(400);
  const draft = await success("extract", input);
  const checked = await preview(draft);
  db.issue(file.projectId, now + 60000);
  expect((await post(draft.id + "/apply", apply(checked))).statusCode).toBe(409);
  const refreshed = await preview(checked);
  expect(refreshed.preview?.visible).toBe(true);
  expect((await post(draft.id + "/apply", apply(refreshed))).statusCode).toBe(409);
  fileForProject();
  expect((await post(draft.id + "/apply", { ...apply(refreshed), visible: true })).statusCode).toBe(409);
  expect(db.read().projects[0].planning.phases).toHaveLength(0);
  expect(db.read().projects[0].files).toHaveLength(2);
  const final = await preview(refreshed);
  await success(draft.id + "/apply", { ...apply(final), visible: true });
  const guest = portal(db.read().projects[0], "Empresa");
  expect(guest.phases).toHaveLength(3);
  expect(guest.files).toHaveLength(0);
});
it("rolls back the workspace, file and event when receipt storage fails and accepts a safe retry", async () => {
  const { db } = deps;
  const draft = await preview(await stage());
  const action = apply(draft);
  db.sql.exec(
    "CREATE TRIGGER fail_receipt BEFORE INSERT ON contract_actions BEGIN SELECT RAISE(ABORT,'receipt'); END;",
  );
  expect((await post(draft.id + "/apply", action)).statusCode).toBe(500);
  expect(db.read().revision).toBe(0);
  expect(db.events()).toHaveLength(0);
  expect(db.sql.prepare("SELECT count(*) FROM files").pluck().get()).toBe(0);
  expect(contracts(db.sql, deps.time).get(draft.id).receipt).toBeUndefined();
  db.sql.exec("DROP TRIGGER fail_receipt");
  const retried = await success(draft.id + "/apply", action);
  expect((await success(draft.id + "/apply", action)).receipt).toEqual(retried.receipt);
  expect(db.events()).toHaveLength(1);
  expect(db.read().revision).toBe(1);
});
it("deduplicates operator drafts, expires temporary data, and drops staged files from backups", async () => {
  const f = fileForProject();
  const prep = await prepareContract(deps, f.projectId, f.fileId, randomUUID(), () => {});
  expect(prep.pages).toBe(3);
  const id = prep.save();
  expect(prep.save()).toBe(id);
  const store = contracts(deps.db.sql, deps.time);
  expect(store.get(id).receipt).toBeUndefined();
  now += 8 * 86400000;
  expect(() => store.get(id)).toThrow(/expirada/);
  cookie = "canteiro=" + deps.db.session(now + 86400000);
  const d = await stage();
  expect(store.staged(d.id)).toEqual(file);
  clearContractBackup(deps.db.sql);
  expect(store.staged(d.id)).toBeUndefined();
  expect(store.list("")).toEqual([]);
});

it("rejects new contract drafts for approved jobs but permits a reviewed versioned amendment", async () => {
  const { db } = deps;
  const draft = await preview(await stage());
  await success(draft.id + "/apply", apply(draft));
  await success(draft.id + "/accept", {
    revision: 1,
    key: randomUUID(),
    proof: "Assinaturas conferidas",
    signed: "2026-08-01",
    due: "2026-09-30",
    ack: true,
  });
  const q = db.read().projects[0];
  const other = fileForProject();
  // Existing project uses the same source so duplicate detection returns the receipt.
  expect((await success("extract", { ...other, key: randomUUID() })).id).toBe(draft.id);
  const newer = Buffer.concat([file, Buffer.from("\n")]);
  db.change({ id: q.id, key: randomUUID(), actor: "owner", now: today, revision: 3, type: "upload" }, (w) => {
    const ref = w.projects[0].files.find((f) => f.id === other.fileId);
    if (!ref) throw Error();
    ref.hash = hash(newer);
    db.sql.prepare("UPDATE files SET bytes=? WHERE id=?").run(newer, ref.id);
    return q.id;
  });
  const revision = await success("extract", { ...other, key: randomUUID() });
  const rejected = await preview(revision);
  expect(rejected.preview?.errors[0]).toMatch(/aprovado/);
  rejected.data.budget = false;
  rejected.data.amendment = { title: "Etapa adicional", price: 150000, cost: 100000, days: 2 };
  const proposal = await preview(rejected);
  expect(proposal.preview?.errors).toEqual([]);
  await success(proposal.id + "/apply", apply(proposal));
  const current = db.read().projects[0];
  expect(current.finance.changes[0]).toMatchObject({
    title: "Etapa adicional",
    status: "Rascunho",
    version: 1,
    price: 150000,
    days: 2,
  });
  expect(current.planning.phases).toEqual(q.planning.phases);
  expect(current.end).toBe(q.end);
  expect(summary(current).price).toBe(8000000);
});
it("checks portal and budget changes again before attesting a signed version", async () => {
  const { db } = deps;
  const draft = await preview(await stage());
  await success(draft.id + "/apply", apply(draft));
  const p = db.read().projects[0];
  db.issue(p.id, now + 60000);
  const input = {
    revision: 1,
    key: randomUUID(),
    proof: "Conferida",
    signed: "2026-08-01",
    due: "2026-09-30",
    ack: true,
  };
  expect((await post(draft.id + "/accept", input)).statusCode).toBe(409);
  db.change({ id: p.id, key: randomUUID(), actor: "owner", now: today, revision: 1, type: "finance.line.edit" }, (w) =>
    applyOwner(
      w,
      p.id,
      "finance.line.edit",
      { ...p.finance.lines[0], name: "Linha divergente" },
      { id: randomUUID, today, now: today },
    ),
  );
  expect((await post(draft.id + "/accept", { ...input, visible: true, revision: 2 })).statusCode).toBe(400);
  expect(db.read().projects[0].finance.proposals).toHaveLength(0);
});
it("blocks external sends in demo and keeps a stale discard from removing a newer draft", async () => {
  const input = fileForProject();
  expect((await post("extract", { ...input, key: randomUUID(), consent: true })).statusCode).toBe(403);
  const draft = await success("extract", { ...input, key: randomUUID() });
  draft.data.project.client = "Outra pessoa";
  const invalid = await preview(draft);
  expect(invalid.preview?.errors[0]).toMatch(/cliente/);
  expect((await post(draft.id + "/discard", { version: draft.version })).statusCode).toBe(409);
  expect((await post(draft.id + "/discard", { version: invalid.version })).statusCode).toBe(200);
  expect((await app.inject("/api/contracts/" + draft.id)).statusCode).toBe(404);
  expect(deps.db.file(input.projectId, input.fileId)?.bytes).toEqual(file);
});

it("uses detail lines in place of a phase subtotal while keeping a cost ceiling private and outside the forecast", async () => {
  const draft = await stage();
  const phase = draft.data.phases[0];
  phase.price = null;
  phase.items = [
    { name: "Retirada", price: 400000, cost: 100000 },
    { name: "Transporte", price: 800000, cost: null },
  ];
  phase.ceiling = 700000;
  const checked = await preview(draft);
  expect(checked.preview?.errors).toEqual([]);
  expect(checked.data.phases[0].price).toBe(1200000);
  const applied = await success(checked.id + "/apply", apply(checked));
  expect(applied.receipt?.lineIds).toHaveLength(4);
  const w = deps.db.read();
  const p = w.projects[0];
  expect(p.finance.costCeilings).toEqual([{ phaseId: p.planning.phases[0].id, limit: 700000, source: draft.fileId }]);
  expect(quoteTotals(p.finance.lines)).toMatchObject({ price: 8000000, cost: 100000, costUnknown: true });
  expect(summary(p)).toMatchObject({ estimated: 100000, actual: 0, forecastCost: 100000, costUnknown: true });
  expect(p.finance.lines.map((l) => l.name)).toEqual(["Retirada", "Transporte", "Instalações", "Acabamento"]);
  await success(draft.id + "/accept", {
    revision: 1,
    key: randomUUID(),
    proof: "Contrato com itens",
    signed: "2026-08-01",
    due: "2026-09-30",
    ack: true,
  });
  const guest = portal(deps.db.read().projects[0], w.business);
  expect(guest.finance.price).toBe(8000000);
  expect(JSON.stringify(guest)).not.toMatch(/costCeilings|700000|costUnknown/);
});
it("requires the exact item total and blocks ambiguous aggregate costs and duplicate line items", async () => {
  const draft = await stage();
  draft.data.phases[0].items = [{ name: "Item", price: 1199999, cost: null }];
  const bad = await preview(draft);
  expect(bad.preview?.errors[0]).toMatch(/soma dos itens/);
  bad.data.phases[0].items = [{ name: "Item", price: 1200000, cost: null }];
  bad.data.phases[0].cost = 500000;
  const noCost = await preview(bad);
  expect(noCost.preview?.errors[0]).toMatch(/custos dos itens/);
  noCost.data.phases[0].cost = null;
  noCost.data.phases[0].items = [
    { name: "Item", price: 700000, cost: 5000 },
    { name: "ITEM", price: 500000, cost: 10000 },
  ];
  const dupe = await preview(noCost);
  expect(dupe.preview?.errors[0]).toMatch(/já orçado/);
  expect(deps.db.read().revision).toBe(0);
});

it("merges a project annex with independent citations, verifies its bytes at commit and strips only temporary rows from backup", async () => {
  const { db } = deps;
  const attachment = fileForProject();
  const scanned = fileForProject(readFileSync(new URL("../e2e/fixtures/contract-scan.pdf", import.meta.url)));
  const draft = await success("extract", { ...scanned, key: randomUUID(), manual: true });
  const combined = await success(draft.id + "/annex", { version: draft.version, fileId: attachment.fileId });
  expect(combined.original.phases[0].page).toBe(3);
  expect(combined.annexes?.[0].offset).toBe(1);
  expect((await post(draft.id + "/annex", { version: combined.version, fileId: attachment.fileId })).statusCode).toBe(
    400,
  );
  combined.data.total = 8000000;
  combined.data.budget = true;
  combined.data.project.start = "2026-09-01";
  combined.data.project.end = "2026-09-30";
  const checked = await preview(combined);
  expect(checked.preview?.errors).toEqual([]);
  const action = apply(checked);
  db.sql.prepare("UPDATE files SET bytes=? WHERE id=?").run(Buffer.from("changed"), attachment.fileId);
  expect((await post(draft.id + "/apply", action)).statusCode).toBe(409);
  db.sql.prepare("UPDATE files SET bytes=? WHERE id=?").run(file, attachment.fileId);
  const result = await success(draft.id + "/apply", action);
  await success(draft.id + "/accept", {
    revision: result.receipt?.revision,
    key: randomUUID(),
    proof: "Assinado",
    signed: "2026-08-01",
    due: "2026-10-10",
    ack: true,
  });
  const p = db.read().projects[0];
  expect(p.finance.proposals[0].header.end).toBe("2026-09-30");
  expect(p.end).not.toBe(p.finance.proposals[0].header.end);
  clearContractBackup(db.sql);
  expect(contracts(db.sql, deps.time).get(draft.id).receipt?.accepted?.version).toBe(1);
});

it("cancels a consented read while the provider is pending and permits a local retry", async () => {
  const f = fileForProject();
  const key = randomUUID();
  let started!: () => void;
  const providerStarted = new Promise<void>((resolve) => {
    started = resolve;
  });
  let calls = 0;
  deps.demo = false;
  deps.options = () => ({ WhatsApp: false, Saldo: false, model: true });
  deps.ai = () => ({
    model: "fixture",
    plan: (_body, signal) =>
      new Promise((_resolve, reject) => {
        calls++;
        started();
        signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
      }),
  });
  const pending = post("extract", { ...f, key, consent: true });
  await Promise.race([
    providerStarted,
    pending.then(() => {
      throw Error("Expected the provider to receive a request");
    }),
  ]);
  const progress = () => app.inject("/api/contracts/progress/" + key);
  expect((await progress()).json()).toEqual({ page: 3, total: 3 });
  expect((await post("cancel", { key })).statusCode).toBe(200);
  const result = await pending;
  expect(result.statusCode).toBe(400);
  expect(result.json().error).toMatch(/cancelada/);
  expect((await progress()).json()).toEqual({ page: 0, total: 0 });
  const list = () => app.inject("/api/contracts?projectId=" + f.projectId);
  expect((await list()).json()).toEqual([]);
  expect(deps.db.read().revision).toBe(1);
  const local = await success("extract", { ...f, key: randomUUID() });
  expect((await list()).json()).toMatchObject([{ id: local.id }]);
  expect(calls).toBe(1);
});
