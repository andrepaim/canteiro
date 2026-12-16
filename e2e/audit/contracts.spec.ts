import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { startServer } from "../server.ts";

async function setup(page: Page, scenario: () => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "canteiro-contract-"));
  const password = randomUUID();
  const server = await startServer({ dir, password });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto(server.url);
    await page.getByLabel("Senha").fill(password);
    await page.getByRole("button", { name: "Entrar" }).click();
    await scenario();
    expect(errors).toEqual([]);
  } finally {
    await page.context().close();
    await server.stop();
    await rm(dir, { force: true, recursive: true });
  }
}
function controls(page: Page) {
  const dialog = page.getByRole("dialog");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const click = (name: string) => button(name).click();
  const read = async () => {
    await dialog.getByLabel("Selecionar PDF do contrato").setInputFiles("e2e/fixtures/contract.pdf");
    await click("Ler contrato");
    await expect(dialog.getByLabel("Etapa 1", { exact: true })).toHaveValue("Demolição");
  };
  return { dialog, button, click, read };
}

test("contract PDF creates a job, preserves concurrent phases and survives a corrected total and reload", async ({
  page,
}) => {
  await setup(page, async () => {
    const { dialog, button, click, read } = controls(page);
    await click("Nova obra por contrato");
    await read();
    await dialog.locator("section").first().getByText("Página 2 · Texto").click();
    await expect(dialog.locator("section").first().locator("mark")).toBeVisible();
    await dialog.getByLabel("Nome da obra").fill("Estúdio Sol");
    await dialog.getByLabel("Cliente").fill("Marina");
    await dialog.getByLabel("Total do contrato (R$)").fill("81000");
    await click("Conferir alterações");
    await expect(dialog.getByRole("alert")).toContainText("1.000,00");
    await expect(button("Aplicar alterações")).toBeDisabled();
    await click("Corrigir rascunho");
    await dialog.getByLabel("Total do contrato (R$)").fill("80.000,00");
    await click("Conferir alterações");
    await dialog.getByLabel("Conferi a obra").check();
    await click("Aplicar alterações");
    await expect(dialog.getByText("Importação aplicada")).toBeVisible();
    await click("Ver plano");
    await expect(page.locator(".pl-phase")).toHaveCount(3);
    await page.reload();
    await click("Cronograma");
    await expect(page.locator(".pl-track.phase")).toHaveCount(3);
    await expect(page.locator(".pl-track.phase").nth(1)).toContainText("Instalações");
    await click("Orçamento");
    await expect(page.locator("main")).toContainText("80.000,00");
    await click("Importações de contratos");
    await dialog.getByRole("button", { name: /contract.pdf/ }).click();
    await dialog.getByText("Registrar contrato já assinado").click();
    await dialog.getByLabel("Data da assinatura").fill("2025-01-01");
    await dialog.getByLabel("Vencimento do saldo").fill("2026-09-30");
    await dialog.getByLabel("Evidência do aceite").fill("Amostra fictícia");
    await dialog.getByLabel("Conferi as partes").check();
    await click("Confirmar contrato assinado");
    await expect(dialog.getByText("Contrato registrado")).toBeVisible();
    await dialog.getByText("Programar parcela").click();
    await dialog.getByRole("button", { name: /Usar Sinal/ }).click();
    await expect(dialog.getByLabel("Valor da parcela")).toHaveValue("16000,00");
    await expect(dialog.getByLabel("Vencimento da parcela")).toHaveValue("2026-09-01");
    await click("Confirmar parcela");
    await expect(dialog.getByText("Parcela programada.")).toBeVisible();
  });
});

test("existing job requires a portal acknowledgement, supports a private schedule preview and duplicate-safe retry at 360px", async ({
  page,
  browser,
}) => {
  await setup(page, async () => {
    const { dialog, button, click, read } = controls(page);
    await click("Criar primeira obra");
    await dialog.getByLabel("Nome da obra").fill("Casa leste");
    await dialog.getByLabel("Cliente").fill("Pedro");
    await click("Criar obra");
    await click("Área do cliente");
    await click("Gerar link");
    const url = await page.getByLabel("Link do cliente").inputValue();
    await click("Arquivos");
    await page.setViewportSize({ width: 360, height: 740 });
    await click("Importar contrato");
    await read();
    await dialog.getByLabel("Incluir orçamento em rascunho").uncheck();
    await dialog.getByLabel("Atualizar as datas da obra").check();
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await click("Conferir alterações");
    await dialog.getByLabel("Conferi a obra").check();
    await expect(button("Aplicar alterações")).toBeDisabled();
    const guest = await browser.newPage();
    try {
      await guest.goto(url);
      await expect(guest.locator("body")).not.toContainText("Demolição");
      await dialog.getByLabel("Autorizo a alteração").check();
      await click("Aplicar alterações");
      await expect(dialog.getByText("Importação aplicada")).toBeVisible();
      await guest.reload();
      await expect(guest.locator("body")).toContainText("Demolição");
      await expect(guest.locator("body")).not.toContainText(/contract.pdf|80.000,00/);
    } finally {
      await guest.close();
    }
    await click("Ver importações");
    await dialog.getByLabel("PDF da obra").selectOption({ label: "contract.pdf" });
    await click("Ler contrato");
    await expect(dialog.getByText("Importação aplicada")).toBeVisible();
    await click("Continuar importação do orçamento");
    await click("Conferir alterações");
    await dialog.getByLabel("Conferi a obra").check();
    await click("Aplicar alterações");
    await expect(dialog.getByText("Importação aplicada")).toBeVisible();
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await click("Ver plano");
    await expect(page.locator(".pl-phase")).toHaveCount(3);
  });
});

test("phase items replace the single price line while its cost ceiling remains private", async ({ page, browser }) => {
  await setup(page, async () => {
    const { dialog, button, click, read } = controls(page);
    await click("Nova obra por contrato");
    await read();
    await dialog.getByLabel("Nome da obra").fill("Casa das Flores");
    await dialog.getByLabel("Cliente").fill("Helena");
    const row = dialog.locator("section").first();
    await row.getByLabel("Limite de custo").fill("8.765,43");
    await row.getByText("Composição do preço (0)").click();
    const add = async (name: string, price: string, cost: string) => {
      await row.getByRole("button", { name: "Detalhar item" }).click();
      await row.getByLabel("Nome do item").last().fill(name);
      await row.getByLabel("Preço do item").last().fill(price);
      await row.getByLabel("Custo do item").last().fill(cost);
    };
    await add("Desmontagem", "7000", "3000");
    await add("Transporte de resíduos", "4900", "1800");
    await expect(row.getByText(/Diferença para o preço/)).toContainText("100,00");
    await click("Conferir alterações");
    await expect(button("Aplicar alterações")).toBeDisabled();
    await expect(dialog.getByRole("alert")).toBeVisible();
    await click("Corrigir rascunho");
    await row.getByText("Composição do preço (2)").click();
    await row.getByLabel("Preço do item").last().fill("5000");
    await click("Conferir alterações");
    await dialog.getByLabel("Conferi a obra").check();
    await click("Aplicar alterações");
    await expect(dialog.getByText(/Limite de custo privado/)).toContainText("8.765,43");
    await dialog.getByText("Composição importada (2)").click();
    await expect(dialog.getByText(/Transporte de resíduos · Preço/)).toContainText("1.800,00");
    await dialog.getByText("Registrar contrato já assinado").click();
    await dialog.getByLabel("Data da assinatura").fill("2025-01-01");
    await dialog.getByLabel("Vencimento do saldo").fill("2026-09-30");
    await dialog.getByLabel("Evidência do aceite").fill("Amostra fictícia");
    await dialog.getByLabel("Conferi as partes").check();
    await click("Confirmar contrato assinado");
    await expect(dialog.getByText("Contrato registrado")).toBeVisible();
    await click("Ver orçamento");
    await expect(page.locator("main")).toContainText("Transporte de resíduos");
    await expect(page.locator("main")).toContainText("80.000,00");
    await click("Área do cliente");
    await click("Gerar link");
    const guest = await browser.newPage();
    try {
      await guest.goto(await page.getByLabel("Link do cliente").inputValue());
      await expect(guest.locator("body")).toContainText("80.000,00");
      await expect(guest.locator("body")).not.toContainText(/8.765,43|1.800,00|Limite de custo/);
    } finally {
      await guest.close();
    }
  });
});
