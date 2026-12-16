import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Execution, type Report, type Session, session } from "./evidence.ts";

const dir = process.env.SPEC_EVIDENCE_DIR || "reports/specs";
export const ticket = join(dir, "session.json");
export const job = process.env.GITHUB_RUN_ID
  ? [process.env.GITHUB_RUN_ID, process.env.GITHUB_RUN_ATTEMPT, process.env.GITHUB_JOB, process.env.GITHUB_SHA].join(
      "/",
    )
  : "local";

export function start() {
  mkdirSync(dir, { recursive: true });
  const run: Session = { nonce: randomUUID(), job, started: Date.now() };
  writeFileSync(ticket, JSON.stringify(run));
}
export function current(): Session {
  try {
    return session.parse(JSON.parse(readFileSync(ticket, "utf8")));
  } catch {
    throw Error("Start with npm run specs:evidence -- --start before running either suite.");
  }
}

export function read(runner: Report["runner"]): unknown {
  try {
    return JSON.parse(readFileSync(join(dir, `${runner}.json`), "utf8"));
  } catch {
    throw Error(`Missing or invalid ${runner} report. Run the suite with its evidence reporter.`);
  }
}
export function write(run: Session, runner: Report["runner"], passed: boolean, results: Execution[]) {
  const report: Report = { runner, nonce: run.nonce, passed, finished: Date.now(), results };
  writeFileSync(join(dir, `${runner}.json`), JSON.stringify(report));
}
