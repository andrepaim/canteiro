import { expect } from "@playwright/test";
import { test, ui } from "./demo.ts";

test("A calendar delay preserves successor durations and rejects a dependency cycle after reload", async ({
  demo: page,
}) => {
  const { main, dialog, menu, fill, save } = ui(page);
  await menu("Cronograma");
  const inspect = () => main.getByRole("button", { name: /Testar estanqueidade da rede/ }).click();
  const floor = () => main.getByRole("button", { name: /Assentar porcelanato/ }).click();
  const tile = () => main.getByRole("button", { name: /Aplicar azulejos e rejunte/ }).click();
  // Capture the start from the moving demo clock. Changing the finish past
  // the three free days must move both downstream tasks, never the start.
  await inspect();
  const start = dialog.getByLabel("Início", { exact: true });
  const end = dialog.getByLabel("Fim", { exact: true });
  const base = await start.inputValue();
  const day = (offset: number) => new Date(Date.parse(base) + offset * 86400000).toISOString().slice(0, 10);
  await expect(end).toHaveValue(day(7));
  await fill("Fim", day(12));
  await save();
  await page.reload();
  await floor();
  await expect(start).toHaveValue(day(13));
  await expect(end).toHaveValue(day(26));
  await page.keyboard.press("Escape");
  await tile();
  await expect(start).toHaveValue(day(27));
  await expect(end).toHaveValue(day(41));
  await page.keyboard.press("Escape");
  await inspect();
  const dependency = dialog.getByRole("checkbox", { name: /Aplicar azulejos e rejunte/ });
  await dependency.check();
  await dialog.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText(/circular/);
  await page.reload();
  await inspect();
  await expect(dependency).not.toBeChecked();
  await expect(end).toHaveValue(day(12));
});
