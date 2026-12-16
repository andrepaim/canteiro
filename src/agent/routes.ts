import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { importFinding } from "../application/review.ts";
import { label } from "../domain/common.ts";
import type { Project, Workspace } from "../domain/types.ts";
import { registerContracts } from "../operator/contractRoutes.ts";
import { registerOperator } from "../operator/routes.ts";
import { Refusal } from "../server/storage.ts";
import { type AgentView, type Run, tasks } from "./contracts.ts";
import { type Dependencies, harness, stale } from "./harness.ts";
import { jobs } from "./jobs.ts";
import { snapshot } from "./policy.ts";

const project = z.strictObject({ projectId: label });
const revision = z.int().nonnegative();
const binding = z.string().max(64);
const preferences = project.extend({
  binding,
  consent: z.boolean(),
  enabled: z.boolean(),
  scheduled: z.boolean(),
  dailyLimit: z.int().min(1).max(50),
  tasks: z
    .array(z.enum(tasks))
    .max(tasks.length)
    .refine((list) => new Set(list).size === list.length),
});
const request = project.extend({
  binding,
  revision,
  consent: z.literal(true),
  key: z.uuid(),
  task: z.enum(tasks),
  refs: z.array(label).min(1).max(11),
});
const params = z.strictObject({ id: z.uuid() });
const present = (r: Run, revision = r.revision): Run => ({
  ...r,
  revision: r.status === "ready" || r.status === "needs_review" ? revision : r.revision,
  key: "",
  fingerprint: "",
});
const off = () => new Refusal("Agente indisponível. Confira as permissões e a conta da obra.", 403);
type Deps = Dependencies & { owner: (req: FastifyRequest) => string };
export function registerAgent(app: FastifyInstance, d: Deps) {
  registerContracts(app, d);
  const operator = registerOperator(app, d);
  const h = harness(d);
  const queue = jobs(d, h);
  const repo = d.db.agent;
  const probes = new Map<string, AbortController>();
  function get(id: string) {
    const w = d.db.read();
    const p = w.projects.find((row) => row.id === id);
    if (!p) throw new Refusal("Obra não encontrada.", 404);
    return { p, w };
  }
  function view(id: string): AgentView {
    const { p, w } = get(id);
    const result: AgentView = {
      available: h.available(),
      scheduledAvailable: h.scheduledAvailable(),
      usedToday: 0,
      configured: false,
      binding: "",
      provider: "",
      settings: { enabled: false, scheduled: false, tasks: [], dailyLimit: 5 },
      runs: [],
    };
    if (!result.available) return result;
    queue.reconcile(w, p);
    result.provider = d.providerLabel();
    result.usedToday = repo.used(id, d.time());
    try {
      result.binding = h.connection(p).binding;
      result.configured = true;
    } catch {
      // The owner must still be able to inspect history without a provider.
    }
    const grant = repo.settings(id);
    if (grant) {
      const { enabled, scheduled, tasks, dailyLimit } = grant;
      result.settings = { enabled, scheduled, tasks, dailyLimit };
    }
    const recent = repo.history(id);
    const ids = new Set(recent.map((r) => r.id));
    result.runs = [...recent, ...repo.list(id).filter((r) => !ids.has(r.id))].map((r) => present(r, w.revision));
    return result;
  }
  function lookup(projectId: string, req: FastifyRequest) {
    if (!h.available()) throw off();
    const { id } = params.parse(req.params);
    const run = repo.get(projectId, id);
    if (!run) throw new Refusal("Investigação não encontrada.", 404);
    return run;
  }
  app.get("/api/agent", async (req) => view(project.parse(req.query).projectId));
  app.post("/api/agent/settings", async (req) => {
    if (!h.available()) throw off();
    const { projectId: id, consent, binding, enabled, scheduled, tasks, dailyLimit } = preferences.parse(req.body);
    const { p } = get(id);
    if (!enabled) {
      probes.get(id)?.abort();
      repo.invalidate(id, d.time());
      return view(id);
    }
    if (
      !consent ||
      !tasks.length ||
      tasks.some((task) => (task === "payment" ? !p.automation?.rules?.account : !p.automation?.rules?.chats.length)) ||
      (scheduled && (!h.scheduledAvailable() || !p.automation?.rules?.ai || !p.automation.rules.interval))
    )
      throw off();
    const { scope, source, binding: current } = h.connection(p);
    if (binding !== current) throw stale();
    if (probes.has(id)) throw new Refusal("Verificação já em andamento.", 409);
    const probe = new AbortController();
    probes.set(id, probe);
    try {
      await source.probe(probe.signal);
    } catch {
      throw new Refusal("A conta e o modelo não concluíram o teste de ferramentas. Confira a conexão e os limites.");
    } finally {
      probes.delete(id);
    }
    if (probe.signal.aborted || !d.db.valid(d.owner(req), d.time()) || h.connection(get(id).p).binding !== binding)
      throw stale();
    repo.configure(
      id,
      { enabled, scheduled, tasks, dailyLimit, scope, identity: source.identity, model: source.model },
      d.time(),
    );
    return view(id);
  });
  app.post("/api/agent/runs", async (req) => {
    const { projectId: id, revision, task, refs, binding, key } = request.parse(req.body);
    const { p, w } = get(id);
    const grant = h.authorized(p);
    if (!grant) throw off();
    if (w.revision !== revision || h.connection(p).binding !== binding) throw stale();
    const { fingerprint, expires, evidenceKey } = snapshot(w, p, grant, task, refs, d.today());
    const { run, fresh } = repo.start(
      { project: id, revision, task, refs, key, fingerprint, expires, model: grant.model, trigger: "manual" },
      d.time(),
      evidenceKey,
    );
    if (fresh) queue.dispatch(run, d.owner(req));
    return present(run);
  });
  app.get("/api/agent/runs/:id", async (req) => {
    const { projectId: id } = project.parse(req.query);
    const { w, p } = get(id);
    queue.reconcile(w, p);
    return present(lookup(id, req), w.revision);
  });
  app.post("/api/agent/runs/:id/cancel", async (req) => {
    const { projectId: id } = project.parse(req.body);
    const run = lookup(id, req);
    queue.abort(run.id);
    repo.stop(id, run.id, "cancelled", d.time());
    return { ok: true };
  });
  app.post("/api/agent/runs/:id/import", async (req) => {
    const {
      projectId: id,
      revision: rev,
      followup,
    } = project.extend({ revision, followup: z.boolean().optional() }).parse(req.body);
    const run = lookup(id, req);
    if (run.status === "imported" && run.entryId) return { entryId: run.entryId };
    if (run.status !== "ready" || !run.finding?.candidate) throw stale();
    const candidate = run.finding.candidate;
    const stamp = { id: randomUUID, today: d.today(), now: new Date(d.time()).toISOString() };
    d.db.change(
      { revision: rev, key: `agent:${run.id}`, actor: "owner", type: "agent.import", id, now: stamp.now },
      (w) => {
        const { fingerprint } = h.verify(w, run);
        if (run.revision !== rev) repo.refresh(id, run.id, fingerprint, rev, d.time());
        let entryId: string;
        try {
          entryId = importFinding(w, id, candidate, stamp, { followup, evidence: run.finding?.evidence });
        } catch {
          throw stale();
        }
        repo.imported(id, run.id, entryId, d.time());
        return id;
      },
    );
    return { entryId: repo.get(id, run.id)?.entryId };
  });
  // The same authenticated server serves settings, account changes and business
  // commands. Revoke linked grants as soon as a change removes their scope.
  app.addHook("onResponse", async (req, reply) => {
    if (
      d.demo ||
      req.method !== "POST" ||
      reply.statusCode >= 400 ||
      !req.url.startsWith("/api/") ||
      req.url.startsWith("/api/agent/")
    )
      return;
    const w = d.db.read();
    for (const p of w.projects) if (repo.settings(p.id) || req.url === "/api/logout") queue.reconcile(w, p);
  });
  app.addHook("onReady", async () => queue.tick(undefined, true));
  app.addHook("onClose", async () => {
    for (const controller of probes.values()) controller.abort();
    await queue.close();
  });
  return {
    agentExclusions(w: Workspace, p: Project) {
      const refs = queue.agentExclusions(w, p);
      for (const entry of operator.selections(w, p, refs)) refs.add(entry.ref);
      return refs;
    },
    afterCollect: (id: string) => {
      queue.tick(id);
      operator.tick(id, queue.agentExclusions);
    },
    afterTick: () => {
      queue.tick();
      operator.tick(undefined, queue.agentExclusions);
    },
  };
}
