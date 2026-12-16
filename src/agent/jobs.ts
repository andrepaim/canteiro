import { randomUUID } from "node:crypto";
import type { Project, Workspace } from "../domain/types.ts";
import type { Run } from "./contracts.ts";
import type { Dependencies, harness } from "./harness.ts";
import { selections, snapshot } from "./policy.ts";

export function jobs(d: Dependencies, h: ReturnType<typeof harness>) {
  const repo = d.db.agent;
  // Manual authorization never survives a restart. Only the currently executing
  // job owns a controller, and network IO always runs outside db.change.
  const sessions = new Map<string, { session: string; project: string }>();
  let active: { run: Run; controller: AbortController } | undefined;
  let worker: Promise<void> | undefined;
  let closed = false;
  function abort(id: string) {
    sessions.delete(id);
    if (active?.run.id === id) active.controller.abort();
  }
  async function drain() {
    while (!closed) {
      const queued = repo.next();
      if (!queued) return;
      const { project, id } = queued;
      const run = repo.claim(project, id, d.time());
      if (!run) {
        if (repo.get(project, id)?.status === "queued") return;
        sessions.delete(id);
        continue;
      }
      const controller = new AbortController();
      active = { run, controller };
      try {
        await h.execute(run, controller.signal, sessions.get(id)?.session);
      } finally {
        sessions.delete(id);
        active = undefined;
      }
    }
  }
  function dispatch(run?: Run, session?: string) {
    if (run && session) sessions.set(run.id, { session, project: run.project });
    if (!worker && !closed)
      worker = Promise.resolve()
        .then(drain)
        .catch(() => {
          // Run recovery handles expired leases. Never leak provider messages.
        })
        .finally(() => {
          worker = undefined;
        });
  }
  function reconcile(w: Workspace, p: Project, starting = false) {
    h.authorized(p);
    for (const [id, auth] of sessions) {
      if (auth.project !== p.id) continue;
      if (!d.db.valid(auth.session, d.time()) || !["queued", "running"].includes(repo.get(p.id, id)?.status ?? "")) {
        abort(id);
        // Reconciliation also runs after logout for every active project.
        if (!d.db.valid(auth.session, d.time())) repo.stop(p.id, id, "cancelled", d.time());
      }
    }
    for (const run of repo.list(p.id)) {
      if (starting && (run.status === "running" || (run.status === "queued" && run.trigger === "manual"))) {
        repo.stop(p.id, run.id, "failed", d.time());
        continue;
      }
      try {
        h.verify(w, run);
      } catch {
        repo.stop(p.id, run.id, "stale", d.time());
        abort(run.id);
      }
    }
    if (active?.run.project === p.id && repo.get(p.id, active.run.id)?.status !== "running") abort(active.run.id);
  }
  function automatic(w: Workspace, p: Project) {
    const settings = h.authorized(p);
    if (!settings || !h.canSchedule(w, p, settings)) return;
    return { settings, selections: selections(p, settings) };
  }
  function agentExclusions(w: Workspace, p: Project) {
    const exclude = new Set<string>();
    const plan = automatic(w, p);
    if (!plan) return exclude;
    let budget = plan.settings.dailyLimit - repo.used(p.id, d.time());
    for (const { task, refs } of plan.selections) {
      try {
        const { evidenceKey } = snapshot(w, p, plan.settings, task, refs, d.today());
        const status = repo.evidenceStatus(evidenceKey);
        if (status ? ["failed", "stale", "expired"].includes(status) : budget <= 0) continue;
        if (!status) budget--;
        for (const ref of refs) exclude.add(ref);
      } catch {
        // Leave unreservable evidence available to the existing intake flow.
      }
    }
    return exclude;
  }
  function schedule(w: Workspace, p: Project) {
    const plan = automatic(w, p);
    if (
      !plan ||
      repo.used(p.id, d.time()) >= plan.settings.dailyLimit ||
      repo.list(p.id).some((r) => r.status === "running" || r.status === "queued")
    )
      return;
    for (const { task, refs } of plan.selections) {
      try {
        const { fingerprint, expires, evidenceKey } = snapshot(w, p, plan.settings, task, refs, d.today());
        if (
          repo.evidenceStatus(evidenceKey) ||
          repo.hasPrior(p.id, fingerprint) ||
          p.automation?.proposals?.some((c) => c.ref === refs[0] || c.supporting?.includes(refs[0]))
        )
          continue;
        repo.start(
          {
            project: p.id,
            revision: w.revision,
            key: randomUUID(),
            trigger: "scheduled",
            model: plan.settings.model,
            task,
            refs,
            fingerprint,
            expires,
          },
          d.time(),
          evidenceKey,
        );
        return;
      } catch {
        // Stale candidates and invalid selections stay available for manual review.
      }
    }
  }
  function tick(projectId?: string, starting = false) {
    if (closed || d.demo) return;
    repo.cleanup(d.time());
    const w = d.db.read();
    for (const p of w.projects) {
      if (projectId && p.id !== projectId) continue;
      reconcile(w, p, starting);
      schedule(w, p);
    }
    if (repo.next()) dispatch();
  }
  async function close() {
    closed = true;
    active?.controller.abort();
    await worker;
    sessions.clear();
  }
  return { dispatch, abort, reconcile, close, tick, agentExclusions };
}
