import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { setupProject } from "../agent-fixture.ts";
import { startServer } from "../server.ts";

type Setup = Awaited<ReturnType<typeof setupProject>>;

async function withAssistant(page: Page, run: (host: string, setup: Setup) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "canteiro-assistant-"));
  const password = randomUUID();
  const server = await startServer({ dir, password, env: { CANTEIRO_UNIFIED_ASSISTANT: "1" } });
  const host = server.url;
  try {
    await page.context().route("https://**", (route) => route.abort());
    await expect(
      await page.request.post(`${host}/api/login`, { data: { password }, headers: { origin: host } }),
    ).toBeOK();
    await run(host, await setupProject(page, host));
  } finally {
    await page.context().close();
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  }
}

test("Local questions and source search stay private with Pi disabled", async ({ page }) => {
  await withAssistant(page, async (host, setup) => {
    await setup.command("plan.material.save", { name: "Cimento", unit: "saco", quantity: 40, unitCost: 500 });
    const before = (await setup.current()).workspace;
    const writes: string[] = [];
    page.on("request", (request) => {
      if (request.method() !== "GET") writes.push(new URL(request.url()).pathname);
    });
    await page.setViewportSize({ width: 360, height: 820 });
    await page.goto(`${host}/#obra/${setup.project().id}/assistant`);
    await page.locator("main .tabs").getByRole("button", { name: "Perguntar" }).click();
    const question = page.getByLabel("Pergunta sobre a obra");
    await question.fill("Choveu ontem?");
    await question.press("Enter");
    const answer = page.locator(".ai-result");
    await expect(answer).toContainText("Não identifiquei o assunto");
    await expect(question).toHaveValue("Choveu ontem?");
    await question.fill("Quais materiais?");
    await question.press("Enter");
    await expect(answer).toContainText(/Cimento.*40 saco/);
    await page.getByText(/Consultar fontes da obra/).click();
    await page.getByLabel("Filtrar fontes").fill("Cimento");
    await page.getByRole("checkbox", { name: /Cimento/ }).check();
    await expect(page.getByText("Preparar providência")).toBeVisible();
    await expect(page.getByRole("button", { name: /Enviar pedido|Perguntar com fontes|Usar IA/ })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(writes).toEqual([]);
    expect((await setup.current()).workspace).toEqual(before);
  });
});
