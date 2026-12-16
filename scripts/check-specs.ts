import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { catalog } from "../spec/catalog.ts";
import { enforceComplete, workflows } from "../spec/index.ts";
import { inventory } from "./inventory.ts";
import { check } from "./spec-check.ts";
import { documents } from "./spec-docs.ts";

async function main() {
  const write = process.argv[2] === "--write";
  const live = await inventory();
  const { mapping, gaps } = check(workflows, live, catalog, enforceComplete);
  const files = documents(workflows, live, catalog, mapping, gaps);
  const dir = "docs/specs/";
  if (write) mkdirSync(dir, { recursive: true });
  const stale: string[] = [];
  for (const [file, expected] of files) {
    if (write) writeFileSync(dir + file, expected);
    else if (!existsSync(dir + file) || readFileSync(dir + file, "utf8") !== expected) stale.push(file);
  }
  if (existsSync(dir))
    for (const name of readdirSync(dir)) if (name.endsWith(".md") && !files.has(name)) stale.push(name + " (orphan)");
  if (stale.length)
    throw Error("Review changed specs, remove orphan reports and run npm run specs:write\n" + stale.join("\n"));
  const total = (key: "requirements" | "transitions") => workflows.reduce((n, w) => n + w[key].length, 0);
  console.log(
    `${workflows.length} workflows, ${total("transitions")} transitions, ${total("requirements")} rules, ${gaps.length} unmapped surfaces`,
  );
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
