import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { expect, type Page, test } from "@playwright/test";

// Exercise the normal, non-demo entry point in an isolated data directory with no live services.
async function start(dir: string, password: string) {
  const proc = spawn(process.execPath, ["src/server/start.ts"], {
    env: { CANTEIRO_DATA: dir, CANTEIRO_PASSWORD: password, PORT: "0" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const exited = once(proc, "exit");
  const lines = createInterface({ input: proc.stdout });
  const stop = async () => {
    proc.kill("SIGTERM");
    await exited;
  };
  for await (const line of lines) {
    const match = line.match(/http:\/\/127\.0\.0\.1:\d+/);
    if (match) return { url: match[0], stop };
  }
  throw Error("Falha na inicialização");
}
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
test("password-protected first job survives restart and a client accepts exactly the published proposal", async ({
  browser,
}) => {
  const root = await mkdtemp(join(tmpdir(), "canteiro-e2e-"));
  const password = randomUUID();
  let server = await start(root, password);
  let page = await browser.newPage();
  const login = async () => {
    await page.goto(server.url);
    await page.getByLabel("Senha").fill(password);
    await button(page, "Entrar").click();
  };
  try {
    await login();
    await expect(page.getByText("Reforma em Pinheiros")).toHaveCount(0);
    await button(page, "Criar primeira obra").click();
    await page.getByLabel("Nome da obra").fill("Reforma do ateliê");
    await page.getByLabel("Cliente").fill("Cliente de teste");
    await button(page, "Criar obra").click();
    await expect(page.getByRole("heading", { name: "Reforma do ateliê" })).toBeVisible();
    await button(page, "Orçamento").click();
    await button(page, "Novo item").click();
    await page.getByLabel("Descrição para a proposta").fill("Pintar as portas");
    await page.getByLabel("Custo unitário").fill("800");
    await page.getByLabel("Preço unitário (R$)").fill("1120");
    await page.getByLabel("Origem e premissas").fill("Detalhe privado");
    await button(page, "Salvar").click();
    await button(page, "Publicar proposta").click();
    await page.getByLabel("Condições para o cliente").fill("Na entrega das portas");
    await button(page, "Publicar").click();
    await expect(button(page, "Ver proposta")).toBeVisible();
    await button(page, "Área do cliente").click();
    await button(page, "Gerar link").click();
    const guest = await browser.newPage();
    await guest.goto(await page.getByLabel("Link do cliente").inputValue());
    await expect(guest.locator("body")).not.toContainText(/800,00|Detalhe privado/);
    await expect(guest.getByText("Na entrega das portas")).toBeVisible();
    await button(guest, "Aprovar").click();
    await button(guest, "Confirmar decisão").click();
    await expect(guest.getByText("Decisão registrada.")).toBeVisible();
    await guest.close();
    await button(page, "Sair").click();
    await expect(page.getByLabel("Senha")).toBeVisible();
    // Release Chromium’s connections before waiting for graceful server shutdown.
    await page.close();
    await server.stop();
    server = await start(root, password);
    page = await browser.newPage();
    await login();
    await expect(page.getByRole("heading", { name: "Reforma do ateliê" })).toBeVisible();
    await button(page, "Orçamento").click();
    await expect(page.getByText("Orçamento original")).toBeVisible();
    await expect(page.locator("main")).toContainText("1.120,00");
  } finally {
    await page.close();
    await server.stop();
    await rm(root, { recursive: true, force: true });
  }
});

for (const automation of [false, true]) {
  test(`settings refresh keeps another session's ${automation ? "pause" : "opening balance"} on save`, async ({
    browser,
  }) => {
    const root = await mkdtemp(join(tmpdir(), "canteiro-settings-"));
    const password = randomUUID();
    const server = await start(root, password);
    const page = await browser.newPage();
    const other = await browser.newPage();
    const pause = (p: Page) => p.getByLabel("Pausar todas as buscas agendadas");
    const balance = (p: Page) => p.getByLabel("Saldo inicial");
    const retention = (p: Page) => p.getByLabel(/Dias para manter/);
    const business = (p: Page) => p.getByLabel("Nome da empresa");
    const save = (p: Page) => button(p, automation ? "Salvar padrões de automação" : "Salvar").click();
    try {
      for (const p of [page, other]) {
        await p.goto(server.url);
        await p.getByLabel("Senha").fill(password);
        await button(p, "Entrar").click();
        await button(p, "Configurações").click();
        await expect(balance(p)).toBeVisible();
      }
      if (automation) {
        await pause(other).check();
        await other.getByLabel("Frequência de leitura").selectOption("360");
        await other.getByLabel("Fotos").uncheck();
      } else await balance(other).fill("5123,45");
      await save(other);
      await expect(other.getByRole("status")).toHaveText("Alterações salvas");

      await button(page, "Atualizar").click();
      await expect(page.getByRole("status")).toHaveText("Dados atualizados");
      if (automation) {
        await expect(pause(page)).toBeChecked();
        await expect(page.getByLabel("Frequência de leitura")).toHaveValue("360");
        await expect(page.getByLabel("Fotos")).not.toBeChecked();
        await retention(page).fill("22");
      } else {
        await expect(balance(page)).toHaveValue("5123,45");
        await business(page).fill("Construtora Azul");
      }
      await save(page);
      await expect(page.getByRole("status")).toHaveText("Alterações salvas");

      // A stale save must also reconcile the server fields before a retry.
      if (automation) await pause(other).uncheck();
      else await balance(other).fill("700,25");
      await save(other);
      await expect(other.getByRole("alert")).toContainText("A obra mudou");
      if (automation) {
        await expect(retention(other)).toHaveValue("22");
        await expect(pause(other)).not.toBeChecked();
      } else {
        await expect(business(other)).toHaveValue("Construtora Azul");
        await expect(balance(other)).toHaveValue("700,25");
      }
      await page.reload();
      if (automation) {
        await expect(pause(page)).toBeChecked();
        await expect(retention(page)).toHaveValue("22");
      } else {
        await expect(balance(page)).toHaveValue("5123,45");
        await expect(business(page)).toHaveValue("Construtora Azul");
      }
      await save(other);
      await expect(other.getByRole("status")).toHaveText("Alterações salvas");
      await page.reload();
      if (automation) {
        await expect(pause(page)).not.toBeChecked();
        await expect(retention(page)).toHaveValue("22");
        await expect(page.getByLabel("Frequência de leitura")).toHaveValue("360");
        await expect(page.getByLabel("Fotos")).not.toBeChecked();
      } else {
        await expect(balance(page)).toHaveValue("700,25");
        await expect(business(page)).toHaveValue("Construtora Azul");
      }
    } finally {
      await Promise.all([page.close(), other.close()]);
      await server.stop();
      await rm(root, { recursive: true, force: true });
    }
  });
}
