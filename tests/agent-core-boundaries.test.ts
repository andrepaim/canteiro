import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

// Follow static imports, re-exports, and lazy page loads from the real entry
// points. A type-only DTO is fine. Executable code must stay on its side.
function dependencies(entries: string[]) {
  const seen = new Set<string>();
  function walk(file: string) {
    if (seen.has(file)) return;
    seen.add(file);
    if (!/\.tsx?$/.test(file)) return;
    const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest);
    function visit(node: ts.Node) {
      const spec =
        ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly
          ? node.moduleSpecifier
          : ts.isExportDeclaration(node) && !node.isTypeOnly
            ? node.moduleSpecifier
            : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
              ? node.arguments[0]
              : undefined;
      if (spec && ts.isStringLiteral(spec)) {
        if (spec.text.startsWith(".")) walk(join(dirname(file), spec.text));
        else seen.add(spec.text);
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  for (const entry of entries) walk(entry);
  return [...seen];
}

it("mantém o domínio e o navegador independentes de Pi, credenciais e serviços externos", () => {
  const core = dependencies([
    "src/domain/workspace.ts",
    "src/domain/portal.ts",
    "src/application/review.ts",
    "src/inbox/local.ts",
  ]);
  const ui = dependencies(["src/main.tsx"]);
  expect(core).toContain("src/inbox/model.ts");
  expect(core).toContain("src/application/assistant/queries.ts");
  expect(ui).toContain("src/application/assistant/queries.ts");
  expect(core.filter((file) => file.startsWith("src/operator/"))).toEqual([]);
  expect(ui).toContain("src/site/Report.tsx");
  const prohibited =
    /^(?:@earendil-works\/|openai$|@anthropic-ai\/|node:|better-sqlite3|src\/(?:server\/|agent\/|connections\/(?:private|plan|chatgpt)\.ts|intelligence\/(?:openai|analyze|live)\.ts))/;
  expect(core.filter((file) => prohibited.test(file) || file.startsWith("src/intelligence/"))).toEqual([]);
  expect(ui.filter((file) => prohibited.test(file))).toEqual([]);
});
