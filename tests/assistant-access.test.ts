import { expect, it } from "vitest";
import { allowsProjection, permittedSections } from "../src/operator/computationAccess.ts";

it("projects only selected secondary projects with complete manual authority", () => {
  for (let state = 0; state < 16; state++)
    expect(allowsProjection(!!(state & 1), !!(state & 2), !!(state & 4), !!(state & 8))).toBe(state === 12);
});
it("requires every prerequisite for each independent section", () => {
  const sections = { tasks: ["tasks"], accounts: ["finance", "bills"] };
  expect(permittedSections(sections, () => true)).toEqual(["tasks", "accounts"]);
  expect(permittedSections(sections, (key) => key === "tasks" || key === "finance")).toEqual(["tasks"]);
  expect(permittedSections(sections, (key) => key === "bills")).toEqual([]);
  expect(permittedSections(sections, (key) => key !== "tasks")).toEqual(["accounts"]);
});
