import { execFile } from "node:child_process";
import { accepted, type Outcome, refused } from "../core/outcome.ts";

/** How a program that ran to the end finished: its exit code and everything it printed. */
export type Answer = { readonly exitCode: number; readonly stdout: string; readonly stderr: string };

/**
 * Why a program gave no answer: it is not installed, or it did not run to the end because it could not start, took
 * longer than it was given, or printed more than is kept.
 */
export type Unanswered = "not-installed" | "no-answer";

/** Runs a source tool with the given arguments. A connector reads sources only through one. */
export type Run = (args: readonly string[]) => Promise<Outcome<Answer, Unanswered>>;

/**
 * Runs `binary`, a path or the name of a program on the PATH such as `saldo` or `wacli`, directly and without a shell,
 * so every argument reaches it exactly as given. A program still running after `timeoutMs` is stopped.
 */
export function runner(binary: string, options: { readonly timeoutMs?: number } = {}): Run {
  const { timeoutMs = 120_000 } = options;
  return (args) =>
    new Promise((resolve) => {
      execFile(binary, args, { timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
        const code = error === null ? 0 : error.code;
        resolve(
          typeof code === "number"
            ? accepted({ exitCode: code, stdout, stderr })
            : refused(code === "ENOENT" ? "not-installed" : "no-answer"),
        );
      });
    });
}
