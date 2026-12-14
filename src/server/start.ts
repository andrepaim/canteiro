import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { buildApp } from "./app.ts";

process.umask(0o077);
const demo = process.argv.includes("--demo");
const dist = resolve("dist");
if (!existsSync(join(dist, "index.html"))) throw Error("Rode npm run build antes de iniciar o Canteiro.");
const folder = resolve(process.env.CANTEIRO_DATA ?? join(homedir(), ".canteiro"));
if (!demo) mkdirSync(folder, { recursive: true, mode: 0o700 });
const origin = demo ? undefined : process.env.CANTEIRO_ORIGIN;
if (origin && (!origin.startsWith("https://") || new URL(origin).origin !== origin || !process.env.CANTEIRO_PASSWORD))
  throw Error("Para acesso externo configure a origem HTTPS sem caminho e CANTEIRO_PASSWORD.");
const password = process.env.CANTEIRO_PASSWORD || randomBytes(18).toString("base64url");
const app = await buildApp({ file: demo ? ":memory:" : join(folder, "canteiro.sqlite"), demo, password, origin, dist });
const url = await app.listen({ host: "127.0.0.1", port: Number(process.env.PORT ?? (demo ? 4331 : 4330)) });
console.log("Canteiro · " + (origin || url));
if (demo) console.log("Demonstração local com dados fictícios. Ao sair, os dados serão descartados.");
else if (!process.env.CANTEIRO_PASSWORD) console.log("Senha local desta execução (mantenha em sigilo) · " + password);
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, async () => {
    await app.close();
  });
