import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { setupProject, withAgent } from "./agent-fixture.ts";

async function prepare(page: Page, host: string) {
  const setup = await setupProject(page, host);
  const { post, current, command, today } = setup;
  // Two otherwise identical bills require the selected conversation to disambiguate.
  for (const name of ["Frete da cozinha", "Frete do banheiro"])
    await command("finance.bill.add", {
      name,
      party: "Sol Transportes",
      amount: 15000,
      due: today,
      reimbursable: false,
    });
  await command("connection.bind", { id: "obra@g.us", kind: "group", person: "project", name: "Equipe" });
  await command("connection.account", { id: "conta-obra", name: "Conta Obras" });
  await command("automation.rules", {
    interval: 0,
    chats: ["obra@g.us"],
    account: "conta-obra",
    kinds: [],
    sync: false,
    voice: false,
    ai: false,
    autoSupplier: "",
  });
  const project = setup.project();
  expect(await post("ai/collect", { projectId: project.id, revision: setup.revision() })).toMatchObject({ count: 3 });
  const { token } = await post("share", { id: project.id, days: 1, revision: (await current()).workspace.revision });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto(`${host}/#obra/${project.id}/connections`);
  await page
    .getByText(/Agente da obra/)
    .first()
    .click();
  await page.getByLabel("Ativar agente nesta obra").check();
  await page.getByLabel(/Vínculos de pagamentos/).check();
  await expect(button("Salvar permissões do agente")).toBeDisabled();
  await page.getByLabel(/^Autorizo a verificação/).check();
  const saved = page.waitForResponse((r) => r.url().includes("/api/agent/") && r.request().method() === "POST");
  await button("Salvar permissões do agente").click();
  expect((await saved).ok()).toBe(true);
  await page.locator(".sidebar").getByText("Caixa de entrada").click();
  return { project, token, button, current };
}

async function investigate(page: Page) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.setViewportSize({ width: 360, height: 800 });
  await button("Investigar vínculo").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: /Saldo/ }).check();
  const consent = dialog.getByLabel(/^Autorizo o envio/);
  await consent.check();
  await dialog.getByRole("checkbox", { name: /WhatsApp.*Paguei/ }).check();
  await expect(dialog.getByRole("checkbox", { name: /mensagem privada/ })).not.toBeChecked();
  await expect(button("Iniciar investigação")).toBeDisabled();
  await expect(consent).not.toBeChecked();
  await consent.check();
  expect(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(true);
  await button("Iniciar investigação").press("Enter");
  await expect(dialog).toBeHidden();
}

for (const approve of [true, false]) {
  test(
    approve ? "only confirmation posts an investigated PIX" : "a contractor can correct and reject an investigated PIX",
    async ({ page, request }) => {
      await withAgent(page, "payment", async (host, dir) => {
        const { project, token, button, current } = await prepare(page, host);
        const client = { headers: { "x-canteiro-access": token } };
        const report = async () => {
          const response = await request.get(`${host}/api/client/report`, client);
          await expect(response).toBeOK();
          return (await response.json()).report;
        };
        const original = await report();

        await investigate(page);
        await expect(page.getByText(/Valor e contraparte conferem/).first()).toBeVisible({ timeout: 10000 });
        const evidence = page.getByRole("region", { name: "Agente da obra" });
        await expect(evidence).toContainText("Paguei o frete da cozinha.");
        await expect(evidence).not.toContainText("mensagem privada");
        expect((await request.get(`${host}/api/agent?projectId=${project.id}`, client)).status()).toBe(401);
        expect(await readFile(join(dir, "calls"), "utf8")).toBe("probe\nread\nfinding\n");
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        expect((await current()).workspace.projects[0].inbox.entries).toEqual([]);
        expect(await report()).toEqual(original);

        await page.reload();
        await button("Importar para revisão").click();
        await button("Revisar").click();
        const modal = page.getByRole("dialog");
        const link = modal.getByLabel(/Vincular ao financeiro/);
        const targetId = `cost:${project.finance.bills[0].id}`;
        await expect(link).toHaveValue(targetId);
        const pending = (await current()).workspace.projects[0];
        expect(pending.inbox.entries).toMatchObject([{ status: "Pendente", preparedBy: "agent" }]);
        expect(pending.finance.payments).toEqual([]);
        expect(await report()).toEqual(original);
        if (approve) {
          await button("Confirmar sugestão").click();
        } else {
          const alternate = `cost:${project.finance.bills[1].id}`;
          await link.selectOption(alternate);
          await expect(link).toHaveValue(alternate);
          await button("Recusar").click();
        }
        await expect(modal).toBeHidden();
        const final = (await current()).workspace.projects[0];
        expect(final.inbox.entries).toMatchObject([{ status: approve ? "Confirmada" : "Recusada" }]);
        expect(final.finance.payments).toMatchObject(
          approve ? [{ targetId, sourceId: "saldo:bank-abc", amount: 15000, direction: "out" }] : [],
        );
        expect(JSON.stringify(await report())).not.toMatch(
          /bank-abc|Valor e contraparte|mensagem privada|fixture-only|Paguei o frete/,
        );
      });
    },
  );
}

test("cancelling an in-flight investigation aborts the model call and leaves the queue intact", async ({ page }) => {
  await withAgent(page, "suspend", async (host, dir) => {
    const { button, current } = await prepare(page, host);
    const before = (await current()).workspace;
    const calls = () => readFile(join(dir, "calls"), "utf8");
    await investigate(page);
    await expect.poll(calls).toBe("probe\nread\n");
    await expect(page.getByText("Investigando", { exact: true })).toBeVisible();
    await button("Cancelar investigação").click();
    await page.getByText("Investigações anteriores (1)").click();
    await expect(page.getByText("Cancelada", { exact: true })).toBeVisible();
    await expect.poll(calls).toBe("probe\nread\naborted\n");
    await page.reload();
    await page.getByText("Investigações anteriores (1)").click();
    await expect(page.getByText("Cancelada", { exact: true })).toBeVisible();
    await expect(button("Importar para revisão")).toHaveCount(0);
    expect((await current()).workspace).toEqual(before);
  });
});
