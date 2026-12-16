import { expect } from "@playwright/test";
import { test, ui } from "./demo.ts";

test("Expense can be incurred then cancelled with a reason before payment", async ({ demo: page }) => {
  const { menu, click, fill, save, dialog, main } = ui(page);
  await menu("Financeiro");
  await click("Nova despesa");
  await fill("Descrição", "Transporte QA");
  await fill("Fornecedor", "Exemplo");
  await fill("Valor (R$)", "15,35");
  await dialog.locator("[name=incurred]").uncheck();
  await save();
  const row = main.locator(".fin-account").filter({ hasText: "Transporte QA" });
  await row.getByText("Marcar realizado").click();
  await expect(row.getByText("Marcar realizado")).toHaveCount(0);
  await row.getByText("Cancelar").click();
  await dialog.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(dialog.getByLabel("Motivo")).toBeFocused();
  await fill("Motivo", "Lançamento incorreto");
  await save("Confirmar");
  await page.reload();
  await expect(main.locator("h1")).toHaveText("Financeiro");
  await expect(row).toHaveCount(0);
});

test("Draft change is private and a client refusal leaves the contract unchanged", async ({ demo: page, browser }) => {
  const { menu, click, fill, save, main, share } = ui(page);
  await menu("Alterações");
  await click("Nova alteração");
  await fill("Descrição para o cliente", "Janela de teste");
  await fill("Adicional ao cliente", "543,21");
  await fill("Custo interno", "321,99");
  await fill("Dias adicionais", "2");
  await fill("Referência interna", "Custo sigiloso");
  await save("Salvar rascunho");
  const guest = await browser.newPage();
  await guest.goto(await share());
  await expect(guest.locator("main")).toContainText("Reforma em Pinheiros");
  await expect(guest.locator("main")).not.toContainText("Janela de teste");
  await menu("Alterações");
  await click("Publicar para o cliente");
  await save("Publicar");
  await guest.reload();
  await expect(guest.locator("main")).toContainText("Janela de teste");
  await expect(guest.locator("main")).not.toContainText(/321,99|Custo sigiloso/);
  await guest
    .locator(".list-row")
    .filter({ hasText: "Janela de teste" })
    .getByRole("button", { name: "Recusar" })
    .click();
  await ui(guest).save("Confirmar decisão");
  await expect(guest.getByRole("status")).toContainText("Decisão registrada");
  await page.reload();
  await expect(main).toContainText("Recusada");
  await expect(main).toContainText("130.271,40");
  await guest.close();
});

test("A stale client cannot approve a superseded version", async ({ demo: page, browser }) => {
  const { menu, click, save, fill, main, share } = ui(page);
  const guest = await browser.newPage();
  await guest.goto(await share());
  await ui(guest).click("Aprovar");
  await menu("Alterações");
  await click("Criar nova versão");
  await fill("Descrição para o cliente", "Nicho atualizado");
  await save("Salvar rascunho");
  await ui(guest).save("Confirmar decisão");
  await expect(guest.getByRole("alert")).toBeVisible();
  await expect(guest.locator("main")).not.toContainText("Nicho atualizado");
  await page.reload();
  await expect(main).toContainText("Rascunho");
  await expect(main).toContainText("Nicho atualizado");
  await guest.close();
});

test("All six quote types, administration math and client proposal rejection", async ({ demo: page, browser }) => {
  const { menu, click, dialog, fill, save, main, share } = ui(page);
  await menu("Minhas obras");
  await click("Nova obra");
  await fill("Nome da obra", "Medição modelo");
  await fill("Cliente", "Cliente modelo");
  await save("Criar obra");
  await menu("Orçamento");
  for (const mode of ["fixed", "labor", "daily", "unit", "admin", "pass"]) {
    await click("Novo item");
    await fill("Descrição para a proposta", `Serviço ${mode}`);
    await dialog.getByLabel("Forma de cobrança").selectOption(mode);
    await fill("Quantidade", "2");
    await fill("Custo unitário", "33,33");
    if (mode !== "pass") await fill(mode === "admin" ? "Base por unidade" : "Preço unitário (R$)", "100,00");
    if (mode === "admin") await fill("Taxa de administração", "20");
    await fill("Origem e premissas", "Dado interno QA");
    await save();
  }
  await expect(main).toContainText("840,00");
  await click("Publicar proposta");
  await fill("Condições para o cliente", "Em duas vezes");
  await save("Publicar");
  const guest = await browser.newPage();
  await guest.goto(await share());
  await expect(guest.locator("main")).toContainText("840,00");
  await expect(guest.locator("main")).not.toContainText(/Dado interno QA|33,33/);
  await ui(guest).click("Recusar");
  await ui(guest).save("Confirmar decisão");
  await expect(guest.getByRole("status")).toContainText("Decisão registrada");
  await guest.close();
  await page.reload();
  await menu("Orçamento");
  await expect(main).toContainText("Recusada");
  await expect(main.getByRole("button", { name: "Publicar proposta" })).toBeVisible();
});
