import { expect, type Page, test } from "@playwright/test";

const btn = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
const dialog = (p: Page) => p.getByRole("dialog");
async function openDemo(p: Page) {
  await p.goto("/");
  await p.getByLabel("Trocar obra").selectOption({ label: "Reforma em Pinheiros" });
  await expect(p.getByRole("heading", { name: "Reforma em Pinheiros" })).toBeVisible();
}
async function mobile(p: Page, section: string) {
  await btn(p, "Abrir menu").click();
  await p
    .getByRole("navigation", { name: "Navegação principal" })
    .getByRole("button", { name: section, exact: true })
    .click();
}
async function fits(p: Page) {
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    p.viewportSize()?.width ?? 0,
  );
}

test("site photo, published weekly report, client approval and revocation", async ({ page, browser }) => {
  const uncaught: string[] = [];
  page.on("pageerror", (error) => uncaught.push(error.message));
  await openDemo(page);
  await page.setViewportSize({ width: 375, height: 820 });
  await fits(page);
  await btn(page, "Diário").click();
  await btn(page, "Novo registro").click();
  await dialog(page).getByLabel("O que aconteceu?").fill("Rodapés revisados e aceitos");
  await dialog(page).getByLabel("Próximos passos").fill("Limpeza e vistoria");
  const photo = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  await dialog(page)
    .getByLabel("Tirar foto")
    .setInputFiles({ name: "vistoria.png", mimeType: "image/png", buffer: photo });
  await expect(dialog(page).getByLabel("vistoria.png")).toBeChecked();
  await dialog(page)
    .getByLabel(/Publicar este registro/)
    .check();
  await btn(page, "Salvar").click();
  await expect(page.getByText("Rodapés revisados e aceitos")).toBeVisible();
  await fits(page);
  await mobile(page, "Área do cliente");
  await btn(page, "Gerar link").click();
  const url = await page.getByLabel("Link do cliente").inputValue();
  await fits(page);
  await page.emulateMedia({ media: "print" });
  await expect(page.getByLabel("Link do cliente")).toBeHidden();
  await expect(page.locator(".sidebar")).toBeHidden();
  await page.emulateMedia({ media: "screen" });
  const guest = await browser.newPage({ viewport: { width: 360, height: 780 } });
  await guest.goto(url);
  await expect(guest.getByText("Rodapés revisados e aceitos")).toBeVisible();
  await expect(guest.getByRole("link", { name: "vistoria.png" })).toBeVisible();
  await expect(guest.locator("body")).not.toContainText(/Margem|Custo realizado|Visita à loja|Vila Mariana/);
  await guest.getByLabel("Diário semanal").check();
  await expect(guest.getByText("Limpeza e vistoria")).toBeVisible();
  await fits(guest);
  await btn(guest, "Aprovar").click();
  await btn(guest, "Confirmar decisão").click();
  await expect(guest.getByRole("status")).toContainText("Decisão registrada");
  await expect(guest.getByText("Aprovada", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText("Aprovada", { exact: true })).toBeVisible();
  await btn(page, "Revogar acesso").click();
  await expect(btn(page, "Gerar link")).toBeVisible();
  await guest.reload();
  await expect(guest.getByRole("alert")).toContainText("Link indisponível");
  await expect(guest.locator("body")).not.toContainText("Helena");
  await guest.close();
  expect(uncaught).toEqual([]);
});
test("pending defect blocks handover until resolved, acceptance persists and warranty can be published", async ({
  page,
}) => {
  await openDemo(page);
  await btn(page, "Minhas obras").click();
  await btn(page, "Nova obra").click();
  await dialog(page).getByLabel("Nome da obra").fill("Pintura entregue");
  await dialog(page).getByLabel("Cliente").fill("Lia Teste");
  await btn(page, "Criar obra").click();
  await expect(page.getByRole("heading", { name: "Pintura entregue" })).toBeVisible();
  await btn(page, "Entrega e garantias").click();
  await btn(page, "Nova pendência").click();
  await dialog(page).getByLabel("Pendência").fill("Retoque");
  await dialog(page).getByLabel("Detalhes").fill("Porta da sala");
  await btn(page, "Salvar").click();
  await btn(page, "Registrar entrega").click();
  await dialog(page).getByLabel("Evidência do aceite").fill("Visita");
  await btn(page, "Confirmar entrega").click();
  await expect(dialog(page).getByRole("alert")).toContainText("pendências");
  await page.keyboard.press("Escape");
  await btn(page, "Resolver").click();
  await dialog(page).getByLabel("Solução").fill("Pintura corrigida");
  await btn(page, "Salvar").click();
  await btn(page, "Registrar entrega").click();
  await dialog(page).getByLabel("Evidência do aceite").fill("Visita final assinada");
  await btn(page, "Confirmar entrega").click();
  await expect(page.getByText("Aceite registrado")).toBeVisible();
  await btn(page, "Nova garantia").click();
  await dialog(page).getByLabel("Item em garantia").fill("Tinta");
  await dialog(page).getByLabel("Fornecedor").fill("Loja de tintas");
  await dialog(page).getByLabel("Validade").fill("2030-07-01");
  await dialog(page)
    .getByLabel(/Publicar este/)
    .check();
  await btn(page, "Salvar").click();
  await expect(page.getByText("Tinta · Loja de tintas")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Visita final assinada")).toBeVisible();
  await btn(page, "Área do cliente").click();
  await expect(page.getByText("Tinta · Loja de tintas")).toBeVisible();
  await expect(page.locator("body")).not.toContainText("Visita final assinada");
});

test("navigating back closes the other project editor without carrying fields over", async ({ page }) => {
  await openDemo(page);
  await page.getByLabel("Trocar obra").selectOption({ label: "Apartamento Vila Mariana" });
  await expect(page.getByRole("heading", { name: "Apartamento Vila Mariana" })).toBeVisible();
  await btn(page, "Editar obra").click();
  await dialog(page).getByLabel("Nome da obra").fill("Mudança só em rascunho");
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Reforma em Pinheiros" })).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
  await btn(page, "Editar obra").click();
  await expect(dialog(page).getByLabel("Nome da obra")).toHaveValue("Reforma em Pinheiros");
});
