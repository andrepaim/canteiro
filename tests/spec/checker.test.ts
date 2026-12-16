import { expect, it } from "vitest";
import { type Inventory, inspectSource } from "../../scripts/inventory.ts";
import { check } from "../../scripts/spec-check.ts";
import { documents } from "../../scripts/spec-docs.ts";
import type { Workflow } from "../../spec/schema.ts";

function example() {
  const source = "src/domain/types.ts";
  const live: Inventory = {
    routes: ["POST /api/contracts/:id/apply"],
    capabilities: [
      {
        key: "contract.accept",
        page: "budget",
        command: "finance.approve",
        level: "human",
        label: "Confirmar",
        requires: [],
        fields: [],
      },
    ],
    pages: ["budget"],
    commands: ["finance.approve"],
    symbols: new Set([source + "#Project"]),
  };
  const catalog = {
    project: { source: source + "#Project", identity: "id", boundary: "owner data", parents: [] as string[] },
  };
  const workflow: Workflow = {
    id: "sample",
    title: "Sample",
    entities: ["project"],
    states: ["ready", "saved"],
    initial: "ready",
    terminals: ["saved"],
    transitions: [
      {
        id: "save",
        from: "ready",
        to: "saved",
        actor: "owner",
        authorizer: "owner",
        trigger: "manual",
        event: "Apply",
        capabilities: ["contract.accept"],
        routes: [...live.routes],
        handler: "src/operator/contractRoutes.ts",
        guard: "Valid preview",
        outcome: "New receipt",
        failure: "Preserve previous data",
        effects: ["workspace"],
        ui: "Review draft",
      },
    ],
    requirements: [
      {
        id: "SAM-001",
        rule: "Owner only",
        transitions: ["save"],
        success: ["apply"],
        rejection: ["refuse"],
        browser: ["ui"],
      },
    ],
    cases: {
      apply: ["tests/spec/checker.test.ts", "example approval"],
      refuse: ["tests/spec/checker.test.ts", "example refusal"],
      ui: ["e2e/finance.spec.ts", "example approval in browser"],
    },
  };
  return { live, workflow, catalog, validate: () => check([workflow], live, catalog) };
}

it("connects capabilities to actual commands and pages, and produces deterministic documentation", () => {
  const { live, workflow, catalog, validate } = example();
  const { mapping, gaps } = validate();
  expect(gaps).toEqual([]);
  expect(mapping.commands.get("finance.approve")).toEqual(["sample/save"]);
  const build = () => documents([workflow], live, catalog, mapping, gaps);
  expect(build().get("index.md")).toContain("sample.md#edge-save");
  expect(build().get("sample.md")).toContain("s0 --> s1 : save");
  expect(build()).toEqual(build());
});

it.each([
  [
    "duplicate transition",
    "transition duplicate",
    ({ workflow }) => workflow.transitions.push(workflow.transitions[0]),
  ],
  ["duplicate ID", "requirement duplicate", ({ workflow }) => workflow.requirements.push(workflow.requirements[0])],
  ["orphan node", "unreachable", ({ workflow }) => workflow.states.push("orphan")],
  ["missing terminal", "dead end", ({ workflow }) => (workflow.terminals = [])],
  ["terminal exit", "terminal has outgoing", ({ workflow }) => workflow.terminals.push("ready")],
  ["unknown destination", "unknown state", ({ workflow }) => (workflow.transitions[0].to = "lost")],
  ["missing binding", "unknown transition", ({ workflow }) => (workflow.requirements[0].transitions = ["bad"])],
  ["unknown entity", "unknown entity", ({ workflow }) => (workflow.entities = ["other"])],
  ["missing declaration", "unknown source", ({ live }) => live.symbols.clear()],
  ["missing parent", "unknown relationship", ({ catalog }) => (catalog.project.parents = ["unknown"])],
  ["unknown read", "unknown prerequisite", ({ live }) => (live.capabilities[0].requires = ["budget.read"])],
  [
    "cyclic read",
    "Cyclic",
    ({ live }) => {
      const cap = live.capabilities[0];
      cap.level = "read";
      cap.requires = [cap.key];
    },
  ],
  ["new command", "Unmapped commands", ({ live }) => live.commands.push("finance.unclassified")],
  ["new route under a known prefix", "Unmapped routes", ({ live }) => live.routes.push("GET /api/contracts/new")],
  ["new page", "Unmapped pages", ({ live }) => live.pages.push("summary")],
  ["unknown grant", "unknown capability", ({ workflow }) => (workflow.transitions[0].capabilities = ["bad"])],
  ["unauthorized handoff", "forbidden operator", ({ workflow }) => (workflow.transitions[0].actor = "operator")],
  ["owner-only endpoint", "owner decision", ({ workflow }) => (workflow.transitions[0].actor = "system")],
  ["unclassified side effect", "external effect", ({ workflow }) => (workflow.transitions[0].effects = ["external"])],
  ["missing rejection", "rejection", ({ workflow }) => (workflow.requirements[0].rejection = [])],
  ["invalid case", "undeclared case", ({ workflow }) => (workflow.requirements[0].success = ["missing"])],
  ["missing file", "missing test file", ({ workflow }) => (workflow.cases.apply[0] = "tests/../example.test.ts")],
  ["missing browser", "browser", ({ workflow }) => (workflow.requirements[0].browser = [])],
  ["browser reused as unit", "browser binding", ({ workflow }) => (workflow.requirements[0].success = ["ui"])],
  ["wrong runner", "browser binding", ({ workflow }) => (workflow.requirements[0].browser = ["apply"])],
] satisfies [string, string, (data: ReturnType<typeof example>) => void][])("reports %s", (_, reason, breakIt) => {
  const data = example();
  breakIt(data);
  expect(data.validate).toThrow(reason);
});

it("finds literal dispatch cases across files and ignores unrelated selectors and comments", () => {
  const { live } = example();
  inspectSource(
    "src/example.ts",
    `
  // if (type === "ignore.comment") return;
  if ("another.operation" === type) run();
  switch(type){case "plan.new": break;}
  if (reply.type === "reply.example") return;
 `,
    live,
  );
  expect(live.commands).toEqual(["finance.approve", "another.operation", "plan.new"]);
  expect(() => inspectSource("src/ui/Test.ts", 'import "../../spec/index.ts"', live)).toThrow("independent");
});
