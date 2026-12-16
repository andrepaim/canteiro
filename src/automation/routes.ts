import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { runner } from "../../vendor/work-ledger/src/connectors/run.ts";
import { label, shift } from "../domain/common.ts";
import type { Project, Workspace } from "../domain/types.ts";
import { getProject } from "../domain/workspace.ts";
import type { Options } from "../intelligence/openai.ts";
import { type Archive, Refusal } from "../server/storage.ts";
import { download, duplicateFile, extract, fileAttachment, type Preview } from "./attachments.ts";
import { analyzeQueue, due, readSources } from "./collect.ts";
import { initial, media, metadata } from "./model.ts";

type Deps = {
  db: Archive;
  agentExclusions?: (w: Workspace, p: Project) => ReadonlySet<string>;
  afterCollect?: (projectId: string) => void;
  afterTick?: () => void;
  demo: boolean;
  time: () => number;
  today: () => string;
  get: () => Workspace;
  project: (id: string) => Project;
  options: () => { WhatsApp: boolean; Saldo: boolean; model: boolean };
  syncSaldo: () => Promise<unknown>;
  syncWhatsApp: () => Promise<unknown>;
  ai: () => Options;
  owner: (r: FastifyRequest) => string;
  checked: <T>(fn: () => Promise<T>) => Promise<T>;
};
const scope = z.strictObject({ projectId: label, revision: z.int().min(0) });
export function registerAutomation(app: FastifyInstance, deps: Deps) {
  const { db, checked } = deps;
  let busy = false,
    closed = false;
  const now = () => new Date(deps.time()).toISOString();
  const change = (
    id: string,
    revision: number,
    type: string,
    fn: (p: Project) => void,
    actor: "owner" | "system",
    key: string = randomUUID(),
  ) => {
    const stamp = now();
    return db.change({ key, id, revision, type, actor, now: stamp }, (w) => {
      const p = getProject(w, id);
      fn(p);
      return id;
    });
  };
  function verify(id: string, revision: number) {
    if (deps.demo) throw new Refusal("Indisponível na demonstração.");
    const w = deps.get();
    if (w.revision !== revision) throw new Refusal("A obra mudou. Atualize a tela.", 409);
    return { w, p: getProject(w, id) };
  }
  // Agent dispatch is best-effort. Its errors must not change the outcome of a
  // collection or prevent startup. A later tick can inspect the committed queue.
  function notify(callback?: () => void) {
    if (!callback || closed || deps.demo) return;
    void Promise.resolve()
      .then(callback)
      .catch(() => app.log.warn("Falha ao agendar investigações."));
  }
  async function run(id: string, revision: number, manual: boolean) {
    if (busy) throw new Refusal("Já existe uma busca em andamento.", 409);
    const { w, p } = verify(id, revision);
    const rules = p.automation?.rules;
    if (!rules) throw Error("Salve as fontes para esta obra em Integrações.");
    const active = () => !closed && deps.get().revision === revision;
    const actor = manual ? "owner" : "system";
    busy = true;
    try {
      const { state, files } = await readSources(w, p, deps.today(), now(), rules, { ...deps, active });
      change(
        id,
        revision,
        manual ? "automation.read" : "automation.scheduled",
        (project) => {
          project.automation = state;
          for (const file of files) fileAttachment(project, file, file.meta, db, now());
        },
        actor,
      );

      // The queue is now durable. Never overwrite it from a stale model response.
      const committed = deps.get();
      const project = getProject(committed, id);
      const current = () => !closed && deps.get().revision === committed.revision;
      if (rules.ai && state.queue?.length && !state.proposals) {
        const analysis = await analyzeQueue(
          committed,
          project,
          deps.today(),
          rules,
          state,
          deps.ai,
          deps.agentExclusions?.(committed, project),
        );
        if (analysis && current()) {
          change(
            id,
            committed.revision,
            "automation.analysis",
            (target) => {
              if (target.automation) Object.assign(target.automation, analysis);
            },
            actor,
          );
        }
      }
      // The scheduler dispatches once after *all* projects have been collected.
      // Starting earlier would invalidate investigations on the very next write.
      if (manual) notify(() => deps.afterCollect?.(id));
      return { count: state.queue?.length, saved: files.length };
    } catch (error) {
      if (!active()) throw new Refusal("A obra mudou. Atualize e tente novamente.", 409);
      const message =
        error instanceof Error &&
        error.constructor === Error &&
        /^(Há uma lacuna|A fila excede|Mais de 100|Selecione até 30|Confira as fontes|Confira a ativação|Instale a transcrição)/.test(
          error.message,
        )
          ? error.message
          : "Leitura incompleta. Confira os vínculos, a sincronização e o volume de registros. Tente novamente.";
      change(
        id,
        revision,
        "automation.failed",
        (project) => {
          project.automation ??= {};
          const state = project.automation;
          state.attempted = now();
          state.lastError = message;
        },
        actor,
      );
      throw new Refusal(message);
    } finally {
      busy = false;
    }
  }
  const previews = new Map<string, { file: Preview; owner: string; project: string; expires: number }>();
  function clearExpired() {
    for (const [token, x] of previews) if (x.expires <= deps.time()) previews.delete(token);
  }
  function getPreview(req: FastifyRequest, token: string, id: string) {
    clearExpired();
    const entry = previews.get(token);
    if (!entry || entry.project !== id || entry.owner !== deps.owner(req) || !deps.options().WhatsApp)
      throw new Refusal("Prévia expirada ou indisponível. Abra o arquivo novamente.", 404);
    return entry.file;
  }
  async function tick() {
    clearExpired();
    if (closed || busy || deps.demo) return;
    const cutoff = shift(deps.today(), 1 - (deps.get().defaults ?? initial).retention);
    for (const { id } of deps.get().projects) {
      if (closed || busy) return;
      const w = deps.get(),
        p = getProject(w, id);
      if (p.automation?.queue?.some((c) => c.day < cutoff)) {
        change(
          id,
          w.revision,
          "automation.expire",
          (project) => {
            if (!project.automation) return;
            project.automation.queue = project.automation.queue?.filter((c) => c.day >= cutoff);
            delete project.automation.proposals;
          },
          "system",
        );
      }
      if (due(w, p, deps.time())) await run(id, deps.get().revision, false).catch(() => {});
    }
    notify(deps.afterTick);
  }
  const timer = setInterval(() => void tick().catch(() => {}), 60000);
  timer.unref();
  app.addHook("onClose", async () => {
    closed = true;
    clearInterval(timer);
    previews.clear();
  });
  app.post("/api/ai/collect", (req) =>
    checked(async () => {
      const { projectId, revision } = scope.parse(req.body);
      return run(projectId, revision, true);
    }),
  );
  app.post("/api/ai/attachment", (req) =>
    checked(async () => {
      const { projectId, revision, ref } = scope.extend({ ref: label }).parse(req.body);
      const { p } = verify(projectId, revision);
      if (!deps.options().WhatsApp) throw Error("Ative o WhatsApp para recuperar arquivos.");
      const m = media(p).find((c) => c.ref === ref);
      if (!m) throw Error("Arquivo indisponível nesta obra.");
      if (!["audio", "image", "document"].includes(m.source?.media ?? "")) throw Error("Tipo de anexo não suportado.");
      const file = await download(p, m, runner("wacli"));
      verify(projectId, revision);
      clearExpired();
      while (
        previews.size >= 12 ||
        [...previews.values()].reduce((n, x) => n + x.file.bytes.length, file.bytes.length) > 64 * 1024 * 1024
      ) {
        const oldest = previews.keys().next().value;
        if (!oldest) break;
        previews.delete(oldest);
      }
      const token = randomUUID();
      previews.set(token, { project: projectId, owner: deps.owner(req), file, expires: deps.time() + 600000 });
      const existing = duplicateFile(p, file, db);
      return {
        token,
        ref,
        hash: file.hash,
        meta: file.meta,
        mime: file.mime,
        size: file.bytes.length,
        duplicate: existing?.name,
        version: 1 + p.files.filter((f) => [f.name, f.intake?.original].includes(file.original)).length,
      };
    }),
  );
  app.get("/api/ai/attachment/:projectId/:token", async (req, reply) => {
    const { projectId, token } = z.object({ projectId: label, token: z.uuid() }).parse(req.params);
    const file = getPreview(req, token, projectId);
    return reply.header("Content-Disposition", "inline").type(file.mime).send(file.bytes);
  });
  app.post("/api/ai/extract", (req) =>
    checked(async () => {
      const { projectId, revision, token, fileId } = scope
        .extend({ token: z.uuid().optional(), fileId: label.optional(), consent: z.literal(true) })
        .parse(req.body);
      const { p } = verify(projectId, revision);
      const file = token
        ? getPreview(req, token, projectId)
        : fileId && p.files.some((f) => f.id === fileId)
          ? db.file(projectId, fileId)
          : undefined;
      if (!file) throw Error("Escolha um arquivo desta obra.");
      return extract(file, deps.ai());
    }),
  );
  app.post("/api/ai/file", (req) =>
    checked(async () => {
      const { projectId, revision, key, items } = scope
        .extend({
          key: z.uuid(),
          items: z
            .array(z.strictObject({ token: z.uuid(), meta: metadata }))
            .min(1)
            .max(12),
        })
        .parse(req.body);
      const selected = items.map((i) => ({ ...i, file: getPreview(req, i.token, projectId) }));
      change(
        projectId,
        revision,
        "automation.file",
        (p) => {
          for (const { file, meta } of selected) {
            if (!media(p).some((m) => m.ref === file.ref)) throw Error("Confira a origem do arquivo.");
            fileAttachment(p, file, meta, db, now());
          }
        },
        "owner",
        key,
      );
      for (const i of items) previews.delete(i.token);
      return { saved: true };
    }),
  );
}
