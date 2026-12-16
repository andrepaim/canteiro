import { expect } from "@playwright/test";
import { test, ui } from "./demo.ts";

test("All six local assistant shortcuts return sourced answers and navigate", async ({ demo: page }) => {
  const { click, main } = ui(page);
  const titles = new Set<string>();
  for (const question of [
    "O que vence até sexta?",
    "Quanto a empresa adiantou?",
    "Quanto falta gastar e receber?",
    "Como fica o caixa em 30 dias?",
    "O que merece atenção?",
    "Qual o avanço?",
  ]) {
    await click("Assistente");
    await click(question);
    const result = main.locator(".ai-result");
    await expect(result.locator("li").first()).toBeVisible();
    titles.add((await result.locator("h2").textContent()) ?? "");
    await click("Consultar registros");
    await expect(page).not.toHaveURL(/assistant$/);
    await expect(main.locator("h1").first()).toBeVisible();
  }
  expect(titles.size).toBe(6);
});

test("Manual Saldo rejects bad data, de-duplicates and remembers an imported ID", async ({ demo: page }) => {
  const { dialog, click, main } = ui(page);
  await page.locator(".sidebar").getByText("Caixa de entrada").click();
  const input = dialog.getByLabel("Extrato em reais");
  const line = `qa100;${new Date(Date.now() - 86400000).toISOString().slice(0, 10)};-59,99;Teste;Frete da visita`;
  await click("Importar");
  await dialog.getByLabel("Origem").selectOption("Extrato");
  await input.fill("sem data");
  await click("Ver prévia");
  await expect(dialog.getByRole("alert")).toContainText("Linha 1 inválida");
  await input.fill(`${line}\n${line}`);
  await click("Ver prévia");
  await click("Limpar seleção");
  await expect(dialog.getByRole("button", { name: "Importar seleção (0)" })).toBeDisabled();
  await click("Selecionar disponíveis");
  await click("Importar seleção (1)");
  await expect(dialog).toBeHidden();
  await expect(main.getByRole("article").filter({ hasText: "Frete da visita" })).toHaveCount(1);
  await click("Importar");
  await dialog.getByLabel("Origem").selectOption("Extrato");
  await input.fill(line);
  await click("Ver prévia");
  await expect(dialog.getByRole("button", { name: "Importar seleção (0)" })).toBeDisabled();
});

test("A private field report can be previewed, edited, imported and refused", async ({ demo: page }) => {
  const { dialog, click, main } = ui(page);
  await page.locator(".sidebar").getByText("Caixa de entrada").click();
  await click("Importar");
  await dialog.getByLabel("Origem").selectOption("Campo");
  await dialog.getByLabel("Responsável").fill("Equipe testes");
  await dialog.getByRole("textbox", { name: "Relato" }).fill("Piso do hall incompleto");
  await click("Ver prévia");
  await click("Voltar");
  await dialog.getByRole("textbox", { name: "Relato" }).fill("Precisamos cotar a soleira do hall");
  await click("Ver prévia");
  await click("Importar seleção (1)");
  await expect(dialog).toBeHidden();
  await main
    .getByRole("article")
    .filter({ hasText: /soleira do hall/ })
    .getByText("Revisar")
    .click();
  await click("Recusar");
  await expect(dialog).toBeHidden();
  await main.getByRole("button", { name: "Histórico" }).click();
  await expect(main.getByRole("article").filter({ hasText: /soleira do hall/ })).toContainText("Recusada");
});
