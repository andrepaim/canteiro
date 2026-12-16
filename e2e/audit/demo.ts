import { test as base, expect, type Page } from "@playwright/test";
import { startServer } from "../server.ts";

export const test = base.extend<{ demo: Page }>({
  demo: async ({ page }, use) => {
    const server = await startServer({ demo: true });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    try {
      await page.goto(server.url);
      await expect(page.locator("main h1").first()).toHaveText("Reforma em Pinheiros");
      await use(page);
      expect(errors).toEqual([]);
    } finally {
      await page.context().close();
      await server.stop();
    }
  },
});
export function ui(page: Page) {
  const dialog = page.getByRole("dialog"),
    main = page.locator("main");
  const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
  const menu = (name: string) => page.locator(".sidebar nav").getByRole("button", { name, exact: true }).click();
  const fill = (name: string, value: string) => dialog.getByLabel(name).fill(value);
  const save = async (name = "Salvar") => {
    await dialog.getByRole("button", { name, exact: true }).click();
    await expect(dialog).toBeHidden();
  };
  const share = async () => {
    await menu("Área do cliente");
    await click("Gerar link");
    return page.getByLabel("Link do cliente").inputValue();
  };
  return { click, menu, fill, save, dialog, main, share };
}
