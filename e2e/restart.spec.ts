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
  page,
  browser,
}) => {
  const root = await mkdtemp(join(tmpdir(), "canteiro-e2e-"));
  const password = randomUUID();
  let server = await start(root, password);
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
    await server.stop();
    server = await start(root, password);
    await login();
    await expect(page.getByRole("heading", { name: "Reforma do ateliê" })).toBeVisible();
    await button(page, "Orçamento").click();
    await expect(page.getByText("Orçamento original")).toBeVisible();
    await expect(page.locator("main")).toContainText("1.120,00");
  } finally {
    await server.stop();
    await rm(root, { recursive: true, force: true });
  }
});
