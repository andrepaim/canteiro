import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";

import { startServer } from "../server.ts";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
for (const mode of ["pause", "balance", "login"]) {
  test(`Independent sessions · ${mode}`, async ({ page: owner, browser }) => {
    const root = await mkdtemp(join(tmpdir(), "canteiro-qa-")),
      password = randomUUID();
    const server = await startServer({ dir: root, password });
    const peer = await browser.newPage();
    const pause = (page: Page) => page.getByLabel(/Pausar todas/);
    const balance = (page: Page) => page.getByLabel("Saldo inicial");
    try {
      for (const page of [owner, peer]) {
        await page.goto(server.url);
        if (mode === "login") {
          await page.getByLabel("Senha").fill("not-it");
          await button(page, "Entrar").click();
          await expect(page.getByRole("alert")).toContainText("Senha incorreta");
        }
        await page.getByLabel("Senha").fill(password);
        await button(page, "Entrar").click();
        await button(page, "Configurações").click();
        await expect(balance(page)).toBeVisible();
      }
      if (mode === "login") {
        await button(owner, "Sair").click();
        await owner.reload();
        await expect(owner.getByLabel("Senha")).toBeVisible();
        await peer.reload();
        await expect(balance(peer)).toBeVisible();
        return;
      }
      const save = async (page: Page) => {
        const r = page.waitForResponse((r) => r.url().endsWith("/command"));
        await button(page, mode === "pause" ? "Salvar padrões de automação" : "Salvar").click();
        expect((await r).status()).toBe(200);
        await expect(page.getByRole("status")).toHaveText("Alterações salvas");
      };
      if (mode === "pause") await pause(peer).check();
      else await balance(peer).fill("5123,45");
      await save(peer);
      await peer.reload();
      if (mode === "pause") await expect(pause(peer)).toBeChecked();
      else await expect(balance(peer)).toHaveValue("5123,45");
      await button(owner, "Atualizar").click();
      await expect(owner.getByRole("status")).toHaveText("Dados atualizados");
      if (mode === "pause") await owner.getByLabel(/Dias para manter/).fill("22");
      else await owner.getByLabel("Nome da empresa").fill("Construtora Azul");
      await save(owner);
      await peer.reload();
      if (mode === "pause") {
        await expect(peer.getByLabel(/Dias para manter/)).toHaveValue("22");
        await expect(pause(peer)).toBeChecked();
      } else {
        await expect(peer.getByLabel("Nome da empresa")).toHaveValue("Construtora Azul");
        await expect(balance(peer)).toHaveValue("5123,45");
      }
    } finally {
      await peer.close();
      await owner.context().close();
      await server.stop();
      await rm(root, { recursive: true, force: true });
    }
  });
}
