import type { Reporter, TestModule, TestRunEndReason } from "vitest/node";
import { type Execution, record } from "./evidence.ts";
import { current, write } from "./evidence-io.ts";

export default class EvidenceReporter implements Reporter {
  private run = current();
  onTestRunEnd(modules: readonly TestModule[], errors: readonly unknown[], reason: TestRunEndReason) {
    const results: Execution[] = [];
    for (const module of modules) {
      for (const test of module.children.allTests()) {
        const state = test.result().state;
        const status =
          test.attempts().length > 1
            ? "repeated"
            : state === "passed" && !test.options.fails
              ? "passed"
              : state === "skipped"
                ? "skipped"
                : "failed";
        results.push(
          record(
            this.run,
            module.project.name || "vitest",
            module.relativeModuleId.replaceAll("\\", "/"),
            test.name,
            status,
          ),
        );
      }
    }
    write(this.run, "vitest", reason === "passed" && !errors.length, results);
  }
}
