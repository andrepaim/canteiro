import { createHash } from "node:crypto";
import { z } from "zod";
import type { Workflow } from "../spec/schema.ts";

// Only a salted identifier and the outcome leave each test runner. In
// particular a parameterized test name can contain part of its fixture.
export const session = z.strictObject({
  nonce: z.uuid(),
  job: z.string().min(1),
  started: z.int().nonnegative(),
});
export type Session = z.infer<typeof session>;
const execution = z.strictObject({
  id: z.string().regex(/^[a-f0-9]{64}$/),
  status: z.enum(["passed", "failed", "skipped", "repeated"]),
});
export type Execution = z.infer<typeof execution>;
const report = z.strictObject({
  nonce: z.uuid(),
  runner: z.enum(["vitest", "playwright"]),
  passed: z.boolean(),
  finished: z.int().nonnegative(),
  results: z.array(execution),
});
export type Report = z.infer<typeof report>;

export function record(
  run: Session,
  project: string,
  file: string,
  title: string,
  status: Execution["status"],
): Execution {
  const id = createHash("sha256")
    .update(JSON.stringify([run.nonce, project, file, title]))
    .digest("hex");
  return { id, status };
}

export function verify(
  workflows: Workflow[],
  run: Session,
  reports: Record<Report["runner"], unknown>,
  job: string,
  now: number,
) {
  // The workflow job itself has a 30 minute timeout. A local run also
  // requires a fresh --start and is consumed once verification succeeds.
  if (run.job !== job || run.started > now || now - run.started > 30 * 60_000)
    throw Error("Stale evidence session. Start a fresh validation run.");
  const issues: string[] = [];
  const observed = new Map<string, Execution["status"]>();
  for (const runner of ["vitest", "playwright"] as const) {
    const parsed = report.safeParse(reports[runner]);
    if (!parsed.success) throw Error(`Missing or invalid ${runner} evidence. Run the suite with its reporter.`);
    const value = parsed.data;
    if (value.nonce !== run.nonce || value.runner !== runner || value.finished < run.started || value.finished > now)
      throw Error(`Stale or mismatched ${runner} evidence. Run both suites in this session.`);
    if (!value.passed) issues.push(`${runner} did not finish successfully`);
    for (const result of value.results) {
      const key = `${runner}/${result.id}`;
      observed.set(key, observed.has(key) ? "repeated" : result.status);
    }
  }

  const matched = new Set<string>();
  let requirements = 0;
  for (const workflow of workflows) {
    for (const rule of workflow.requirements) {
      requirements++;
      for (const name of [...new Set([...rule.success, ...rule.rejection, ...rule.browser])]) {
        const location = `${workflow.id}/${rule.id}/${name}`;
        const ref = Object.hasOwn(workflow.cases, name) && workflow.cases[name];
        if (!ref) {
          issues.push(`${location} is undeclared`);
          continue;
        }
        const [file, title] = ref;
        const browser = file.startsWith("e2e/");
        if (
          !/^(tests\/.+\.test|e2e\/.+\.spec)\.ts$/.test(file) ||
          file.split("/").includes("..") ||
          browser !== rule.browser.includes(name)
        ) {
          issues.push(`${location} has invalid source ${file}`);
          continue;
        }
        const project = browser ? (file.startsWith("e2e/audit/") ? "audit" : "app") : "vitest";
        const runner = browser ? "playwright" : "vitest";
        const key = `${runner}/${record(run, project, file, title, "passed").id}`;
        const status = observed.get(key);
        if (status !== "passed") {
          issues.push(
            `${location} in ${file} (${project}) was ${status ?? "missing"}. Check the exact leaf title and run it once.`,
          );
        } else matched.add(key);
      }
    }
  }
  if (!requirements || !matched.size) issues.push("No specification evidence verified");
  if (issues.length) throw Error(issues.join("\n"));
  return { requirements, cases: matched.size };
}
