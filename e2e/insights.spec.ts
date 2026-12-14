import { expect, test } from "@playwright/test";

test("revisa um pedido, consulta as fontes e gera uma mensagem semanal privada", async ({ page }) => {
  await page.goto("/");
  const fits = async () => {
    await page.setViewportSize({ width: 375, height: 890 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await page.setViewportSize({ width: 1440, height: 960 });
  };
  const btn = (name: string) => page.getByRole("button", { name, exact: true });
  await page.getByLabel("Trocar obra").selectOption({ label: "Reforma em Pinheiros" });
  await page.getByText(/Resumo do dia ·/).click();
  await fits();
  await btn("Consultar evidências").click();
  await page.getByLabel("Pergunta sobre a obra").fill("pontos de água");
  await page.getByText(/Consultar fontes da obra/).click();
  await page.getByLabel("Filtrar fontes").fill("estanqueidade");
  await expect(page.locator(".ai-preview")).toContainText("estanqueidade");
  await fits();
  await page.locator(".ai-preview input").first().check();
  await page.getByText("Preparar providência").click();
  await page.getByLabel("Título para revisão").fill("Conferir teste de água");
  await btn("Levar para revisão").click();
  await expect(page.getByRole("heading", { name: "Conferir teste de água" })).toBeVisible();
  await btn("Plano da obra").click();
  await page.getByText("Comparar pedido com o plano").click();
  await page.getByLabel("Escopo solicitado").fill("Revestir a parede do hall");
  await btn("Comparar localmente").click();
  await btn("Revisar mudança").click();
  await fits();
  await btn("Confirmar no plano").click();
  await expect(page.getByRole("button", { name: "Revestir a parede do hall", exact: true })).toBeVisible();
  await btn("Orçamento").click();
  await page.getByText(/Conferir custos com cotações/).click();
  await expect(page.getByText(/Escolher obras de referência/)).toBeVisible();
  await fits();
  await btn("Área do cliente").click();
  await page.getByText("Mensagem semanal para o WhatsApp").click();
  const text = await page.getByLabel("Mensagem para o cliente").inputValue();
  expect(text).toContain("pontos de água");
  expect(text).not.toContain("Visita à loja");
  await fits();
  await btn("Minhas obras").click();
  await btn("Criar a partir de conversa").click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByLabel("Pedido do cliente")
    .fill("Cliente · Cliente fictício\nEndereço · Rua fictícia\nReformar sala");
  await btn("Preparar localmente").click();
  await expect(dialog.getByLabel("Cliente", { exact: true })).toHaveValue("Cliente fictício");
  await fits();
  await btn("Criar obra em orçamento").click();
  await expect(page.getByRole("heading", { name: "Reforma · Cliente fictício" })).toBeVisible();
});
