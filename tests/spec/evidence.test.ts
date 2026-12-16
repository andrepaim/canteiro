import { expect, it } from "vitest";
import { type Report, record, type Session, verify } from "../../scripts/evidence.ts";
import type { Workflow } from "../../spec/schema.ts";

function fixture() {
  const run: Session = { nonce: "58c947e7-356c-46a1-847d-d18bf4bae455", started: 100, job: "job-one" };
  const rule = {
    id: "TST-001",
    rule: "Refuse stale approval",
    transitions: ["apply"],
    success: ["fresh"],
    rejection: ["stale"],
    browser: ["review", "receipt"],
  };
  const workflow: Workflow = {
    id: "checkout",
    title: "Checkout",
    entities: ["cart"],
    states: ["pending", "applied"],
    initial: "pending",
    terminals: ["applied"],
    transitions: [],
    requirements: [rule, { ...rule, id: "TST-002" }],
    cases: {
      fresh: ["tests/app.test.ts", "approve version 1"],
      stale: ["tests/app.test.ts", "approve version 2"],
      review: ["e2e/audit/session.spec.ts", "review"],
      receipt: ["e2e/receipt.spec.ts", "receipt"],
    },
  };
  const reports: Record<Report["runner"], Report> = {
    vitest: {
      runner: "vitest",
      nonce: run.nonce,
      finished: 110,
      passed: true,
      results: [
        record(run, "vitest", ...workflow.cases.fresh, "passed"),
        record(run, "vitest", ...workflow.cases.stale, "passed"),
      ],
    },
    playwright: {
      runner: "playwright",
      nonce: run.nonce,
      finished: 120,
      passed: true,
      results: [
        record(run, "audit", ...workflow.cases.review, "passed"),
        record(run, "app", ...workflow.cases.receipt, "passed"),
      ],
    },
  };
  const check = (job = run.job, now = 121) => verify([workflow], run, reports, job, now);
  return { check, workflow, run, reports };
}

it("counts a case shared across requirements only once and redacts paths and titles", () => {
  const { check, reports } = fixture();
  expect(check()).toEqual({ requirements: 2, cases: 4 });
  expect(JSON.stringify(reports)).not.toMatch(/approve|session.spec|receipt/);
});
it.each(["failed", "skipped", "repeated"] as const)(
  "rejects a required %s result even when the runner succeeds",
  (status) => {
    const { check, reports } = fixture();
    reports.vitest.results[1].status = status;
    expect(() => check()).toThrow(`checkout/TST-001/stale in tests/app.test.ts (vitest) was ${status}`);
  },
);
it("refuses retries, duplicates, and coverage of only one parameterized instance", () => {
  const { check, reports } = fixture();
  reports.vitest.results[1] = reports.vitest.results[0];
  expect(() => check()).toThrow(/fresh .*repeated/);
  expect(() => check()).toThrow(/stale .*missing/);
});
it("rejects a title substring, the right title from a different file, and the wrong browser project", () => {
  const { check, reports, run, workflow } = fixture();
  reports.playwright.results[0] = record(run, "app", ...workflow.cases.review, "passed");
  reports.vitest.results[0] = record(run, "vitest", "tests/other.test.ts", "approve version 1", "passed");
  reports.vitest.results[1] = record(run, "vitest", "tests/app.test.ts", "approve version 2 TST-001", "passed");
  expect(() => check()).toThrow(/review .*missing/);
  expect(() => check()).toThrow(/fresh .*missing/);
  expect(() => check()).toThrow(/stale .*missing/);
});
it("requires an executed browser case for the browser slot and checks source scope", () => {
  const { check, workflow } = fixture();
  workflow.cases.review = workflow.cases.stale;
  workflow.cases.fresh = ["tests/../secrets.test.ts", "approve version 1"];
  expect(() => check()).toThrow(/review has invalid source/);
  expect(() => check()).toThrow(/fresh has invalid source/);
  delete workflow.cases.review;
  expect(() => check()).toThrow(/review is undeclared/);
});
it("rejects reports from other sessions, CI jobs and stale or impossible clocks", () => {
  const { run, check, reports } = fixture();
  expect(() => check("other-job")).toThrow(/Stale/);
  expect(() => check(run.job, run.started - 1)).toThrow(/Stale/);
  expect(() => check(run.job, run.started + 31 * 60_000)).toThrow(/Stale/);
  reports.playwright.finished = run.started - 1;
  expect(() => check()).toThrow(/Stale/);
  reports.playwright.finished = 122;
  expect(() => check()).toThrow(/Stale/);
  reports.playwright.finished = 119;
  reports.playwright.nonce = "732da5b7-4c36-4730-88c7-76019b0b63f4";
  expect(() => check()).toThrow(/Stale/);
});
it("rejects missing, malformed, swapped and failed reports", () => {
  const { check, reports, workflow, run } = fixture();
  expect(() => verify([workflow], run, { ...reports, vitest: undefined }, run.job, 121)).toThrow(/invalid vitest/);
  reports.vitest.passed = false;
  expect(() => check()).toThrow(/did not finish/);
  reports.vitest.runner = "playwright";
  expect(() => check()).toThrow(/mismatched/);
  reports.vitest.results[0].id = "raw title that must stay private";
  expect(() => check()).toThrow("Missing or invalid vitest evidence. Run the suite with its reporter.");
});
