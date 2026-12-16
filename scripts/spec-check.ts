import { existsSync } from "node:fs";
import type { Entity } from "../spec/catalog.ts";
import { type Workflow, workflowSchema } from "../spec/schema.ts";
import type { Inventory } from "./inventory.ts";

export type Mapping = {
  capabilities: Map<string, string[]>;
  routes: Map<string, string[]>;
  pages: Map<string, string[]>;
  commands: Map<string, string[]>;
};

function bind(entries: Map<string, string[]>, name: string, target: string) {
  const links = entries.get(name) ?? [];
  if (!links.includes(target)) links.push(target);
  entries.set(name, links);
}

export function check(workflows: Workflow[], inventory: Inventory, entities: Record<string, Entity>) {
  const errors: string[] = [];
  const mapping: Mapping = { capabilities: new Map(), routes: new Map(), pages: new Map(), commands: new Map() };
  function unique(context: string, values: string[]) {
    const seen = new Set<string>();
    for (const value of values) {
      if (seen.has(value)) errors.push(`${context} duplicate ${value}`);
      seen.add(value);
    }
  }
  function requireRef(ok: boolean, context: string, name: string) {
    if (!ok) errors.push(`${context} unknown ${name}`);
  }
  const caps = new Map(inventory.capabilities.map((c) => [c.key, c]));
  const references = {
    capabilities: [...caps.keys()],
    routes: inventory.routes,
    commands: inventory.commands,
    pages: inventory.pages,
  };
  unique(
    "registry",
    inventory.capabilities.map((c) => c.key),
  );
  unique("routes", inventory.routes);
  unique("pages", inventory.pages);
  function prerequisites(cap: Inventory["capabilities"][number]) {
    const sections = cap.calculation?.sections ?? {};
    for (const [name, keys] of Object.entries(sections))
      if (!keys.length) errors.push(cap.key + " empty section " + name);
    return [...cap.requires, ...Object.values(sections).flat()];
  }
  for (const cap of inventory.capabilities) {
    requireRef(inventory.pages.includes(cap.page), cap.key, "page " + cap.page);
    if (cap.command) requireRef(inventory.commands.includes(cap.command), cap.key, "command " + cap.command);
    for (const key of prerequisites(cap))
      requireRef(caps.get(key)?.level === "read", cap.key, "prerequisite read " + key);
  }
  // A prerequisite cycle would prevent evaluating permissions at all.
  const checked = new Set<string>();
  function visit(key: string, stack: string[]) {
    if (checked.has(key)) return;
    if (stack.includes(key)) {
      errors.push("Cyclic read prerequisites " + [...stack, key].join(" → "));
      return;
    }
    const cap = caps.get(key);
    if (cap) for (const next of prerequisites(cap)) visit(next, [...stack, key]);
    checked.add(key);
  }
  for (const key of caps.keys()) visit(key, []);
  for (const [id, entity] of Object.entries(entities)) {
    requireRef(inventory.symbols.has(entity.source), id, "source " + entity.source);
    if (!entity.identity.trim() || !entity.boundary.trim()) errors.push(id + " missing lifetime or identity");
    for (const parent of entity.parents) requireRef(Object.hasOwn(entities, parent), id, "relationship " + parent);
  }
  unique(
    "workflow",
    workflows.map((w) => w.id),
  );
  const ruleIds: string[] = [];
  for (const raw of workflows) {
    const parsed = workflowSchema.safeParse(raw);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) errors.push(`${raw.id} ${issue.path.join(".")} ${issue.message}`);
      continue;
    }
    const w = parsed.data;
    if (w.id === "index") errors.push("Reserved workflow id index");
    unique(w.id + " state", w.states);
    unique(
      w.id + " case location",
      Object.values(w.cases).map((v) => JSON.stringify(v)),
    );
    unique(w.id + " terminal", w.terminals);
    unique(
      w.id + " transition",
      w.transitions.map((t) => t.id),
    );
    for (const id of w.entities) requireRef(Object.hasOwn(entities, id), w.id, "entity " + id);
    for (const state of [w.initial, ...w.terminals]) requireRef(w.states.includes(state), w.id, "state " + state);
    const reachable = new Set([w.initial]);
    for (const state of reachable) {
      for (const edge of w.transitions) if (edge.from === state) reachable.add(edge.to);
    }
    for (const state of w.states) {
      if (!reachable.has(state)) errors.push(w.id + " unreachable state " + state);
      const outgoing = w.transitions.some((t) => t.from === state);
      if (!outgoing && !w.terminals.includes(state)) errors.push(w.id + " unintended dead end " + state);
      if (outgoing && w.terminals.includes(state)) errors.push(w.id + " terminal has outgoing events " + state);
    }
    for (const t of w.transitions) {
      const id = w.id + "/" + t.id;
      for (const state of [t.from, t.to]) requireRef(w.states.includes(state), id, "state " + state);
      requireRef(existsSync(t.handler), id, "handler " + t.handler);
      if (!w.requirements.some((r) => r.transitions.includes(t.id))) errors.push(id + " missing requirement");
      if (t.effects.includes("external") !== !!t.external)
        errors.push(id + " needs matching external effect and consent/retry description");
      unique(id + " effect", t.effects);
      unique(id + " route", t.routes);
      unique(id + " capability", t.capabilities);
      if (t.authorizer === "operator") errors.push(id + " cannot self-authorize");
      if (t.actor === "operator" && t.authorizer !== "owner") errors.push(id + " requires owner delegation");
      if (t.actor === "client" && (!t.routes.length || t.authorizer !== "client" || !t.effects.includes("client")))
        errors.push(id + " invalid client scope");
      for (const route of t.routes) {
        requireRef(inventory.routes.includes(route), id, "route " + route);
        if (route.includes(" /api/client/") !== (t.actor === "client"))
          errors.push(id + " route outside client boundary " + route);
        if (
          /^POST \/api\/contracts\/:id\/(apply|accept)$/.test(route) &&
          (t.actor !== "owner" || t.authorizer !== "owner")
        )
          errors.push(id + " requires an owner decision");
        bind(mapping.routes, route, id);
      }
      for (const key of t.capabilities) {
        const cap = caps.get(key);
        if (!cap) {
          errors.push(id + " unknown capability " + key);
          continue;
        }
        if (t.actor === "client" && key !== "portal.decide") errors.push(id + " unexpected client grant " + key);
        if (cap.level === "internal" && t.actor !== "system")
          errors.push(id + " internal action needs system actor " + key);
        if (cap.level === "human" && (t.trigger !== "manual" || !["owner", "client"].includes(t.actor)))
          errors.push(id + " human action needs manual decision " + key);
        if (t.actor === "operator" && (cap.level === "human" || cap.level === "internal"))
          errors.push(id + " forbidden operator capability " + key);
        if (key === "contract.apply" && t.actor === "operator" && t.effects.includes("workspace"))
          errors.push(id + " handoff cannot commit");
        bind(mapping.capabilities, key, id);
        bind(mapping.pages, cap.page, id);
        if (cap.command) bind(mapping.commands, cap.command, id);
      }
    }
    const used = new Set<string>();
    for (const r of w.requirements) {
      ruleIds.push(r.id);
      unique(r.id + " transition", r.transitions);
      for (const refs of [r.success, r.rejection, r.browser]) unique(r.id + " evidence", refs);
      for (const edge of r.transitions)
        requireRef(
          w.transitions.some((t) => t.id === edge),
          r.id,
          "transition " + edge,
        );
      for (const name of [...r.success, ...r.rejection, ...r.browser]) {
        used.add(name);
        if (!Object.hasOwn(w.cases, name)) {
          errors.push(r.id + " undeclared case " + name);
          continue;
        }
        const [path] = w.cases[name];
        if (
          path.startsWith("e2e/") !== r.browser.includes(name) ||
          (r.browser.includes(name) && (r.success.includes(name) || r.rejection.includes(name)))
        )
          errors.push(r.id + " wrong browser binding " + name);
        if (path.split("/").includes("..") || !existsSync(path)) errors.push(r.id + " missing test file " + path);
      }
    }
    for (const name of Object.keys(w.cases)) if (!used.has(name)) errors.push(w.id + " unreferenced case " + name);
  }
  unique("requirement", ruleIds);
  const gaps: string[] = [];
  for (const name of Object.keys(mapping) as (keyof Mapping)[]) {
    for (const key of references[name]) if (!mapping[name].has(key)) gaps.push(`${name} ${key}`);
  }
  errors.push(...gaps.map((g) => "Unmapped " + g));
  if (errors.length) throw Error(errors.join("\n"));
  return { mapping, gaps };
}
