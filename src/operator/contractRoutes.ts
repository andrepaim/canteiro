import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Dependencies } from "../agent/harness.ts";
import { isoDate, label } from "../domain/common.ts";
import { getProject } from "../domain/workspace.ts";
import { Refusal } from "../server/storage.ts";
import {
  acceptContract,
  agreementHash,
  contractData,
  installments,
  makeDraft,
  previewContract,
} from "./contractModel.ts";
import { conflict, contracts, hash } from "./contractStorage.ts";
import type { ContractDraft } from "./contractTypes.ts";
import { extractContract } from "./extract.ts";

const key = z.uuid();
const version = z.int().positive();
const review = z.strictObject({ version });
const options = z.strictObject({
  key,
  pages: z.array(z.int().positive()).min(1).max(32).optional(),
  manual: z.boolean().optional(),
  ocr: z.boolean().optional(),
  consent: z.boolean().optional(),
});
const select = options.extend({ projectId: label, fileId: label });
const apply = review.extend({ digest: label, key, ack: z.literal(true), visible: z.boolean().optional() });
const accept = z.strictObject({
  signed: isoDate,
  due: isoDate,
  proof: label,
  key,
  revision: z.int().nonnegative(),
  ack: z.literal(true),
  visible: z.boolean().optional(),
});
const draftId = (req: FastifyRequest) => z.object({ id: key }).parse(req.params).id;
function open(d: ContractDraft) {
  if (d.receipt) conflict();
  return d;
}
function source(d: Dependencies, projectId: string, fileId: string) {
  const p = d.db.read().projects.find((p) => p.id === projectId);
  const file = d.db.file(projectId, fileId);
  const ref = p?.files.find((f) => f.id === fileId);
  if (!p || !ref || !file || file.mime !== "application/pdf") throw new Refusal("Escolha um PDF desta obra.");
  const digest = hash(file.bytes);
  if (ref.hash && digest !== ref.hash) conflict();
  return { p, file, digest };
}
export async function prepareContract(
  d: Dependencies,
  projectId: string,
  fileId: string,
  _key: string,
  guard: () => void,
) {
  guard();
  const { file, p, digest } = source(d, projectId, fileId);
  const o = await extractContract(file.bytes);
  guard();
  const draft = makeDraft(p, fileId, file.name, digest, o, d.time());
  const store = contracts(d.db.sql, d.time);
  return {
    pages: o.pageCount,
    save() {
      guard();
      if (source(d, projectId, fileId).digest !== digest) conflict();
      const existing = store.duplicate(projectId, digest);
      if (existing) return existing.id;
      store.insert(draft);
      return draft.id;
    },
  };
}
export function registerContracts(app: FastifyInstance, d: Dependencies) {
  const { db, time, today } = d;
  const store = contracts(db.sql, time);
  const jobs = new Map<string, { controller: AbortController; page: number; total: number }>();
  const now = () => new Date(time()).toISOString();
  function session(req: FastifyRequest) {
    const token = req.headers.cookie?.match(/(?:^|;\s*)canteiro=([a-zA-Z0-9_-]+)/)?.[1] ?? "";
    if (!db.valid(token, time())) throw new Refusal("Entre novamente para continuar.", 401);
  }
  function link(project: string) {
    return db.sql.prepare("SELECT hash FROM links WHERE project=? AND expires>?").pluck().get(project, time()) as
      | string
      | undefined;
  }
  function bytes(r: ContractDraft) {
    const data = r.projectId ? source(d, r.projectId, r.fileId).file.bytes : store.staged(r.id);
    if (!data || hash(data) !== r.hash) conflict();
    for (const a of r.annexes ?? []) if (source(d, r.projectId, a.fileId).digest !== a.hash) conflict();
    return data;
  }
  async function read(req: FastifyRequest, bytes: Buffer, opt: z.output<typeof options>) {
    if (jobs.has(opt.key) || jobs.size >= 2) throw new Refusal("Aguarde a leitura em andamento.", 409);
    const job = { controller: new AbortController(), page: 0, total: 0 };
    jobs.set(opt.key, job);
    try {
      session(req);
      if (opt.consent && (opt.manual || d.demo || !d.options().model))
        throw new Refusal("Análise externa indisponível.", 403);
      const o = await extractContract(bytes, {
        ...opt,
        signal: job.controller.signal,
        ai: opt.consent ? d.ai() : undefined,
        onProgress(page, total) {
          job.page = page;
          job.total = total;
          session(req);
        },
      });
      session(req);
      job.controller.signal.throwIfAborted();
      return o;
    } catch (e) {
      if (job.controller.signal.aborted) throw new Refusal("Leitura cancelada.");
      if (e instanceof Error && e.constructor === Error) throw new Refusal(e.message);
      if (e instanceof DOMException) throw new Refusal("Leitura interrompida. Confira as páginas e tente novamente.");
      throw e;
    } finally {
      jobs.delete(opt.key);
    }
  }
  app.addHook("onClose", async () => {
    for (const j of jobs.values()) j.controller.abort();
  });
  app.get("/api/contracts", async (req) =>
    store.list(z.object({ projectId: z.string().max(180) }).parse(req.query).projectId),
  );
  app.get("/api/contracts/:id", async (req) => store.get(draftId(req)));
  app.get("/api/contracts/:id/pdf", async (req, reply) =>
    reply
      .type("application/pdf")
      .header("Content-Disposition", "inline")
      .send(bytes(store.get(draftId(req)))),
  );
  app.get("/api/contracts/progress/:id", async (req) => {
    const j = jobs.get(draftId(req));
    return { page: j?.page ?? 0, total: j?.total ?? 0 };
  });
  app.post("/api/contracts/cancel", async (req) => {
    jobs.get(z.strictObject({ key }).parse(req.body).key)?.controller.abort();
    return { ok: true };
  });
  app.post("/api/contracts/extract", async (req) => {
    const { projectId, fileId, ...opt } = select.parse(req.body);
    const { p, file, digest } = source(d, projectId, fileId);
    const old = store.duplicate(projectId, digest);
    if (old) return old;
    const o = await read(req, file.bytes, opt);
    if (source(d, projectId, fileId).digest !== digest) conflict();
    const existing = store.duplicate(projectId, digest);
    if (existing) return existing;
    const draft = makeDraft(p, fileId, file.name, digest, o, time());
    store.insert(draft);
    return draft;
  });
  app.post("/api/contracts/new", async (req) => {
    const flag = z
      .literal("1")
      .optional()
      .transform((v) => v === "1");
    const q = z
      .strictObject({ key, manual: flag, ocr: flag, consent: flag, pages: z.string().optional() })
      .parse(req.query);
    const opt = options.parse({ ...q, pages: q.pages?.split(",").map(Number) });
    const file = await req.file();
    if (!file) throw new Refusal("Escolha um PDF.");
    const buffer = await file.toBuffer();
    const digest = hash(buffer);
    const old = store.duplicate("", digest);
    if (old) return old;
    const o = await read(req, buffer, opt);
    const existing = store.duplicate("", digest);
    if (existing) return existing;
    const draft = makeDraft(
      undefined,
      randomUUID(),
      file.filename.replace(/[^\p{L}\p{N} _.()-]/gu, "_").slice(-150) || "contrato.pdf",
      digest,
      o,
      time(),
    );
    store.insert(draft, buffer);
    return draft;
  });
  app.post("/api/contracts/:id/annex", async (req) => {
    const { fileId, version } = review.extend({ fileId: label }).parse(req.body);
    const draft = open(store.get(draftId(req), version));
    const { digest, file } = source(d, draft.projectId, fileId);
    if (draft.hash === digest || draft.annexes?.some((a) => a.hash === digest) || (draft.annexes?.length ?? 0) >= 4)
      throw new Refusal("Anexo repetido ou limite de quatro anexos atingido.");
    const part = await read(req, file.bytes, { key: randomUUID() });
    const o = draft.original;
    const offset = o.pageCount;
    if (o.phases.length + part.phases.length > 100) throw new Refusal("Limite de 100 etapas por importação.");
    o.fields ??= [];
    o.fields.push(...(part.fields ?? []).map((f) => ({ ...f, page: f.page + offset })));
    draft.annexes ??= [];
    draft.annexes.push({ fileId, filename: file.name, hash: digest, offset });
    o.pageCount += part.pageCount;
    o.pages.push(...part.pages.map((r) => ({ ...r, page: r.page + offset })));
    o.terms.push(...part.terms.map((r) => ({ ...r, page: r.page + offset })));
    o.phases.push(...part.phases.map((r) => ({ ...r, page: r.page + offset })));
    o.warnings.push(...part.warnings, "Confira os totais e as condições do anexo " + file.name + ".");
    draft.data.phases.push(
      ...part.phases.map((r) => ({
        name: r.name,
        start: r.start,
        end: r.end,
        price: r.price,
        tasks: r.tasks,
        items: r.items,
        ceiling: r.ceiling,
        phaseId: "",
        skip: false,
        cost: null,
      })),
    );
    const terms = [draft.data.terms, ...part.terms.map((t) => t.text)].join("\n").trim();
    if (terms.length > 2000) o.warnings.push("Confira as cláusulas que excedem 2.000 caracteres antes de aplicar.");
    draft.data.terms = terms.slice(0, 2000);
    draft.installments = installments(draft.data);
    delete draft.preview;
    return store.update(draft);
  });
  app.post("/api/contracts/:id/discard", async (req) => {
    store.discard(draftId(req), review.parse(req.body).version);
    return { ok: true };
  });
  app.post("/api/contracts/:id/continue", async (req) => {
    const r = store.get(draftId(req), review.parse(req.body).version);
    if (!r.receipt || r.receipt.changeId || r.receipt.lineIds.length) conflict();
    const last = store.duplicate(r.projectId, r.hash);
    if (last && last.id !== r.id) return last;
    const draft = makeDraft(getProject(db.read(), r.projectId), r.fileId, r.filename, r.hash, r.original, time());
    draft.annexes = r.annexes;
    draft.previous = r.id;
    draft.data = r.data;
    draft.data.updateDates = false;
    draft.data.budget = true;
    let i = 0;
    for (const row of draft.data.phases)
      if (!row.skip) {
        row.phaseId = r.receipt.phaseIds[i++];
        delete row.tasks;
      }
    store.insert(draft);
    return draft;
  });
  app.post("/api/contracts/:id/preview", async (req) => {
    const input = review.extend({ data: contractData }).parse(req.body);
    const r = open(store.get(draftId(req), input.version));
    r.data = input.data;
    r.installments = installments(r.data);
    r.preview = previewContract(db.read(), r, now(), today(), bytes(r).length, link(r.projectId)).preview;
    return store.update(r);
  });
  app.post("/api/contracts/:id/apply", async (req) => {
    const input = apply.parse(req.body);
    const id = draftId(req);
    const digest = hash(["apply", id, input]);
    const old = store.replay(input.key, digest);
    if (old) return old;
    const r = open(store.get(id, input.version));
    const preview = r.preview;
    if (!preview || (preview.visible && !input.visible) || preview.errors.length || preview.digest !== input.digest)
      conflict();
    const stamp = now();
    db.change(
      {
        id: r.projectId,
        revision: preview.revision,
        type: "contract.apply",
        actor: "owner",
        key: input.key,
        now: stamp,
      },
      (w) => {
        const buffer = bytes(r);
        const current = previewContract(w, r, stamp, today(), buffer.length, link(r.projectId));
        if (current.preview.digest !== input.digest || !current.receipt) conflict();
        r.receipt = current.receipt;
        if (!r.projectId) {
          r.projectId = r.receipt.projectId;
          db.put(r.projectId, r.fileId, r.filename, "application/pdf", buffer);
        }
        r.receipt.agreementHash = agreementHash(getProject(w, r.projectId), w.business);
        store.update(r);
        store.record(input.key, id, digest);
        return r.projectId;
      },
    );
    if (!r.receipt) conflict();
    return r;
  });
  app.post("/api/contracts/:id/accept", async (req) => {
    const input = accept.parse(req.body);
    const id = draftId(req);
    const digest = hash(["accept", id, input]);
    const old = store.replay(input.key, digest);
    if (old) return old;
    const r = store.get(id);
    if (!r.receipt || r.receipt.accepted || (link(r.projectId) && !input.visible)) conflict();
    const stamp = now();
    db.change(
      {
        id: r.projectId,
        revision: input.revision,
        type: "contract.accept",
        actor: "owner",
        key: input.key,
        now: stamp,
      },
      (w) => {
        bytes(r);
        try {
          acceptContract(getProject(w, r.projectId), w.business, r, input, today(), stamp);
        } catch (e) {
          if (e instanceof Error && e.constructor === Error) throw new Refusal(e.message);
          throw e;
        }
        store.update(r);
        store.record(input.key, id, digest);
        return r.projectId;
      },
    );
    if (!r.receipt.accepted) conflict();
    return r;
  });
}
