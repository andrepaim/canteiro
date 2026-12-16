import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { connectors, setupProject } from "../agent-fixture.ts";
import { startServer } from "../server.ts";

async function privateJob(
  page: Page,
  run: (host: string, setup: Awaited<ReturnType<typeof setupProject>>) => Promise<void>,
) {
  const dir = await mkdtemp(join(tmpdir(), "canteiro-settlement-"));
  const password = randomUUID();
  const credit = connectors("payment").replace('"DEBIT"', '"CREDIT"').replace("Sol Transportes", "Cliente");
  await writeFile(join(dir, "saldo"), credit, { mode: 0o700 });
  const server = await startServer({
    dir,
    password,
    preload: "./e2e/settlement-provider.ts",
    env: {
      PATH: dir,
      HOME: dir,
      CANTEIRO_SALDO: "1",
      CANTEIRO_AGENT: "1",
      CANTEIRO_OPENAI_KEY: "fixture-only",
      CANTEIRO_OPENAI_MODEL: "fixture-model",
    },
  });
  const origin = server.url;
  try {
    await expect(await page.request.post(`${origin}/api/login`, { headers: { origin }, data: { password } })).toBeOK();
    await run(origin, await setupProject(page, origin));
  } finally {
    await page.context().close();
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  }
}

test("Saldo transfer leaves the source unpaid and requires a new review at the destination", async ({ page }) => {
  await privateJob(page, async (host, setup) => {
    const { today, command, current } = setup;
    const first = setup.project().id;
    const ref = "saldo:transfer-id";
    const party = "Casa de Tintas";
    await command("ai.import", {
      items: [
        {
          origin: "Saldo",
          ref,
          author: party,
          day: today,
          text: "Pagamento",
          context: "Detalhe privado da origem",
          suggestion: {
            kind: "payment",
            direction: "out",
            day: today,
            amount: 3211,
            party,
            memo: "Entrega",
            sourceId: ref,
          },
        },
      ],
    });
    await command("project.new", {
      name: "Obra de destino",
      client: "Segundo cliente",
      address: "",
      description: "",
      status: "Em andamento",
      start: today,
      end: today,
    });
    const destination = setup.project().id;
    await command("finance.bill.add", { name: "Pintura", party, due: today, amount: 3211 });
    const target = `cost:${setup.project().finance.bills[0].id}`;
    const open = async (id: string) => {
      await page.goto(`${host}/#obra/${id}/finance`);
      await page.getByRole("button", { name: "Conferir movimento" }).click();
    };
    const dialog = page.getByRole("dialog");
    await open(first);
    await expect(dialog).toContainText("Detalhe privado da origem");
    await dialog.getByLabel("Obra do movimento").selectOption(destination);
    await expect(dialog).toContainText("Nenhuma baixa será registrada");
    await dialog.getByRole("button", { name: "Mover para revisão" }).click();
    await expect(dialog).toBeHidden();
    await page.reload();
    await page.getByRole("button", { name: "Conciliação", exact: true }).click();
    await expect(page.getByText("Nenhum movimento pendente")).toBeVisible();
    const pending = (await current()).workspace.projects;
    expect(pending.flatMap((p) => p.finance.payments)).toEqual([]);
    expect(pending[0].inbox.entries).toMatchObject([{ ref, status: "Pendente" }]);
    await open(destination);
    await expect(dialog).not.toContainText("Detalhe privado da origem");
    await expect(dialog.getByLabel("Conta 1")).toHaveValue(target);
    await expect(dialog.getByLabel("Valor 1")).toHaveValue("32,11");
    await dialog.getByRole("button", { name: "Confirmar conciliação" }).click();
    await expect(dialog).toBeHidden();
    const [job, source] = (await current()).workspace.projects;
    expect(job.finance.payments).toMatchObject([{ sourceId: ref, targetId: target, amount: 3211 }]);
    expect(source.finance.payments).toEqual([]);
  });
});

test("Saldo incoming grant stays separate and a live guest link forces review of the exact match", async ({
  page,
  browser,
}) => {
  test.skip(process.platform === "win32", "Uses a POSIX Saldo fixture.");
  await privateJob(page, async (host, setup) => {
    const { post, current, command, today } = setup;
    const projectId = setup.project().id;
    await command("finance.line.add", {
      name: "Pintura",
      mode: "fixed",
      unit: "serviço",
      quantity: 1,
      unitCost: 2000,
      unitPrice: 15000,
    });
    await command("finance.propose", { terms: "Entrega", due: today });
    await command("finance.approve", { version: 1, evidence: "Aceite confidencial" });
    await command("connection.account", { id: "conta-obra", name: "Conta Obras" });
    await command("automation.rules", {
      interval: 0,
      chats: [],
      account: "conta-obra",
      kinds: [],
      sync: false,
      voice: false,
      ai: false,
      autoSupplier: "",
    });
    expect(await post("ai/collect", { projectId, revision: setup.revision() })).toMatchObject({ count: 1 });
    const { token } = await post("share", { id: projectId, days: 1, revision: (await current()).workspace.revision });
    let version = 0;
    for (const read of ["saldo.read", "payments.read", "bills.read"]) {
      await post(`agent/permissions/${read}`, { projectId, version: version++, rule: { mode: "read" } });
    }
    await post("agent/permissions", { projectId, version, shadow: false, paused: false, dailyLimit: 2 });
    await page.goto(`${host}/#obra/${projectId}/connections`);
    await page.locator(".op > summary").filter({ hasText: "Permissões por ação" }).click();
    await page.getByRole("button", { name: "Configurar Conciliar entrada do Saldo", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Modo de acesso").selectOption("auto");
    await dialog.getByLabel("Valor máximo").fill("150,00");
    await dialog.getByLabel("Total por dia").fill("150,00");
    await dialog.getByLabel("Ações por dia").fill("1");
    await dialog.getByLabel("Saldo", { exact: true }).check();
    await dialog.getByText("Salvar permissão", { exact: true }).click();
    await dialog.getByText("Confirmar alteração", { exact: true }).click();
    await expect(dialog).toBeHidden();
    const row = (name: string) => page.locator(".op-rule").filter({ hasText: name });
    await expect(row("Conciliar entrada do Saldo")).toContainText("Automático com condições");
    await expect(row("Conciliar saída do Saldo")).toContainText("Desativado");
    const client = await browser.newPage();
    try {
      await client.goto(`${host}/#cliente/${token}`);
      const received = client.locator(".stat").filter({ hasText: "Recebido pelo contrato" }).locator("strong");
      await expect(received).toHaveText(/R\$\s*0,00/);
      await page.goto(`${host}/#obra/${projectId}/assistant`);
      const panel = page.locator("details.op");
      await panel.getByLabel("O que deseja fazer nesta obra?").fill("Concilie a entrada selecionada");
      await panel.getByText(/Evidências deste pedido/).click();
      await panel.getByRole("checkbox", { name: /^Saldo ·/ }).check();
      await panel.getByLabel(/Autorizo enviar este pedido/).check();
      await panel.getByRole("button", { name: "Enviar pedido" }).click();
      await expect(panel).toContainText("Alteração visível em um link ativo do cliente.", { timeout: 10000 });
      const apply = panel.getByRole("button", { name: "Aprovar e aplicar" });
      await expect(apply).toBeDisabled();
      expect((await current()).workspace.projects[0].finance.payments).toHaveLength(0);
      await client.reload();
      await expect(received).toHaveText(/R\$\s*0,00/);
      await panel.getByLabel(/Conferi o impacto na área do cliente/).check();
      await apply.click();
      await expect(panel.getByText("Aplicado", { exact: true })).toBeVisible();
      await client.reload();
      await expect(received).toHaveText(/R\$\s*150,00/);
      const report = await client.request.get(`${host}/api/client/report`, { headers: { "x-canteiro-access": token } });
      await expect(report).toBeOK();
      expect(await report.text()).not.toMatch(/bank-abc|conta-obra|Aceite confidencial|PIX Frete/);
      expect((await current()).workspace.projects[0].finance.payments).toMatchObject([
        { amount: 15000, direction: "in" },
      ]);
    } finally {
      await client.close();
    }
  });
});
