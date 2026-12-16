import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";

type Options = { demo: true } | { dir: string; password: string; env?: NodeJS.ProcessEnv; preload?: string };

// Each scenario gets an OS-assigned loopback port. Never inherit developer or CI credentials.
export async function startServer(options: Options) {
  const demo = "demo" in options;
  const args = demo || !options.preload ? [] : ["--import", options.preload];
  args.push("src/server/start.ts");
  if (demo) args.push("--demo");
  const env = demo ? {} : { ...options.env, CANTEIRO_DATA: options.dir, CANTEIRO_PASSWORD: options.password };
  const proc = spawn(process.execPath, args, {
    env: { ...env, PORT: "0" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const exited = once(proc, "exit");
  const stop = async () => {
    if (proc.exitCode === null && !proc.signalCode) proc.kill("SIGTERM");
    await exited;
  };
  for await (const line of createInterface({ input: proc.stdout })) {
    const match = line.match(/http:\/\/127\.0\.0\.1:\d+/);
    if (match) return { url: match[0], stop };
  }
  await exited;
  throw Error("Falha na inicialização");
}
