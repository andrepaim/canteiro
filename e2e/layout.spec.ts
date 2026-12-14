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
