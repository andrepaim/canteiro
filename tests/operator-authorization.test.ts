import { expect, it } from "vitest";
import { canCommit, canDelegate, effectFamily, freshEvidence } from "../src/operator/authorization.ts";
import type { Decision } from "../src/operator/types.ts";

it("requires every item to qualify independently before delegated execution", () => {
  const auto: Decision = { decision: "auto", reason: "ok", amount: 0 };
  expect(canDelegate(false, false, [auto])).toBe(true);
  expect(canDelegate(false, false, [])).toBe(false);
  expect(canDelegate(true, false, [auto])).toBe(false);
  expect(canDelegate(false, true, [auto])).toBe(false);
  for (const decision of ["review", "deny"] as const) {
    expect(canDelegate(false, false, [auto, { ...auto, decision }])).toBe(false);
    expect(canDelegate(false, false, [{ ...auto, decision }, auto])).toBe(false);
  }
});
it("requires the original preview, consent to any visible changes and unused evidence", () => {
  expect(canCommit("a", "a", false, false, false)).toBe(true);
  expect(canCommit("a", "a", true, true, false)).toBe(true);
  expect(canCommit("a", "a", true, false, false)).toBe(false);
  expect(canCommit("a", "b", true, true, false)).toBe(false);
  expect(canCommit("a", "a", false, true, true)).toBe(false);
});

it("shares an evidence key across equivalent actions and rejects repeats within and across commits", () => {
  expect(freshEvidence(false, false)).toBe(true);
  expect(freshEvidence(true, false)).toBe(false);
  expect(freshEvidence(false, true)).toBe(false);
  for (const [key, ...actions] of [
    ["delivery", "delivery.full", "delivery.partial"],
    ["reconcile", "reconcile.in", "reconcile.out", "reconcile.split"],
    ["contract", "plan.draft", "contract.draft"],
    ["diary", "diary.attach", "diary.private"],
    ["followup", "followup.create", "reminder.create"],
    ["invoice.link", "invoice.link"],
  ])
    for (const action of actions) expect(effectFamily(action)).toBe(key);
});
