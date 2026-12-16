import { expect, it } from "vitest";
import { workflows } from "../../spec/workflows/operator.ts";
import type { RunStatus } from "../../src/agent/contracts.ts";
import { capabilities } from "../../src/operator/registry.ts";
import type { Draft } from "../../src/operator/types.ts";

type Disposition = "active" | "terminal";

// Exhaustive keys make an added or removed production status a type error
// until its meaning is reviewed. Setup states are separate from stored runs.
const requests: Record<Draft["status"], Disposition> = {
  running: "active",
  review: "active",
  answered: "terminal",
  applied: "terminal",
  discarded: "terminal",
  failed: "terminal",
  stale: "terminal",
  cancelled: "terminal",
};
const investigations: Record<RunStatus, Disposition> = {
  queued: "active",
  running: "active",
  ready: "active",
  needs_review: "active",
  imported: "terminal",
  cancelled: "terminal",
  stale: "terminal",
  failed: "terminal",
  expired: "terminal",
};

it("accounts for every persisted request and investigation state and its finality", () => {
  function assertStates(id: string, states: Record<string, Disposition>, setup: string[]) {
    const flow = workflows.find((w) => w.id === id);
    expect(new Set(flow?.states)).toEqual(new Set([...setup, ...Object.keys(states)]));
    expect(new Set(flow?.terminals)).toEqual(new Set(Object.keys(states).filter((s) => states[s] === "terminal")));
  }
  assertStates("operator", requests, ["idle"]);
  assertStates("investigations", investigations, ["disabled", "enabled"]);
});

it("binds each delegated capability to a distinct successful and refused policy exercise", () => {
  const flow = workflows.find((w) => w.id === "operator");
  const delegate = flow?.transitions.find((t) => t.id === "delegate");
  const policy = flow?.requirements.find((r) => r.transitions.includes("delegate"));
  const automatic = capabilities.filter((c) => c.level === "auto").map((c) => c.key);
  expect(new Set(delegate?.capabilities)).toEqual(new Set(automatic));
  for (const key of automatic) {
    const name = key.replaceAll(".", "-");
    expect(policy?.success).toContain(name);
    expect(policy?.rejection).toContain(name);
    expect(flow?.cases[name]).toEqual([
      "tests/operator-policy.test.ts",
      `decide ${key} com regra, prova, limite e revogação`,
    ]);
  }
});
