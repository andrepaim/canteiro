import { expect } from "@playwright/test";
import { test, ui } from "./demo.ts";

test("Company balance validates BRL input and persists in cash projection", async ({ demo: page }) => {
  const { menu, click, main } = ui(page);
  await menu("Configurações");
  const amount = page.getByLabel("Saldo inicial");
  await amount.fill("ab");
  await click("Salvar");
  await expect(main).toContainText("Confira o saldo inicial");
  await amount.fill("1.543,21");
  await page.getByLabel("Nome da empresa").fill("Estúdio Exemplo");
  await click("Salvar");
  await expect(page.getByRole("status")).toHaveText("Alterações salvas");
  await page.reload();
  await expect(amount).toHaveValue("1543,21");
  await expect(page.locator(".company")).toContainText("Estúdio Exemplo");
  await expect(main.locator("table")).toContainText("workspace.edit");
  await menu("Financeiro");
  await click("Caixa da empresa");
  await expect(main).toContainText(/saldo inicial de R.\s*1.543,21/);
  await expect(page.getByRole("img", { name: /Saldo mais baixo/ })).toBeVisible();
});

test("Global pause, retention limits and interval survive reload", async ({ demo: page }) => {
  const { menu, click } = ui(page);
  await menu("Configurações");
  const keep = page.getByLabel(/Dias para manter/),
    pause = page.getByLabel("Pausar todas"),
    interval = page.getByLabel("Frequência");
  for (const val of ["0", "91", "2.5"]) {
    await keep.fill(val);
    await expect(page.getByRole("button", { name: "Salvar padrões de automação" })).toBeDisabled();
  }
  await keep.fill("90");
  await pause.check();
  await interval.selectOption("360");
  await page.getByLabel("Fotos").uncheck();
  await click("Salvar padrões de automação");
  await expect(page.getByRole("status")).toHaveText("Alterações salvas");
  await page.reload();
  await expect(pause).toBeChecked();
  await expect(keep).toHaveValue("90");
  await expect(interval).toHaveValue("360");
  await expect(page.getByLabel("Fotos")).not.toBeChecked();
});

test("Concurrent edits cannot silently overwrite a project", async ({ demo: page }) => {
  const { click, fill, save, main } = ui(page);
  const second = await page.context().newPage();
  await second.goto(page.url());
  await ui(second).click("Editar obra");
  await ui(second).fill("Endereço", "Outra rua 38");
  await click("Editar obra");
  await fill("Endereço", "Primeira rua 26");
  await save("Salvar alterações");
  await ui(second).click("Salvar alterações");
  await expect(ui(second).dialog.getByRole("alert")).toContainText("A obra mudou");
  await second.keyboard.press("Escape");
  await ui(second).click("Editar obra");
  await expect(ui(second).dialog.getByLabel("Endereço")).toHaveValue("Primeira rua 26");
  await second.close();
  await page.reload();
  await expect(main).toContainText("Primeira rua 26");
});

test("Manual refresh on settings reflects a second tab pausing all scheduled searches", async ({ demo: page }) => {
  const { menu, click } = ui(page);
  await menu("Configurações");
  const second = await page.context().newPage();
  await second.goto(page.url());
  await second.getByLabel(/Pausar todas/).check();
  await ui(second).click("Salvar padrões de automação");
  await expect(second.getByRole("status")).toHaveText("Alterações salvas");
  await second.close();
  await click("Atualizar");
  await expect(page.getByRole("status")).toHaveText("Dados atualizados");
  await expect(page.getByLabel(/Pausar todas/)).toBeChecked();
});

test("Saving only retention after refresh preserves a pause set in another tab", async ({ demo: page }) => {
  const { menu, click } = ui(page);
  await menu("Configurações");
  const second = await page.context().newPage();
  await second.goto(page.url());
  await second.getByLabel(/Pausar todas/).check();
  await ui(second).click("Salvar padrões de automação");
  await expect(second.getByRole("status")).toHaveText("Alterações salvas");
  await second.reload();
  await expect(second.getByLabel(/Pausar todas/)).toBeChecked();
  await click("Atualizar");
  await expect(page.getByRole("status")).toHaveText("Dados atualizados");
  await page.getByLabel(/Dias para manter/).fill("19");
  const response = page.waitForResponse((r) => r.url().endsWith("/command"));
  await click("Salvar padrões de automação");
  expect((await response).ok()).toBeTruthy();
  await second.reload();
  await expect(second.getByLabel(/Dias para manter/)).toHaveValue("19");
  await expect(second.getByLabel(/Pausar todas/)).toBeChecked();
  await second.close();
});

test("Unaffected business balance refreshes and stays unchanged when renaming company", async ({ demo: page }) => {
  const { menu, click } = ui(page);
  await menu("Configurações");
  const second = await page.context().newPage();
  await second.goto(page.url());
  await second.getByLabel("Saldo inicial").fill("5.123,45");
  await ui(second).click("Salvar");
  await expect(second.getByRole("status")).toHaveText("Alterações salvas");
  await click("Atualizar");
  await expect(page.getByRole("status")).toHaveText("Dados atualizados");
  await page.getByLabel("Nome da empresa").fill("Construtora Azul");
  const response = page.waitForResponse((r) => r.url().endsWith("/command"));
  await click("Salvar");
  expect((await response).ok()).toBeTruthy();
  await second.reload();
  await expect(second.getByLabel("Nome da empresa")).toHaveValue("Construtora Azul");
  await expect(second.getByLabel("Saldo inicial")).toHaveValue("5123,45");
  await second.close();
});

test("A dropped save keeps the pending form intact and allows a clean retry", async ({ demo: page }) => {
  const { click, fill, save, dialog, main } = ui(page);
  await click("Editar obra");
  await fill("Nome da obra", "Sala reconectada");
  await page.route("**/api/command", (r) => r.abort(), { times: 1 });
  await click("Salvar alterações");
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(dialog.getByLabel("Nome da obra")).toHaveValue("Sala reconectada");
  await save("Salvar alterações");
  await page.reload();
  await expect(main.locator("h1")).toHaveText("Sala reconectada");
});
