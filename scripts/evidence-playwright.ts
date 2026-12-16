import { relative } from "node:path";
import type { FullResult, Reporter, TestCase, TestResult } from "@playwright/test/reporter";
import { type Execution, record } from "./evidence.ts";
import { current, write } from "./evidence-io.ts";

export default class EvidenceReporter implements Reporter {
  private run = current();
  private results: Execution[] = [];
  onTestEnd(test: TestCase, result: TestResult) {
    const project = test.parent.project()?.name ?? "";
    const file = relative(process.cwd(), test.location.file).replaceAll("\\", "/");
    const status =
      result.status === "passed" && test.expectedStatus === "passed"
        ? "passed"
        : result.status === "skipped"
          ? "skipped"
          : "failed";
    this.results.push(record(this.run, project, file, test.title, status));
  }
  onEnd(result: FullResult) {
    write(this.run, "playwright", result.status === "passed", this.results);
  }
}
