import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import ts from "typescript";
import { type Capability, capabilities } from "../src/operator/registry.ts";
import { buildApp } from "../src/server/app.ts";

export type Inventory = {
  routes: string[];
  capabilities: Capability[];
  commands: string[];
  pages: string[];
  symbols: Set<string>;
};

async function registeredRoutes() {
  const routes: string[] = [];
  const app = await buildApp({
    demo: true,
    file: ":memory:",
    password: "",
    onRoute(method, path) {
      routes.push(method + " " + path);
    },
  });
  try {
    await app.ready();
    return routes.sort();
  } finally {
    await app.close();
  }
}

// Use syntax nodes, not matches in comments, docs or the capability registry.
// Dispatchers use switch(type) or literal comparisons against the type argument.
export function inspectSource(file: string, source: string, inventory: Inventory) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest);
  const command = (node: ts.Node) => {
    if (ts.isStringLiteral(node) && /^[a-z]+\.[\w.]+$/.test(node.text)) inventory.commands.push(node.text);
  };
  const isType = (node: ts.Node) => ts.isIdentifier(node) && node.text === "type";
  function visit(node: ts.Node) {
    if (file === "src/server/storage.ts" && ts.isNoSubstitutionTemplateLiteral(node)) {
      for (const [, table] of node.text.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g))
        inventory.symbols.add(file + "#" + table);
    }
    if (ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)) {
      if (node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword))
        inventory.symbols.add(`${file}#${node.name.text}`);
    }
    if (ts.isSwitchStatement(node) && isType(node.expression)) {
      for (const clause of node.caseBlock.clauses) if (ts.isCaseClause(clause)) command(clause.expression);
    }
    if (
      ts.isBinaryExpression(node) &&
      [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken].includes(node.operatorToken.kind)
    ) {
      if (isType(node.left)) command(node.right);
      if (isType(node.right)) command(node.left);
    }
    if (
      file === "src/ui/Owner.tsx" &&
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "menu" &&
      node.initializer &&
      ts.isObjectLiteralExpression(node.initializer)
    ) {
      for (const item of node.initializer.properties) {
        if (!item.name || !(ts.isIdentifier(item.name) || ts.isStringLiteral(item.name)))
          throw Error("Owner menu needs explicit page keys");
        inventory.pages.push(item.name.text);
      }
    }
    const specifier =
      ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
        ? node.moduleSpecifier
        : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
          ? node.arguments[0]
          : undefined;
    if (
      specifier &&
      ts.isStringLiteral(specifier) &&
      specifier.text.startsWith(".") &&
      /^(spec|scripts)\//.test(join(dirname(file), specifier.text))
    )
      throw Error(`${file} must stay independent of development specifications`);
    ts.forEachChild(node, visit);
  }
  visit(tree);
}

export async function inventory(): Promise<Inventory> {
  const result: Inventory = {
    routes: await registeredRoutes(),
    capabilities,
    commands: [],
    pages: [],
    symbols: new Set(),
  };
  for (const path of readdirSync("src", { recursive: true }).sort()) {
    if (typeof path !== "string" || !/\.tsx?$/.test(path)) continue;
    const file = "src/" + path.replaceAll("\\", "/");
    inspectSource(file, readFileSync(file, "utf8"), result);
  }
  result.commands = [...new Set(result.commands)].sort();
  return result;
}
