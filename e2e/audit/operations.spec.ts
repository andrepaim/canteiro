import { expect } from "@playwright/test";
import { test, ui } from "./demo.ts";

test("History handles empty selections, material search and opening a completed job", async ({ demo: page }) => {
  const { menu, click, main } = ui(page);
  await menu("Histórico");
  await page.getByText(/Selecionar obras comparáveis/).click();
  await page.getByLabel("Entregues desde").fill("2099-12-31");
  await expect(main).toContainText("Nenhuma entrega na seleção");
  await click("Limpar filtros");
  await page.getByLabel(/Apartamento Vila Mariana/).uncheck();
  await expect(main).toContainText("Nenhuma entrega na seleção");
  await click("Limpar filtros");
  await page.getByLabel(/Filtrar por material/).fill("zzzz");
  await expect(main).toContainText("Nenhuma referência encontrada");
  await click("Limpar filtros");
  await expect(main.locator("table")).toHaveCount(2);
  await click("Apartamento Vila Mariana");
  await expect(main.locator("h1")).toHaveText("Apartamento Vila Mariana");
  await expect(main).toContainText("Entregue");
});

test("Reschedule overdue material, filter stock and reject excess receipt", async ({ demo: page }) => {
  const { click, menu, dialog, main, fill } = ui(page);
  await menu("Materiais");
  await click("A receber");
  await click("Reagendar");
  await fill("Entrega prevista", "2099-02-27");
  await dialog.locator("form button.primary").click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(main).toContainText("27/02/2099");
  await click("Receber");
  await fill("Quantidade", "999999");
  await dialog.locator("form button.primary").click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await click("Estoque");
  await expect(main).toContainText("Argamassa AC III");
  await click("Cotações");
  await expect(main).toContainText("Tinta acrílica");
  await click("Fornecedores");
  await expect(main.getByRole("button", { name: /Editar/ }).first()).toBeVisible();
});

test("Reclassify a handover blocker as a private follow-up and close it", async ({ demo: page }) => {
  const { menu, click, main, save } = ui(page);
  await menu("Entrega e garantias");
  await page.getByText("Reclassificar pendência da entrega").click();
  await click("Reclassificar");
  await save("Confirmar reclassificação");
  await expect(main).toContainText("Acompanhamentos (1)");
  await click("Encerrar acompanhamento");
  await expect(main).toContainText("Acompanhamentos (0)");
  await page.reload();
  await page.getByText("Encerrados (1)").click();
  await expect(main.locator("details").filter({ hasText: "Encerrados" })).toContainText("Definir acabamento do piso");
  await menu("Área do cliente");
  await expect(main.locator("h1")).toHaveText("Área do cliente");
  await expect(main).not.toContainText("Definir acabamento do piso");
});

test("Reject a malformed upload then search, publish, and withdraw a diary attachment", async ({
  demo: page,
  browser,
}) => {
  const { menu, click, dialog, main, fill, save, share } = ui(page);
  await menu("Arquivos");
  const input = page.getByLabel("Anexar arquivo");
  await input.setInputFiles({ name: "rascunho.png", mimeType: "image/png", buffer: Buffer.from("not a picture") });
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(main).not.toContainText("rascunho.png");
  await input.setInputFiles({
    name: "VistoriaQA.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    ),
  });
  await expect(main).toContainText("Privado");
  const search = page.getByLabel("Buscar arquivos");
  await search.fill("outra");
  await expect(main).toContainText("Nenhum arquivo encontrado");
  await search.fill("vistoriaqa");
  await expect(main).toContainText("VistoriaQA.png");
  await menu("Diário de obra");
  await click("Novo registro");
  await fill("O que aconteceu?", "Parede inspecionada");
  await dialog.getByLabel("VistoriaQA.png").check();
  await save();
  const guest = await browser.newPage();
  await guest.goto(await share());
  await expect(guest.locator("main")).toContainText("Reforma em Pinheiros");
  await expect(guest.locator("main")).not.toContainText(/Parede inspecionada|VistoriaQA/);
  await menu("Diário de obra");
  const note = main.getByRole("article").filter({ hasText: "Parede inspecionada" });
  await note.getByText("Publicar com anexos").click();
  await expect(note).toContainText("Ocultar do cliente");
  await guest.reload();
  await expect(guest.getByRole("link", { name: "VistoriaQA.png" })).toBeVisible();
  await note.getByText("Ocultar do cliente").click();
  await expect(note).toContainText("Publicar com anexos");
  await guest.reload();
  await expect(guest.locator("main")).toContainText("Reforma em Pinheiros");
  await expect(guest.locator("main")).not.toContainText(/Parede inspecionada|VistoriaQA/);
  await guest.close();
});

test("Changing the client invalidates previous access and pausing persists", async ({ demo: page, browser }) => {
  const { menu, click, fill, save, dialog, main, share } = ui(page);
  const guest = await browser.newPage();
  await guest.goto(await share());
  await expect(guest.locator("main")).toContainText("Helena Duarte");
  await menu("Visão geral");
  await click("Editar obra");
  await fill("Cliente", "Teste local");
  await dialog.getByLabel("Situação").selectOption("Pausada");
  await save("Salvar alterações");
  await page.reload();
  await expect(main).toContainText("Pausada");
  await guest.reload();
  await expect(guest.getByRole("alert")).toContainText("Link indisponível");
  await expect(guest.locator("main")).not.toContainText(/Helena|Teste local/);
  await guest.close();
});

test("Mobile navigation shortcuts and keyboard focus on closing the drawer", async ({ demo: page }) => {
  const { click, main } = ui(page);
  await page.setViewportSize({ width: 320, height: 640 });
  for (const [button, h] of [
    ["Plano", "Planejamento"],
    ["Diário", "Diário de obra"],
    ["Caixa", "Financeiro"],
    ["Resumo", "Reforma em Pinheiros"],
  ]) {
    await page.locator(".mobile-nav").getByText(button, { exact: true }).click();
    await expect(main.locator("h1")).toHaveText(h);
  }
  await click("Mais");
  await click("Fechar menu");
  await expect(page.locator(".sidebar")).toBeHidden();
  await page.getByRole("button", { name: "Abrir menu" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".sidebar")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".sidebar")).toBeHidden();
  await expect(page.getByRole("button", { name: "Abrir menu" })).toBeFocused();
});

test("Long valid names still fit a narrow project header and dashboard", async ({ demo: page }) => {
  const { click, fill, save, main } = ui(page);
  await click("Editar obra");
  await fill("Nome da obra", "A".repeat(180));
  await fill("Cliente", "B".repeat(180));
  await save("Salvar alterações");
  await page.setViewportSize({ width: 320, height: 680 });
  await expect(main.locator("h1")).toHaveText("A".repeat(180));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("Editing a task on the calendar updates progress on the plan", async ({ demo: page }) => {
  const { menu, main, dialog, fill } = ui(page);
  await menu("Cronograma");
  await main.getByRole("button", { name: /Testar estanqueidade da rede/ }).click();
  await fill("Avanço físico", "85");
  await dialog.locator("form button.primary").click();
  await expect(dialog).toBeHidden();
  await menu("Plano da obra");
  await main.getByRole("button", { name: "Testar estanqueidade da rede", exact: true }).click();
  await expect(dialog.getByLabel("Avanço físico")).toHaveValue("85");
});

test("Portfolio attention links and dashboard tiles open correct workflows", async ({ demo: page }) => {
  const { menu, main } = ui(page);
  await menu("Minhas obras");
  await main.getByRole("button", { name: /Ver todas/ }).click();
  await main.getByRole("button", { name: /Entrega atrasada/ }).click();
  await expect(main.locator("h1")).toHaveText("Materiais");
  for (const [name, route] of [
    [/Avanço físico/, "plan"],
    [/Custo realizado/, "budget"],
    [/Recebido/, "finance"],
  ] as const) {
    await menu("Visão geral");
    await main.getByRole("button", { name }).first().click();
    await expect(page).toHaveURL(new RegExp(`/${route}$`));
  }
});
