import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { connectors, setupProject } from "../agent-fixture.ts";
import { startServer } from "../server.ts";

async function install(
  page: Page,
  run: (host: string, restart: () => Promise<{ host: string; page: Page }>) => Promise<void>,
  withMessages = false,
) {
  const dir = await mkdtemp(join(tmpdir(), "canteiro-operator-"));
  const password = randomUUID();
  if (withMessages) await writeFile(join(dir, "wacli"), connectors("progress"), { mode: 0o700 });
  let current = page;
  const start = async () => {
    const server = await startServer({
      dir,
      password,
      preload: "./e2e/operator-provider.ts",
      env: {
        ...(withMessages ? { PATH: dir, HOME: dir, CANTEIRO_WACLI: "1" } : {}),
        CANTEIRO_AGENT: "1",
        CANTEIRO_OPENAI_KEY: "fixture-only",
        CANTEIRO_OPENAI_MODEL: "fixture-model",
      },
    });
    const origin = server.url;
    await expect(
      await current.request.post(`${origin}/api/login`, { data: { password }, headers: { origin } }),
    ).toBeOK();
    return server;
  };
  let server = await start();
  try {
    await run(server.url, async () => {
      // Release Chromium's connections before graceful shutdown. Reopen in
      // a fresh authenticated context so the check also rules out cached state.
      const browser = current.context().browser();
      if (!browser) throw Error("Missing browser for restart");
      await current.context().close();
      await server.stop();
      current = await browser.newPage();
      server = await start();
      return { host: server.url, page: current };
    });
  } finally {
    await current.context().close();
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  }
}
async function permissions(page: Page, host: string, id: string) {
  await page.goto(`${host}/#obra/${id}/connections`);
  await page.locator(".op > summary").filter({ hasText: "Permissões por ação" }).click();
}
async function edit(page: Page, label: string, mode: string) {
  await page.getByRole("button", { name: `Configurar ${label}`, exact: true }).click();
  const modal = page.getByRole("dialog");
  await modal.getByLabel("Modo de acesso").selectOption(mode);
  return modal;
}
async function save(page: Page) {
  const modal = page.getByRole("dialog");
  await modal.getByText("Salvar permissão", { exact: true }).click();
  await modal.getByText("Confirmar alteração", { exact: true }).click();
  await expect(modal).toBeHidden();
}
test("Operator permissions · independent receipt rules, simulation and project isolation", async ({
  page: original,
}) => {
  await install(original, async (host, restart) => {
    let page = original;
    const setup = await setupProject(page, host);
    const first = setup.project().id;
    await setup.command("project.new", {
      name: "Obra B",
      client: "Cliente",
      address: "",
      start: setup.today,
      end: setup.today,
      description: "",
      status: "Em andamento",
    });
    const second = setup.project().id;
    await page.clock.setFixedTime(new Date("2026-04-07T15:00:00Z"));
    await permissions(page, host, first);
    for (const name of ["Consultar pedidos", "Consultar fornecedores"]) {
      await edit(page, name, "read");
      await save(page);
    }
    const overnight = await edit(page, "Registrar entrega total", "review");
    await overnight.getByLabel("Início do período").fill("21:00");
    await overnight.getByText("Salvar permissão", { exact: true }).click();
    await expect(overnight.getByRole("alert")).toContainText("dois horários");
    await overnight.getByLabel("Fim do período").fill("05:00");
    await save(page);
    await page.setViewportSize({ width: 360, height: 850 });
    const modal = await edit(page, "Registrar entrega parcial", "auto");
    await modal.getByLabel("Valor máximo").fill("650,90");
    await modal.getByLabel("Total por dia").fill("900,00");
    await modal.getByLabel("Quantidade máxima").fill("25");
    await modal.getByLabel("Ações por dia").fill("2");
    await modal.getByText("Simular condições").click();
    await modal.getByLabel("Quantidade de teste").fill("26");
    await modal.getByRole("button", { name: "Simular" }).click();
    await expect(modal.getByRole("status")).toBeVisible();
    await expect(modal.getByRole("status")).not.toContainText("Execução automática");
    await expect.poll(() => modal.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await save(page);
    const restarted = await restart();
    const next = restarted.host;
    page = restarted.page;
    await page.clock.setFixedTime(new Date("2026-04-07T15:00:00Z"));
    await page.setViewportSize({ width: 360, height: 850 });
    await permissions(page, next, first);
    await page.getByLabel("Buscar ação").fill("entrega");
    const row = (title: string) => page.locator(".op-rule").filter({ hasText: title });
    await expect(row("Registrar entrega parcial")).toContainText("Automático com condições");
    await expect(row("Registrar entrega parcial")).toContainText("650,90");
    await expect(row("Registrar entrega total")).toContainText("Pedir aprovação");
    await expect(row("Registrar entrega total")).toContainText("Fora do horário autorizado");
    await expect(row("Registrar entrega total")).toContainText("21:00–05:00");
    await row("Registrar entrega total")
      .getByRole("button", { name: /^Pausar/ })
      .press("Enter");
    await page.getByRole("dialog").getByText("Confirmar alteração", { exact: true }).press("Enter");
    await expect(row("Registrar entrega total")).not.toContainText("Pedir aprovação");
    const resume = await edit(page, "Registrar entrega total", "review");
    await expect(resume.getByLabel("Início do período")).toHaveValue("21:00");
    await expect(resume.getByLabel("Fim do período")).toHaveValue("05:00");
    await page.keyboard.press("Escape");
    await expect(row("Registrar entrega parcial")).toContainText("Automático com condições");
    await page.getByLabel("Buscar ação").fill("");
    await edit(page, "Consultar fornecedores", "off");
    await save(page);
    await expect(row("Registrar entrega parcial")).toContainText("Desativado");
    await permissions(page, next, second);
    await expect(row("Registrar entrega parcial")).toContainText("Desativado");
    await expect(row("Registrar entrega parcial")).not.toContainText("650,90");
    await page.getByLabel("Buscar ação").fill("Aprovar proposta");
    await expect(row("Aprovar proposta")).toContainText("Somente pessoa");
    await expect(row("Aprovar proposta").getByRole("button", { name: /Configurar/ })).toHaveCount(0);
  });
});
test("Operator · Pi request, private preview, correction and approval", async ({ page }) => {
  await install(page, async (host) => {
    const setup = await setupProject(page, host);
    const id = setup.project().id;
    await permissions(page, host, id);
    await edit(page, "Criar registro privado", "review");
    await save(page);
    await page.goto(`${host}/#obra/${id}/assistant`);
    const panel = page.locator("details.op");
    await panel.getByLabel("O que deseja fazer nesta obra?").fill("Registre no diário que a pintura começou");
    await expect(panel.getByRole("button", { name: "Enviar pedido" })).toBeDisabled();
    await panel.getByLabel(/Autorizo enviar este pedido/).check();
    await panel.getByRole("button", { name: "Enviar pedido" }).click();
    await expect(panel.getByText("Pintura iniciada", { exact: true })).toBeVisible();
    expect((await setup.current()).workspace.projects[0].site.notes).toHaveLength(0);
    await page.setViewportSize({ width: 360, height: 850 });
    await page.goto(`${host}/#obra/${id}/inbox`);
    await panel.getByRole("button", { name: "Ajustar proposta" }).click();
    const d = page.getByRole("dialog");
    await d.getByLabel("Texto", { exact: true }).fill("Pintura iniciada no quarto");
    await d.getByRole("button", { name: "Recalcular prévia" }).click();
    await expect(panel.getByText("Pintura iniciada no quarto")).toBeVisible();
    await panel.getByRole("button", { name: "Aprovar e aplicar" }).click();
    await expect(panel.getByText("Aprovar e aplicar")).toHaveCount(0);
    const notes = (await setup.current()).workspace.projects[0].site.notes;
    expect(notes).toMatchObject([{ text: "Pintura iniciada no quarto", published: false }]);
    await page.goto(`${host}/#obra/${id}/history`);
    await panel.locator("> summary").click();
    await expect(panel.getByText("Aplicado", { exact: true })).toBeVisible();
  });
});
test("Operator · apply an evidenced diary entry only after enabling automation", async ({ page }) => {
  test.skip(process.platform === "win32", "Uses POSIX fixture executable.");
  await install(
    page,
    async (host) => {
      const setup = await setupProject(page, host);
      const id = setup.project().id;
      await setup.command("connection.bind", { id: "obra@g.us", kind: "group", person: "project", name: "Equipe" });
      await setup.command("automation.rules", {
        interval: 0,
        chats: ["obra@g.us"],
        account: "",
        kinds: [],
        sync: false,
        voice: false,
        ai: false,
        autoSupplier: "",
      });
      expect(await setup.post("ai/collect", { projectId: id, revision: setup.revision() })).toMatchObject({ count: 1 });
      await permissions(page, host, id);
      await edit(page, "Consultar mensagens do WhatsApp", "read");
      await save(page);
      const d = await edit(page, "Criar registro privado", "auto");
      await d.getByLabel("Ações por dia").fill("1");
      await d.getByLabel("Dias anteriores ao registro").fill("3");
      await d.getByLabel("WhatsApp", { exact: true }).check();
      await save(page);
      const panel = page.locator("details.op");
      async function send() {
        await page.goto(`${host}/#obra/${id}/assistant`);
        await panel.getByLabel("O que deseja fazer nesta obra?").fill("Registre no diário a mensagem selecionada");
        await panel.getByText(/Evidências deste pedido/).click();
        await panel.getByLabel(/Elétrica ficou em 70%/).check();
        await panel.getByLabel(/Autorizo enviar este pedido/).check();
        await panel.getByRole("button", { name: "Enviar pedido" }).click();
      }
      await send();
      await expect(panel.getByText("Aguardando aprovação", { exact: true })).toBeVisible();
      expect((await setup.current()).workspace.projects[0].site.notes).toHaveLength(0);
      await panel.getByRole("button", { name: "Descartar proposta" }).click();
      await expect(panel.getByText("Descartado", { exact: true })).toBeVisible();
      await permissions(page, host, id);
      await panel.getByLabel(/Modo de teste/).uncheck();
      await panel.getByLabel(/Autorizo a execução sem aprovação/).check();
      await panel.getByRole("button", { name: "Salvar execução" }).click();
      await expect(panel.getByText("Execução atualizada.")).toBeVisible();
      await send();
      await expect(panel.getByText("Aplicado", { exact: true })).toBeVisible();
      expect((await setup.current()).workspace.projects[0].site.notes).toMatchObject([
        { text: "Elétrica ficou em 70%", published: false },
      ]);
    },
    true,
  );
});

test("Operator · selected PDF becomes a private draft and opens in the owner review wizard", async ({ page }) => {
  await install(page, async (host) => {
    const setup = await setupProject(page, host);
    const id = setup.project().id;
    const upload = await page.request.post(`${host}/api/files/${id}?revision=${setup.revision()}`, {
      headers: { origin: host },
      multipart: {
        file: {
          name: "contract.pdf",
          mimeType: "application/pdf",
          buffer: await readFile("e2e/fixtures/contract.pdf"),
        },
      },
    });
    await expect(upload).toBeOK();
    await permissions(page, host, id);
    await edit(page, "Consultar Arquivos", "read");
    await save(page);
    await edit(page, "Importar contrato como rascunho", "review");
    await save(page);
    await edit(page, "Encaminhar contrato para aplicação", "review");
    await save(page);
    const panel = page.locator("details.op");
    async function send(goal: string) {
      await page.goto(`${host}/#obra/${id}/assistant`);
      await panel.getByLabel("O que deseja fazer nesta obra?").fill(goal);
      await panel.getByText(/Evidências deste pedido/).click();
      await panel.getByLabel(/contract.pdf/).check();
      await panel.getByLabel(/Autorizo enviar este pedido/).check();
      await panel.getByRole("button", { name: "Enviar pedido" }).click();
    }
    await send("Prepare o contrato selecionado");
    await panel.getByRole("button", { name: "Aprovar e aplicar" }).click();
    const link = panel.getByRole("link", { name: "Conferir contrato em Arquivos" });
    await link.click();
    const first = page.getByRole("dialog").getByLabel("Etapa 1", { exact: true });
    await expect(first).toHaveValue("Demolição");
    const url = page.url();
    await page.keyboard.press("Escape");
    await send("Encaminhe o contrato para minha revisão");
    await expect(link).toHaveCount(2);
    await link.first().click();
    await expect(first).toHaveValue("Demolição");
    expect(page.url()).toBe(url);
    expect((await setup.current()).workspace.projects[0].planning.phases).toHaveLength(0);
  });
});
