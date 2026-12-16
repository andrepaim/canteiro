import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { type FieldMode, setupProject, withAgent } from "../agent-fixture.ts";

async function prepare(page: Page, host: string, mode: FieldMode) {
  const setup = await setupProject(page, host);
  const { post, current, command, today } = setup;
  const scheduled = mode === "scheduled";
  if (mode === "delivery") {
    await command("plan.supplier.save", { name: "Cimento Teste" });
    await command("plan.material.save", { name: "Cimento", unit: "saco", quantity: 40, unitCost: 500 });
    const materialId = setup.project().planning.materials[0].id,
      supplierId = setup.project().planning.suppliers[0].id;
    await command("plan.quote.request", { materialId, supplierId });
    const quoteId = setup.project().planning.materials[0].quotes[0].id;
    await command("plan.quote.answer", { materialId, quoteId, unitCost: 500, expected: today });
    await command("plan.order.create", { materialId, quoteId, expected: today, due: today });
    await command("connection.bind", {
      id: "cliente@lid",
      kind: "dm",
      person: `supplier:${supplierId}`,
      name: "Cimento Teste",
    });
  } else {
    await command("connection.bind", { id: "obra@g.us", kind: "group", person: "project", name: "Equipe" });
    await command("plan.phase.save", { name: "Instalações", start: today, end: today });
    await command("plan.task.save", {
      name: "Elétrica",
      phaseId: setup.project().planning.phases[0].id,
      start: today,
      end: today,
      progress: 10,
    });
  }
  await command("automation.rules", {
    interval: scheduled ? 60 : 0,
    chats: [mode === "delivery" ? "cliente@lid" : "obra@g.us"],
    account: "",
    kinds: [],
    sync: false,
    voice: false,
    ai: scheduled,
    autoSupplier: "",
  });
  const project = setup.project();
  if (!scheduled)
    expect(await post("ai/collect", { projectId: project.id, revision: setup.revision() })).toMatchObject({ count: 1 });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto(`${host}/#obra/${project.id}/connections`);
  await page
    .getByText(/Agente da obra/)
    .first()
    .click();
  await page.getByLabel("Ativar agente nesta obra").check();
  await expect(page.getByLabel(/Vínculos de pagamentos/)).toBeDisabled();
  await page
    .getByLabel(
      mode === "progress" ? /Avanço de tarefas/ : mode === "delivery" ? /Entregas de materiais/ : /Acompanhamentos/,
    )
    .check();
  if (scheduled) await page.getByLabel(/Autorizar investigações automáticas/).check();
  else await expect(page.getByLabel(/Autorizar investigações automáticas/)).toBeDisabled();
  await page.getByLabel(/^Autorizo a verificação/).check();
  await page.getByLabel(/Limite diário/).fill("1");
  await expect(page.getByLabel(/^Autorizo a verificação/)).not.toBeChecked();
  await expect(button("Salvar permissões do agente")).toBeDisabled();
  await page.getByLabel(/^Autorizo a verificação/).check();
  const saved = page.waitForResponse((r) => r.url().includes("/api/agent/") && r.request().method() === "POST");
  await button("Salvar permissões do agente").click();
  expect((await saved).ok()).toBe(true);
  await page.locator(".sidebar").getByText("Caixa de entrada").click();
  return { button, current };
}

for (const mode of ["followup", "progress", "delivery", "scheduled"] as const) {
  test(`Agent review · ${mode}`, async ({ page }) => {
    await withAgent(page, mode, async (host, dir) => {
      const { button, current } = await prepare(page, host, mode);
      const d = page.getByRole("dialog");
      await page.setViewportSize({ width: 375, height: 850 });
      if (mode === "scheduled") {
        await button("Buscar novidades").click();
        await expect(page.getByText(/1 registros na fila/).first()).toBeVisible({ timeout: 5500 });
        await button("Atualizar investigações").click();
      } else {
        await button(
          mode === "delivery" ? "Conferir entrega" : mode === "progress" ? "Conferir avanço" : "Identificar pendência",
        ).click();
        await d.getByRole("radio").first().check();
        await d.getByLabel(/^Autorizo o envio/).check();
        await button("Iniciar investigação").click();
        await expect(d).toBeHidden();
      }
      await expect(page.getByText(/Evidência da visita/).first()).toBeVisible({ timeout: 8500 });
      expect(await readFile(join(dir, "calls"), "utf8")).toBe("probe\nread\nfinding\n");
      if (mode === "delivery") await page.getByLabel(/Preparar também uma pendência/).check();
      await button("Importar para revisão").click();
      await expect(button("Importar para revisão")).toHaveCount(0);
      const state = async () => (await current()).workspace.projects[0];
      const before = await state();
      expect(before.inbox.entries).toHaveLength(mode === "delivery" ? 2 : 1);
      expect(before.inbox.entries.every((e) => e.status === "Pendente")).toBe(true);
      if (mode === "delivery") expect(before.planning.materials[0].movements).toHaveLength(0);
      else expect(before.planning.tasks[0].progress).toBe(10);
      if (mode === "delivery")
        await page
          .getByRole("article")
          .filter({ hasText: /Recebimento de material/ })
          .getByRole("button", { name: "Revisar" })
          .first()
          .click();
      else await button("Revisar").click();
      if (mode === "progress") await expect(d.getByLabel(/Avanço /)).toHaveValue("70");
      else if (mode === "delivery") await expect(d).toContainText("Recebimento de material");
      else await expect(d.getByLabel("Destino")).toHaveValue("followup");
      await button("Confirmar sugestão").click();
      await expect(d).toBeHidden();
      await page.reload();
      const after = await state();
      if (mode === "progress") expect(after.planning.tasks[0].progress).toBe(70);
      else if (mode === "delivery") {
        expect(after.planning.materials[0].movements[0].quantity).toBe(20);
        expect(after.inbox.entries.filter((e) => e.status === "Pendente")).toHaveLength(1);
      } else expect(after.inbox.followups).toHaveLength(1);
      expect(after.finance.payments).toHaveLength(0);
    });
  });
}
test("Agent repeated request, then turn off and reload", async ({ page }) => {
  await withAgent(page, "followup", async (host, dir) => {
    const { button, current } = await prepare(page, host, "followup");
    for (let i = 0; i < 2; i++) {
      await button("Identificar pendência").click();
      const d = page.getByRole("dialog");
      await d.getByRole("radio").first().check();
      await d.getByLabel(/^Autorizo o envio/).check();
      await button("Iniciar investigação").click();
      await expect(d).toBeHidden();
      await expect(page.getByText(/Evidência da visita/).first()).toBeVisible({ timeout: 7500 });
      await expect(page.getByText(/1 de 1 investigações/)).toBeVisible();
    }
    expect(await readFile(join(dir, "calls"), "utf8")).toBe("probe\nread\nfinding\n");
    await button("Permissões do agente").click();
    await page.getByText(/Agente da obra · Sob demanda/).click();
    await page.getByLabel("Ativar agente nesta obra").uncheck();
    await button("Salvar permissões do agente").click();
    await expect(page.getByText(/Agente da obra · Desativado/)).toBeVisible();
    await page.reload();
    await expect(page.getByText(/Agente da obra · Desativado/)).toBeVisible();
    await page.locator(".sidebar").getByText("Caixa de entrada").click();
    await expect(page.getByRole("region", { name: "Agente da obra" })).toBeVisible();
    await expect(button("Importar para revisão")).toHaveCount(0);
    await expect(button("Identificar pendência")).toHaveCount(0);
    expect((await current()).workspace.projects[0].inbox.entries).toHaveLength(0);
  });
});
for (const pause of [true, false]) {
  test(`Real server timer with scheduled agent ${pause ? "paused" : "enabled"}`, async ({ page }) => {
    test.setTimeout(120000);
    await withAgent(page, "scheduled", async (host, dir) => {
      const { button, current } = await prepare(page, host, "scheduled");
      if (pause) {
        await button("Configurações").click();
        await page.getByLabel("Pausar todas").check();
        await button("Salvar padrões de automação").click();
        await expect(page.getByRole("status")).toHaveText("Alterações salvas");
        await page.locator(".sidebar").getByText("Caixa de entrada").click();
      }
      await expect(button("Buscar novidades")).toBeVisible();
      await expect(page.getByRole("region", { name: "Agente da obra" })).toContainText("Agendado");
      await expect(button("Importar para revisão")).toHaveCount(0);
      expect(await readFile(join(dir, "calls"), "utf8")).toBe("probe\n");
      // Wait across the server's real one-minute tick. Never trigger a manual sync.
      if (pause) {
        // The paused case must stay idle for a complete timer period.
        await new Promise((resolve) => setTimeout(resolve, 65000));
      } else {
        await expect
          .poll(() => readFile(join(dir, "calls"), "utf8"), { timeout: 80000, intervals: [1000] })
          .toBe("probe\nread\nfinding\n");
      }
      const project = (await current()).workspace.projects[0];
      const calls = await readFile(join(dir, "calls"), "utf8");
      await button("Atualizar investigações").click();
      await page.reload();
      await expect(page.getByRole("region", { name: "Agente da obra" })).toBeVisible();
      if (pause) {
        expect(project.automation?.lastRead).toBeFalsy();
        expect(calls).toBe("probe\n");
        await expect(button("Importar para revisão")).toHaveCount(0);
      } else {
        await expect(button("Importar para revisão")).toBeVisible();
        await expect(page.getByText(/Agendada ·/).first()).toBeVisible();
        expect(project.automation?.lastRead).toBeTruthy();
        expect(calls).toBe("probe\nread\nfinding\n");
      }
      expect(project.inbox.entries).toHaveLength(0);
      expect(project.finance.payments).toHaveLength(0);
    });
  });
}
