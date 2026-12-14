import { expect, test } from "@playwright/test";

test("revisa uma providência do WhatsApp e prepara relato privado do dia", async ({ page }) => {
  const dialog = page.getByRole("dialog");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const menu = (name: string) =>
    page.getByRole("navigation", { name: "Navegação principal" }).getByRole("button", { name });
  await page.goto("/");
  await button("Minhas obras").click();
  await button("Nova obra").click();
  await dialog.getByLabel("Nome da obra").fill("Sala do ateliê");
  await dialog.getByLabel("Cliente").fill("Paula Exemplo");
  await button("Criar obra").click();
  await expect(dialog).toBeHidden();
  await menu("Caixa de entrada").click();
  await button("Importar").click();
  await dialog.getByLabel("Origem").selectOption("Conversa");
  await dialog.getByLabel("Remetente ou grupo").fill("Equipe do ateliê");
  await dialog.getByLabel("Mensagens, uma por linha").fill("Cotar a bancada de granito");
  await button("Ver prévia").click();
  await button("Revisar sem IA").click();
  await button("Salvar e revisar (1)").click();
  await expect(dialog).toBeHidden();
  await page
    .getByRole("article")
    .filter({ hasText: "Cotar a bancada" })
    .getByRole("button", { name: "Revisar" })
    .click();
  await expect(dialog.getByLabel("Destino")).toHaveValue("followup");
  await dialog.getByLabel("Responsável").fill("Ana");
  await button("Confirmar sugestão").click();
  await expect(dialog).toBeHidden();
  await menu("Entrega e garantias").click();
  await expect(page.getByRole("heading", { name: "Acompanhamentos (1)" })).toBeVisible();
  await expect(button("Resolver")).toHaveCount(0);
  await menu("Diário de obra").click();
  await button("Preparar diário").click();
  await dialog.getByText("Relatos do WhatsApp (1)").click();
  await button("Incluir relato").click();
  await expect(dialog.getByLabel("Atividades")).toHaveValue(/Cotar a bancada/);
  await button("Salvar registro privado").click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("article").filter({ hasText: "Cotar a bancada" })).toContainText("Privado");
  await menu("Área do cliente").click();
  await expect(page.getByRole("heading", { name: "Área do cliente" })).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText("Cotar a bancada");
});
