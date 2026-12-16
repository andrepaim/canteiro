import { readFileSync, writeFileSync } from "node:fs";
import { inventory } from "./inventory.ts";

const { routes, capabilities } = await inventory();

const lines = [
  "# Operator registry",
  "",
  "Generated with `npm run inventory`. Edit the [registry](../src/operator/registry.ts) and the route declarations, then regenerate this file. CI checks the result against a fresh in-memory server.",
  "",
  "## Permission ceilings",
  "",
  "All optional grants start disabled. The table gives the highest permitted level for each capability. See the [conditions](operator-permissions.md) and [owner guide](operador.md). A blank command indicates a query, specialized handler or handoff. The model can only request typed lookups, calculations and proposals.",
  "",
  "For calculations with named sections, enable at least one section. Each section requires all of its listed reads. The assistant is available by default. Pi calculations still require explicit grants.",
  "",
  "| Key | Screen | Action | Ceiling | Owner command | Required reads | Available settings |",
  "| --- | --- | --- | --- | --- | --- | --- |",
];
const code = (s: string) => (s ? "`" + s + "`" : "");
for (const c of capabilities) {
  lines.push(
    "| " +
      [
        code(c.key),
        c.page,
        c.label,
        c.level,
        code(c.command ?? ""),
        [
          ...c.requires.map(code),
          ...Object.entries(c.calculation?.sections ?? {}).map(
            ([name, keys]) => name + " (" + keys.map(code).join(" + ") + ")",
          ),
        ].join(", "),
        c.fields.join(", "),
      ].join(" | ") +
      " |",
  );
}

const groups: [RegExp, string][] = [
  [/^\/auth\/|^\/api\/(login|logout|session)$/, "Session or account holder"],
  [/^\/api\/client\//, "Client link holder"],
  [/^\/api\/(share|files\/|workspace)/, "Owner workspace, file or link management"],
  [/^\/api\/command$/, "Owner command dispatcher"],
  [/^\/api\/contracts(\/|$)/, "Owner contract wizard"],
  [/^\/api\/agent\/(permissions|simulate|settings)/, "Owner permission controls"],
  [/^\/api\/agent(\/|$)/, "Owner request and review"],
  [
    /^\/api\/ai\/(wa\/|whatsapp\/|chatgpt\/|saldo\/|model|settings|options|directory|chats)/,
    "Owner connector or provider controls",
  ],
  [
    /^\/api\/ai\/(collect|read|transcribe|attachment|analyze|file|extract|insights|enquiry)/,
    "Owner intake and analysis",
  ],
];
lines.push(
  "",
  "## HTTP entry points",
  "",
  "These routes are separate from the model tools. GET entries include the corresponding HEAD route when available.",
  "",
  "| Route | Access path |",
  "| --- | --- |",
);
for (const route of routes.sort()) {
  const group = groups.find(([pattern]) => pattern.test(route.split(" ")[1]));
  if (!group) throw Error("Classify the new route " + route);
  lines.push("| " + code(route) + " | " + group[1] + " |");
}
const report = lines.join("\n") + "\n";
const file = "docs/operator-registry.md";
if (process.argv.includes("--check")) {
  if (readFileSync(file, "utf8") !== report) throw Error("Review the registry and run npm run inventory.");
} else writeFileSync(file, report);
console.log(capabilities.length + " capabilities and " + routes.length + " HTTP entry points");
