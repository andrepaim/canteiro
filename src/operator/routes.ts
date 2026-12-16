import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Dependencies } from "../agent/harness.ts";
import { digest } from "../agent/policy.ts";
import { provider } from "../agent/providers.ts";
import { scheduledAllowed } from "../agent/schedule.ts";
import { initial } from "../automation/model.ts";
import { label, shift } from "../domain/common.ts";
import type { Project, Workspace } from "../domain/types.ts";
import { Refusal } from "../server/storage.ts";
import { canCommit, canDelegate } from "./authorization.ts";
import { calculationGrants } from "./calculationGrants.ts";
import { type RequestScope, rehydrate } from "./computations.ts";
import { contracts } from "./contractStorage.ts";
import { executeBatch, operationSchema, prepareBatch } from "./execute.ts";
import { runOperator } from "./model.ts";
import { evaluate } from "./policy.ts";
import { capabilities, effectiveRules, permission, ruleSchema, validateRule } from "./registry.ts";
import { operatorStore, type Settings } from "./store.ts";
import type { Draft, OperatorView } from "./types.ts";

type Deps = Dependencies & { owner: (req: FastifyRequest) => string };
const project = z.strictObject({ projectId: label });
const version = z.int().nonnegative();
const update = project.extend({ version });
const ask = update.extend({
  revision: version,
  key: z.uuid(),
  goal: z.string().trim().min(1).max(4000),
  refs: z
    .array(label)
    .max(10)
    .refine((v) => new Set(v).size === v.length),
  purpose: z.enum(["question", "action"]).optional(),
  consent: z.literal(true),
});
const stale = () => new Refusal("Os dados ou as permissões mudaram. Atualize e confira a solicitação.", 409);
const denied = () => new Refusal("Confira as permissões, o acesso às fontes e as pausas do operador.", 403);
const operations = z.array(operationSchema).max(20);
const life = 86400000;

function checked<T>(fn: () => T) {
  try {
    return fn();
  } catch (e) {
    if (e instanceof Error && e.constructor === Error) throw new Refusal(e.message);
    throw e;
  }
}
export function registerOperator(app: FastifyInstance, d: Deps) {
  const { db, time, today } = d;
  const store = operatorStore(db.sql);
  const imports = contracts(db.sql, time);
  const active = new Map<string, { project: string; controller: AbortController; done: Promise<void> }>();
  let closed = false;
  const unified = () => process.env.CANTEIRO_UNIFIED_ASSISTANT === "1";
  const available = () => !closed && !d.demo && process.env.CANTEIRO_AGENT === "1";
  const scheduledAvailable = () => available() && process.env.CANTEIRO_AGENT_SCHEDULED === "1";
  const now = () => new Date(time()).toISOString();
  function current(id: string, w = db.read()) {
    const p = w.projects.find((p) => p.id === id);
    if (!p) throw new Refusal("Obra inexistente.", 404);
    return p;
  }
  function binding(p: Project) {
    const options = d.options();
    return digest([
      "operator-v1",
      options,
      options.model ? provider(d.ai).identity : "",
      p.connections,
      p.automation?.rules,
    ]);
  }
  function reset(id: string, s: Settings, reason: string, key: string) {
    s.version++;
    store.set(id, s);
    store.log(id, now(), key, reason);
    for (const job of active.values()) if (job.project === id) job.controller.abort();
  }
  function settings(p: Project) {
    const s = store.settings(p.id);
    if (s.binding && (!available() || s.binding !== binding(p))) {
      s.rules = {};
      s.shadow = true;
      s.binding = "";
      reset(p.id, s, "Conta ou fontes alteradas. Autorize as ações novamente.", "operator.settings");
    }
    return s;
  }
  function cleanup(w: Workspace) {
    store.cleanup(time() - (w.defaults ?? initial).retention * life, time());
  }
  app.addHook("onReady", async () => {
    const w = db.read();
    cleanup(w);
    for (const p of w.projects) {
      const current = settings(p);
      if (!unified() && calculationGrants.some((c) => current.rules[c.key])) {
        for (const c of calculationGrants) delete current.rules[c.key];
        reset(p.id, current, "Assistente unificado desligado. Autorize os cálculos novamente.", "operator.settings");
      }
      if (!scheduledAvailable() && Object.values(current.rules).some((r) => r.scheduled)) {
        for (const rule of Object.values(current.rules)) delete rule.scheduled;
        reset(p.id, current, "Agendamento desligado no servidor. Autorize a rotina novamente.", "operator.settings");
      }
    }
  });
  function view(id: string, session?: string): OperatorView {
    const p = current(id);
    const enabled = available();
    const s = enabled ? settings(p) : store.settings(id);
    return {
      unified: unified(),
      available: enabled,
      configured: enabled && d.options().model,
      scheduledAvailable: scheduledAvailable(),
      provider: enabled ? d.providerLabel() : "",
      version: s.version,
      paused: s.paused,
      shadow: s.shadow,
      dailyLimit: s.dailyLimit,
      rules: enabled ? s.rules : {},
      used: store.used(id, today()),
      drafts: enabled ? store.list(id).map((row) => present(row, session)) : [],
      activity: enabled ? store.history(id) : [],
    };
  }
  function configure(id: string, v: number, key: string, fn: (s: Settings) => string) {
    if (!available()) throw denied();
    const p = current(id);
    const s = settings(p);
    if (v !== s.version) throw stale();
    const reason = checked(() => fn(s));
    s.binding = binding(p);
    reset(id, s, reason, key);
    return view(id);
  }
  app.get("/api/agent/permissions", async (req) => view(project.parse(req.query).projectId, d.owner(req)));
  app.post("/api/agent/permissions", async (req) => {
    const {
      projectId,
      version: v,
      ...patch
    } = update.extend({ paused: z.boolean(), shadow: z.boolean(), dailyLimit: z.int().min(1).max(50) }).parse(req.body);
    return configure(projectId, v, "operator.settings", (s) => {
      Object.assign(s, patch);
      return (
        (s.paused ? "Operador pausado" : s.shadow ? "Modo de teste" : "Execução habilitada") +
        " · " +
        s.dailyLimit +
        " por dia"
      );
    });
  });
  const saveRule = async (req: FastifyRequest) => {
    const { key } = z.object({ key: label }).parse(req.params);
    const { projectId, version: v, rule } = update.extend({ rule: ruleSchema }).parse(req.body);
    return configure(projectId, v, key, (s) => {
      if (!unified() && calculationGrants.some((c) => c.key === key)) throw denied();
      const valid = validateRule(key, rule);
      if (valid.scheduled && !scheduledAvailable()) throw denied();
      s.rules[key] = valid;
      return (
        "Permissão · " +
        { auto: "Automático com condições", off: "Desativado", review: "Pedir aprovação", read: "Permitido" }[
          valid.mode
        ]
      );
    });
  };
  app.post("/api/agent/permissions/:key", saveRule);
  app.put("/api/agent/permissions/:key", saveRule);
  app.post("/api/agent/simulate", async (req) => {
    if (!available()) throw denied();
    const {
      projectId,
      rule,
      operation: op,
    } = project.extend({ rule: ruleSchema, operation: operationSchema }).parse(req.body);
    const w = db.read(),
      p = current(projectId, w);
    const s = store.settings(projectId);
    if (s.binding && binding(p) !== s.binding) throw stale();
    s.rules[op.key] = checked(() => validateRule(op.key, rule));
    s.rules = effectiveRules(s.rules, time());
    const mode = permission(op.key, s.rules, today());
    if (mode === "read") return { decision: "auto", reason: "Consulta permitida.", amount: 0 };
    if (w.defaults?.paused || s.paused) return { decision: "deny", reason: "Operador pausado.", amount: 0 };
    const decision = checked(() => evaluate(w, p, op, s.rules, today(), false, store.usage(p.id, today(), op.key)));
    if (decision.decision !== "auto") return decision;
    if (["file.archive", "contract.draft", "plan.draft"].includes(op.key))
      return { ...decision, decision: "review", reason: "A execução precisa conferir o arquivo original." };
    try {
      const batch = {
        projectId,
        revision: w.revision,
        version: s.version,
        id: "simulation",
        scheduled: false,
        operations: [op],
        refs: op.evidence,
      };
      return executeBatch(d, store, s.rules, w, batch, [{}], false).decisions[0];
    } catch (e) {
      return { ...decision, decision: "deny", reason: e instanceof Refusal ? e.message : "Confira os dados da ação." };
    }
  });

  function authorize(w: Workspace, row: Draft, session: string) {
    if (row.purpose && !unified()) throw stale();
    const p = current(row.projectId, w),
      s = settings(p);
    s.rules = effectiveRules(s.rules, time());
    if (!available() || !s.binding || s.paused || w.defaults?.paused || !d.options().model) throw denied();
    if (s.version !== row.version || row.revision !== w.revision || time() - Date.parse(row.created) >= life)
      throw stale();
    if (row.scheduled) {
      if (!scheduledAvailable() || !scheduledAllowed(w, p, time())) throw denied();
    } else if (!db.valid(session, time())) throw denied();
    for (const ref of row.refs) {
      if (ref.startsWith("project:")) {
        const target = current(ref.slice(8), w);
        const other = settings(target);
        if (
          row.scheduled ||
          other.paused ||
          permission("portfolio.read", effectiveRules(other.rules, time()), today()) !== "read" ||
          permission("portfolio.read", s.rules, today()) !== "read"
        )
          throw denied();
        continue;
      }
      const file = p.files.find((f) => f.id === ref);
      const item =
        p.automation?.queue?.find((m) => m.ref === ref) ??
        p.inbox.entries.find((e) => e.ref === ref && e.status === "Pendente");
      if (
        !file &&
        (!item ||
          item.source?.missing ||
          item.day > today() ||
          item.day < shift(today(), 1 - (w.defaults ?? initial).retention))
      )
        throw denied();
      const key = file ? "documents.read" : item?.origin === "Saldo" ? "saldo.read" : "messages.read";
      if (permission(key, s.rules, today(), row.scheduled) !== "read") throw denied();
    }
    return s;
  }

  function scopeFor(row: Draft, w: Workspace, s: Settings) {
    const targets = row.refs
      .filter((ref) => ref.startsWith("project:"))
      .map((ref) => {
        const id = ref.slice(8),
          other = settings(current(id, w));
        return { id, version: other.version, rules: effectiveRules(other.rules, time()) };
      });
    const enabled = unified() && (!!row.purpose || row.scheduled);
    return {
      unified: enabled,
      purpose: row.purpose,
      otherRules: new Map(targets.map((t) => [t.id, t.rules])),
      binding: digest([enabled, row.projectId, row.revision, row.version, s.rules, targets]),
    };
  }
  function context(row: Draft, w: Workspace, s: Settings): RequestScope {
    const p = current(row.projectId, w);
    return {
      w,
      p,
      rules: s.rules,
      ...scopeFor(row, w, s),
      events: db.events().filter((event) => (event as { project: string }).project === row.projectId),
      runs: store.list(row.projectId),
      contracts: p.files.some((f) => row.refs.includes(f.id))
        ? imports.list(p.id).filter((c) => row.refs.includes(c.fileId))
        : [],
      today: today(),
      scheduled: row.scheduled,
      goal: row.goal,
      refs: row.refs,
    };
  }

  // Recipes stay private. Regenerate cards from the same authorized snapshot
  // without another provider call. Never reinterpret a later revision as history.
  function present(row: Draft, session?: string): Draft {
    const { recipe, ...result } = row;
    if (!recipe) return result;
    try {
      if (!session || !["answered", "review"].includes(row.status)) throw stale();
      const w = db.read(),
        s = authorize(w, row, session);
      result.cards = rehydrate(context(row, w, s), recipe);
    } catch {
      result.staleCards = true;
      result.answer = "Cálculo desatualizado. Confira as permissões e recalcule com os dados atuais.";
    }
    return result;
  }

  function guard(row: Draft, session: string, signal?: AbortSignal) {
    signal?.throwIfAborted();
    const stored = store.get(row.id);
    if (!stored || stored.status !== row.status || stored.digest !== row.digest) throw stale();
    const w = db.read();
    const s = authorize(w, row, session);
    if (row.recipe && (row.recipe.day !== today() || row.recipe.scope !== scopeFor(row, w, s).binding)) throw stale();
    return s;
  }
  function apply(
    row: Draft,
    stages: Awaited<ReturnType<typeof prepareBatch>>,
    session: string,
    auto: boolean,
    ack: boolean,
  ) {
    if (row.visible && !ack) throw new Refusal("Confira o impacto na área do cliente antes de aplicar.");
    const id = row.projectId;
    const when = now();
    db.change(
      {
        id,
        actor: auto ? "agent" : "owner",
        type: "operator.apply",
        revision: row.revision,
        key: "operator:" + row.id,
        now: when,
      },
      (w) => {
        const s = guard(row, session);
        if (auto && s.shadow) throw stale();
        const effects = executeBatch(d, store, s.rules, w, row, stages, true);
        if (
          !canCommit(row.digest, effects.digest, effects.visible, ack, store.get(row.id)?.status !== "review") ||
          (auto && !canDelegate(s.shadow, effects.visible, effects.decisions))
        )
          throw stale();
        const saved = {
          ...row,
          ...effects,
          revision: w.revision + 1,
          updated: when,
          status: "applied" as const,
          automatic: auto,
        };
        store.save(saved);
        row.operations.forEach((op, i) => {
          store.log(id, when, op.key, (auto ? "Automático" : "Aprovado") + " · " + effects.decisions[i].reason);
        });
        return id;
      },
    );
    return store.get(row.id) ?? row;
  }
  async function preview(row: Draft, session: string, allowAuto: boolean, signal?: AbortSignal) {
    const check = () => guard(row, session, signal);
    const s = check();
    const stages = await prepareBatch(d, row, s.rules, check);
    check();
    const planned = checked(() => executeBatch(d, store, check().rules, db.read(), row, stages, false));
    const next: Draft = { ...row, ...planned, results: [], status: "review", updated: now() };
    store.save(next);
    Object.assign(row, next);
    next.decisions.forEach((decision, i) => {
      store.log(row.projectId, next.updated, row.operations[i].key, decision.reason);
    });
    if (allowAuto && canDelegate(s.shadow, next.visible, next.decisions)) {
      return apply(next, stages, session, true, false);
    }
    return next;
  }

  async function investigate(row: Draft, session: string, controller: AbortController) {
    const { signal } = controller;
    const usage = { calls: 0, input: 0, output: 0, tools: 0 };
    try {
      const initialGrant = guard(row, session, signal);
      const started = today();
      const scope = context(row, db.read(), initialGrant);
      const check = () => {
        const s = guard(row, session, signal);
        if (today() !== started || scopeFor(row, db.read(), s).binding !== scope.binding) throw stale();
        return s;
      };
      const result = await runOperator({
        ...scope,
        source: provider(d.ai),
        signal,
        guard: check,
        usage,
      });
      check();
      row.answer = result.answer;
      if (result.recipe) row.recipe = result.recipe;
      if (row.purpose === "question" && (result.operations.length || result.contractIds?.length)) throw denied();
      if (result.contractIds) row.contractIds = result.contractIds;
      row.operations = operations.parse(result.operations);
      if (row.operations.length) await preview(row, session, true, signal);
      else store.save({ ...row, updated: now(), status: "answered" });
    } catch (e) {
      const saved = store.get(row.id);
      if (saved?.status === "running" || saved?.status === "review") {
        const error =
          e instanceof Refusal
            ? e.message
            : "O operador não pôde validar a resposta. Confira os dados e as permissões.";
        store.save({ ...saved, updated: now(), error, status: signal.aborted ? "cancelled" : "failed" });
      }
    } finally {
      store.log(
        row.projectId,
        now(),
        "operator.run",
        usage.calls + " chamadas · " + usage.tools + " ferramentas · " + (usage.input + usage.output) + " tokens",
      );
      active.delete(row.id);
    }
  }
  function start(input: z.output<typeof ask>, session: string, scheduled = false) {
    const { projectId, key, goal, refs, version, revision } = input;
    const fingerprint = digest([input, scheduled]);
    const existing = store.replay(key, fingerprint);
    if (existing) return present(existing, session);
    const id = randomUUID();
    const created = now();
    const row: Draft = {
      ...(input.purpose ? { purpose: input.purpose, requestKey: scheduled ? undefined : key } : {}),
      id,
      projectId,
      created,
      updated: created,
      goal,
      refs,
      version,
      revision,
      scheduled,
      automatic: false,
      digest: digest([id, fingerprint]),
      answer: "",
      operations: [],
      decisions: [],
      visible: false,
      results: [],
      changes: [],
      status: "running",
      error: "",
    };
    const s = authorize(db.read(), row, session);
    if (
      !capabilities.some(
        (c) =>
          (!c.calculation || (unified() && (input.purpose || scheduled))) &&
          permission(c.key, s.rules, today(), scheduled) !== "off",
      )
    )
      throw denied();
    if (active.size) throw new Refusal("Há uma solicitação em andamento. Aguarde a conclusão.", 409);
    if (store.used(projectId, today()) >= s.dailyLimit) throw new Refusal("Limite diário de pedidos atingido.", 429);
    store.start(row, key, fingerprint, today());
    const controller = new AbortController();
    const done = Promise.resolve().then(() => investigate(row, session, controller));
    active.set(id, { project: projectId, controller, done });
    return { ...row };
  }
  app.post("/api/agent/requests", async (req) => start(ask.parse(req.body), d.owner(req)));
  function lookup(req: FastifyRequest, id: string) {
    const row = store.get(z.object({ id: z.uuid() }).parse(req.params).id);
    if (!available() || !row || row.projectId !== id) throw new Refusal("Solicitação indisponível.", 404);
    return row;
  }
  app.get("/api/agent/drafts/:id", async (req) =>
    present(lookup(req, project.parse(req.query).projectId), d.owner(req)),
  );
  const action = project.extend({ digest: label });
  for (const kind of ["cancel", "discard", "edit", "apply"] as const) {
    const handle = async (req: FastifyRequest) => {
      const body = action
        .extend({ operations: operations.optional(), acknowledge: z.boolean().optional() })
        .parse(req.body);
      const row = lookup(req, body.projectId);
      if (row.digest !== body.digest) throw stale();
      if (kind === "cancel" || kind === "discard") {
        if (row.status !== (kind === "cancel" ? "running" : "review")) throw stale();
        active.get(row.id)?.controller.abort();
        row.status = kind === "cancel" ? "cancelled" : "discarded";
        row.operations = [];
        row.refs = [];
        row.answer = "";
        row.changes = [];
        row.decisions = [];
        delete row.contractIds;
        delete row.recipe;
        row.goal = "";
        row.updated = now();
        store.save(row);
        return row;
      }
      if (row.status === "applied" && kind === "apply") return present(row);
      if (row.status !== "review") throw stale();
      const session = d.owner(req);
      if (kind === "edit") {
        if (!body.operations?.length) throw new Refusal("Mantenha pelo menos uma ação.");
        // Corrections can omit actions, but cannot introduce an unrelated
        // action or attach different evidence to an existing request.
        let cursor = 0;
        for (const edit of body.operations) {
          const index = row.operations.findIndex(
            (original, i) =>
              i >= cursor && original.key === edit.key && digest(original.evidence) === digest(edit.evidence),
          );
          if (index < 0) throw denied();
          cursor = index + 1;
        }
        row.operations = body.operations;
        return present(await preview(row, session, false), session);
      }
      const check = () => guard(row, session);
      const stages = await prepareBatch(d, row, check().rules, check);
      check();
      return present(
        checked(() => apply(row, stages, session, false, !!body.acknowledge)),
        session,
      );
    };
    app.post("/api/agent/drafts/:id/" + kind, handle);
    if (kind === "edit") app.patch("/api/agent/drafts/:id", handle);
  }
  // Reserve only the sources we have authority and daily capacity to process.
  // The original investigations get first choice, then the operator, then inbox triage.
  function selections(w: Workspace, p: Project, exclusions?: ReadonlySet<string>) {
    if (!scheduledAvailable() || !scheduledAllowed(w, p, time())) return [];
    const s = settings(p);
    const rules = effectiveRules(s.rules, time());
    if (
      !s.binding ||
      s.paused ||
      !capabilities.some(
        (c) =>
          (unified() && c.calculation && permission(c.key, rules, today(), true) === "read") ||
          ["auto", "review"].includes(permission(c.key, rules, today(), true)),
      )
    )
      return [];
    const rows = [];
    let remaining = s.dailyLimit - store.used(p.id, today());
    for (const item of p.automation?.queue ?? []) {
      if (exclusions?.has(item.ref) || p.automation?.proposals?.some((m) => m.ref === item.ref)) continue;
      const read = item.origin === "WhatsApp" ? "messages.read" : "saldo.read";
      if (
        permission(read, rules, today(), true) !== "read" ||
        item.source?.missing ||
        item.day > today() ||
        item.day < shift(today(), 1 - (w.defaults ?? initial).retention)
      )
        continue;
      const key = "scheduled:" + digest([p.id, item.ref, item.text, item.suggestion]);
      const status = db.sql
        .prepare("SELECT json_extract(payload,'$.status') FROM operator_runs WHERE request=?")
        .pluck()
        .get(key);
      if (status && !["running", "review", "applied", "answered"].includes(String(status))) continue;
      if (!status && remaining-- <= 0) continue;
      rows.push({ ref: item.ref, key, version: s.version, used: !!status });
    }
    return rows;
  }
  function tick(projectId?: string, reserved?: (w: Workspace, p: Project) => Set<string>) {
    if (closed) return;
    const w = db.read();
    cleanup(w);
    if (!scheduledAvailable() || active.size) return;
    for (const p of w.projects) {
      if (projectId && p.id !== projectId) continue;
      for (const { ref, key, version, used } of selections(w, p, reserved?.(w, p))) {
        if (used) continue;
        try {
          start(
            {
              projectId: p.id,
              version,
              revision: w.revision,
              goal: "Consulte a fonte selecionada. Confira este registro da obra e proponha somente ações comprovadas, respeitando as permissões agendadas.",
              refs: [ref],
              key,
              consent: true,
            },
            "",
            true,
          );
          return;
        } catch {
          /* unavailable records stay in the inbox */
        }
      }
    }
  }
  app.addHook("onResponse", async (req, reply) => {
    if (
      reply.statusCode >= 400 ||
      req.routeOptions.url === "/api/agent/simulate" ||
      !available() ||
      !["POST", "PUT", "PATCH"].includes(req.method)
    )
      return;
    for (const p of db.read().projects) if (store.settings(p.id).binding) settings(p);
  });
  app.addHook("onClose", async () => {
    closed = true;
    for (const job of active.values()) job.controller.abort();
    await Promise.allSettled([...active.values()].map((j) => j.done));
  });
  return { tick, selections };
}
