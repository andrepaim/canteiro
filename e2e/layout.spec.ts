import { expect, test } from "@playwright/test";

test("each page fits narrow and wide screens for active and completed jobs", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  const options = page.getByLabel("Trocar obra").locator("option");
  await expect(options.first()).toBeAttached();
  const projects = await options.evaluateAll((items) =>
    items
      .filter((element) => /Reforma em Pinheiros|Apartamento Vila Mariana/.test(element.textContent ?? ""))
      .map((element) => (element as HTMLOptionElement).value),
  );
  expect(projects).toHaveLength(2);
  for (const id of projects) {
    for (const tab of [
      "portfolio",
      "summary",
      "plan",
      "schedule",
      "team",
      "materials",
      "finance",
      "budget",
      "changes",
      "assistant",
      "inbox",
      "diary",
      "documents",
      "reports",
      "handover",
      "history",
      "settings",
      "connections",
    ]) {
      const previous = await page.locator("main").elementHandle();
      await page.evaluate(
        (hash) => {
          location.hash = hash;
        },
        "obra/" + id + "/" + tab,
      );
      await page.waitForFunction((el) => !el?.isConnected, previous);
      await previous?.dispose();
      await expect(page.locator("main h1").first()).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      for (const width of [320, 375, 768, 930, 1360]) {
        await page.setViewportSize({ width, height: 860 });
        const scroll = await page.evaluate(() => document.documentElement.scrollWidth);
        expect.soft(scroll, tab + " at " + width + "px").toBeLessThanOrEqual(width);
      }
    }
  }
  expect(errors).toEqual([]);
});

test("the mobile drawer closes on Escape and restores focus to either opener", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/");
  const menu = page.getByRole("navigation", { name: "Navegação principal" });
  for (const name of ["Abrir menu", "Mais"]) {
    const opener = page.getByRole("button", { name, exact: true });
    await opener.press("Enter");
    await expect(menu).toBeVisible();
    await expect(page.getByRole("button", { name: "Fechar menu" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(opener).toBeFocused();
  }
});

test("long client and address tokens wrap on the mobile dashboard", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Minhas obras" }).click();
  await page.getByRole("button", { name: "Nova obra", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Nome da obra").fill("Reforma de teste");
  const client = "C".repeat(180);
  const address = "A".repeat(350);
  await dialog.getByLabel("Cliente").fill(client);
  await dialog.getByLabel("Endereço").fill(address);
  await dialog.getByRole("button", { name: "Criar obra" }).click();
  await expect(page.getByRole("heading", { name: "Reforma de teste" })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 375]) {
    await page.setViewportSize({ width, height: 720 });
    for (const value of [client, address]) {
      const field = page.getByText(value, { exact: true });
      await expect(field).toBeVisible();
      expect(await field.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});
