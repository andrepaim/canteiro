import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { connectors, setupProject } from "../agent-fixture.ts";
import { startServer } from "../server.ts";

type Setup = Awaited<ReturnType<typeof setupProject>>;

type Scenario =
  | "compare"
  | "editors"
  | "disabled"
  | "conventional"
  | "due"
  | "offline"
  | "forged"
  | "action"
  | "plan"
  | "scheduled";

async function withAssistant(
  page: Page,
  mode: Scenario,
  run: (host: string, setup: Setup, calls: () => Promise<string>) => Promise<void>,
) {
  const dir = await mkdtemp(join(tmpdir(), "canteiro-assistant-"));
  const password = randomUUID();
  const scheduled = mode === "scheduled";
  if (scheduled) await writeFile(join(dir, "wacli"), connectors("progress"), { mode: 0o700 });
  const path = join(dir, "calls");
  await writeFile(path, "");
  const server = await startServer({
    dir,
    password,
    preload: "./e2e/assistant-provider.ts",
    env: {
      CANTEIRO_UNIFIED_ASSISTANT: "1",
      CANTEIRO_AGENT: mode === "disabled" || mode === "conventional" ? "0" : "1",
      ...(mode !== "disabled" ? { CANTEIRO_OPENAI_KEY: "fixture-only", CANTEIRO_OPENAI_MODEL: "fixture-model" } : {}),
      ...(scheduled ? { CANTEIRO_AGENT_SCHEDULED: "1", CANTEIRO_WACLI: "1", HOME: dir, PATH: dir } : {}),
      FIXTURE_SCENARIO: mode,
    },
  });
  const host = server.url;
  try {
    await page.context().route("https://**", (route) => route.abort());
    await expect(
      await page.request.post(`${host}/api/login`, { data: { password }, headers: { origin: host } }),
    ).toBeOK();
    await run(host, await setupProject(page, host), () => readFile(path, "utf8"));
  } finally {
    await page.context().close();
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  }
}

test("Local questions and source search stay private with Pi disabled", async ({ page }) => {
  await withAssistant(page, "disabled", async (host, setup, calls) => {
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
    await expect(page.getByRole("status").filter({ hasText: "Não encontrei uma resposta" })).toBeVisible();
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
    expect(await calls()).toBe("");
    expect((await setup.current()).workspace).toEqual(before);
  });
});

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const goal = (page: Page) => page.getByLabel("Pergunta sobre a obra");
const consent = (page: Page) => button(page, "Autorizar envio");
const alterations = (page: Page) => page.getByRole("checkbox", { name: "Preparar alterações" });

async function sendQuestion(page: Page, text: string, expected = text) {
  await expect(alterations(page)).not.toBeChecked();
  await goal(page).fill(text);
  await expect(consent(page)).toHaveCount(0);
  await goal(page).press("Enter");
  await expect(consent(page)).toBeVisible();
  const outbound = page.waitForRequest((request) => request.url().endsWith("/api/agent/requests"));
  await consent(page).press("Enter");
  expect((await outbound).postDataJSON()).toMatchObject({
    goal: expected,
    purpose: "question",
    refs: [],
    consent: true,
  });
}

async function seed(setup: Setup) {
  const { command, today } = setup;
  await command("plan.phase.save", { name: "Preparação", start: today, end: today });
  await command("plan.task.save", {
    name: "Chapisco",
    phaseId: setup.project().planning.phases[0].id,
    start: today,
    end: today,
    progress: 15,
  });
  await command("finance.bill.add", {
    name: "Guindaste",
    party: "Locadora",
    amount: 125000,
    due: today,
    reimbursable: false,
  });
}

async function readings(setup: Setup, keys: string[], scheduled = false) {
  for (const [version, key] of keys.entries()) {
    await setup.post(`agent/permissions/${key}`, {
      projectId: setup.project().id,
      version,
      rule: { mode: "read", ...(scheduled ? { scheduled: true } : {}) },
    });
  }
}

test("Due dates match local facts without revealing ungranted bills", async ({ page }) => {
  await withAssistant(page, "due", async (host, setup, calls) => {
    await seed(setup);
    const id = setup.project().id;
    await readings(setup, ["tasks.read", "assistant.due.read"]);
    await setup.command("project.new", {
      name: "Outra obra",
      client: "Cliente B",
      description: "",
      address: "",
      status: "Em andamento",
      start: setup.today,
      end: setup.today,
    });
    const otherId = setup.project().id;
    await setup.command("plan.phase.save", { name: "Etapa vizinha", start: setup.today, end: setup.today });
    await setup.command("plan.task.save", {
      name: "Segredo do vizinho",
      phaseId: setup.project().planning.phases[0].id,
      start: setup.today,
      end: setup.today,
      progress: 5,
    });
    const before = (await setup.current()).workspace;
    await page.setViewportSize({ width: 360, height: 850 });
    await page.goto(`${host}/#obra/${id}/assistant`);
    const q = "O que vence até sexta?";
    await button(page, q).press("Enter");
    const local = page.locator(".ai-result");
    await expect(local).toContainText(/Chapisco.*15%/);
    await expect(local).toContainText(/Guindaste.*1\.250,00/);
    const lines = await local.locator("li").allTextContents();
    await expect(page.getByRole("button", { name: /Continuar com IA|Usar IA|^Local$/ })).toHaveCount(0);
    await expect(goal(page)).toHaveValue("");
    expect(await calls()).toBe("");
    const followup = "Detalhe isso por prazo";
    const combined = followup + "\n\nPergunta anterior: " + q;
    await goal(page).fill(followup);
    await goal(page).press("Enter");
    await expect(consent(page)).toBeVisible();
    await button(page, "Remover pergunta anterior").click();
    await expect(consent(page)).toHaveCount(0);
    await goal(page).press("Enter");
    await button(page, "Cancelar").click();
    expect(await calls()).toBe("");
    await button(page, q).click();
    await sendQuestion(page, followup, combined);
    const results = page.locator("article.op-inset");
    await expect(results.first()).toContainText("Somente tarefas", { timeout: 10000 });
    await expect(results.first()).toContainText(lines[0]);
    await expect(results.first()).not.toContainText(/Guindaste|1\.250,00/);
    expect(await calls()).toBe("compute\nwithout-bill\n");
    await expect(page.getByLabel("Pergunta sobre a obra")).toBeVisible();
    await expect(goal(page)).toHaveValue("");
    await expect(consent(page)).toHaveCount(0);
    await expect(page.getByRole("log", { name: "Conversa" }).locator(".conversation-reply")).toHaveCount(3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await setup.post("agent/permissions/bills.read", { projectId: id, version: 2, rule: { mode: "read" } });
    await page.reload();
    await expect(results.first()).toContainText("Cálculo desatualizado");
    await expect(results.first()).not.toContainText("Chapisco");
    await button(page, "Recalcular").click();
    await expect(goal(page)).toHaveValue(combined);
    await sendQuestion(page, combined);
    for (const line of lines) await expect(results.last()).toContainText(line, { timeout: 10000 });
    expect(await calls()).toBe("compute\nwithout-bill\ncompute\nwith-bill\n");
    await page.reload();
    await expect(results.last()).toContainText(lines[1]);
    await page.goto(`${host}/#obra/${otherId}/assistant`);
    await expect(page.locator(".page-head")).toContainText("Outra obra");
    await expect(page.getByLabel("Pergunta sobre a obra")).toHaveValue("");
    await expect(results).toHaveCount(0);
    await button(page, q).click();
    await expect(local).toContainText("Segredo do vizinho");
    await expect(local).not.toContainText(/Chapisco|Guindaste/);
    expect((await setup.current()).workspace).toEqual(before);
  });
});

test("Read-only turns refuse forged proposals and preserve the workspace", async ({ page }) => {
  await withAssistant(page, "forged", async (host, setup, calls) => {
    await seed(setup);
    const projectId = setup.project().id;
    await readings(setup, ["tasks.read", "assistant.due.read"]);
    await setup.post("agent/permissions/diary.private", { projectId, version: 2, rule: { mode: "review" } });
    const before = (await setup.current()).workspace;
    await page.goto(`${host}/#obra/${projectId}/assistant`);
    await goal(page).fill("Registre no diário");
    await alterations(page).check();
    await goal(page).press("Enter");
    await expect(consent(page)).toBeVisible();
    await button(page, "O que vence até sexta?").click();
    await expect(consent(page)).toHaveCount(0);
    await sendQuestion(page, "Detalhe os prazos até sexta");
    await expect(page.locator("article.op-inset")).toContainText("Falha", { timeout: 10000 });
    await expect(button(page, "Aprovar e aplicar")).toHaveCount(0);
    expect(await calls()).toBe("compute\nfinding\n");
    expect((await setup.current()).workspace).toEqual(before);
  });
});

test("A calculated plan opens the local editor and only an owner can apply it", async ({ page }) => {
  await withAssistant(page, "plan", async (host, setup, calls) => {
    await readings(setup, ["assistant.draftPlan.read"]);
    const before = (await setup.current()).workspace;
    await page.goto(`${host}/#obra/${setup.project().id}/assistant`);
    await page.locator("main .tabs").getByRole("button", { name: "Perguntar" }).click();
    await sendQuestion(page, "Pintar 36 m² de parede na sala e trocar 3 tomadas");
    await button(page, "Revisar plano").click();
    await expect(page.getByRole("heading", { name: "Revise o plano sugerido" })).toBeVisible();
    const apply = button(page, "Aplicar plano");
    await expect(apply).toBeDisabled();
    const reviewed = page.getByLabel("Revisei as quantidades");
    await reviewed.check();
    await page.getByLabel("Profissional", { exact: true }).first().fill("Júlia");
    await expect(reviewed).not.toBeChecked();
    expect((await setup.current()).workspace).toEqual(before);
    await reviewed.check();
    await apply.click();
    await expect(page).toHaveURL(/budget$/);
    await page.reload();
    const after = (await setup.current()).workspace;
    expect(after.revision).toBe(before.revision + 1);
    const p = after.projects[0];
    expect(p.planning.phases.map((phase) => phase.name)).toEqual([
      "Preparação • sala",
      "Remoção",
      "Elétrica",
      "Pintura",
      "Entrega",
    ]);
    expect(p.planning.workers.some((worker) => worker.name === "Júlia")).toBe(true);
    expect(p.planning.materials.find((m) => m.name === "Tomada com espelho")?.quantity).toBe(3);
    expect(p.finance.payments).toHaveLength(0);
    expect(await calls()).toBe("compute\nfinding\n");
  });
});

test("An interrupted assistant turn recovers locally without resending", async ({ page }) => {
  await withAssistant(page, "offline", async (host, setup, calls) => {
    await seed(setup);
    await readings(setup, ["tasks.read", "assistant.due.read"]);
    const before = (await setup.current()).workspace;
    await page.goto(`${host}/#obra/${setup.project().id}/assistant`);
    const q = "O que vence até sexta?";
    await sendQuestion(page, "Detalhe os prazos até sexta");
    await expect(page.locator("article.op-inset")).toContainText("Falha", { timeout: 10000 });
    await page.reload();
    await expect(page.locator("article.op-inset")).toContainText("Falha");
    await button(page, q).click();
    await expect(page.locator(".ai-result")).toContainText("Chapisco");
    expect(await calls()).toBe("compute\n");
    expect((await setup.current()).workspace).toEqual(before);
  });
});

test("Scheduled permissions stay unavailable unless the server allows them", async ({ page }) => {
  await withAssistant(page, "due", async (host, setup, calls) => {
    await readings(setup, ["tasks.read"]);
    const projectId = setup.project().id;
    await page.goto(`${host}/#obra/${projectId}/connections`);
    await page.locator(".op > summary").filter({ hasText: "Permissões por ação" }).click();
    await button(page, "Configurar Calcular prazos").click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Modo de acesso").selectOption("read");
    await expect(dialog.getByLabel("Permitir em buscas agendadas")).toBeDisabled();
    const response = await page.request.post(`${host}/api/agent/permissions/assistant.due.read`, {
      headers: { origin: host },
      data: { projectId, version: 1, rule: { mode: "read", scheduled: true } },
    });
    expect(response.status()).toBe(403);
    await button(page, "Salvar permissão").click();
    await button(page, "Confirmar alteração").click();
    await expect(dialog).toBeHidden();
    const permissions = await page.request.get(`${host}/api/agent/permissions?projectId=${projectId}`);
    const { rules } = await permissions.json();
    expect(rules["assistant.due.read"].mode).toBe("read");
    expect(rules["assistant.due.read"].scheduled).toBeFalsy();
    expect(await calls()).toBe("");
  });
});

test("Agent tools and conventional AI require separate authorization", async ({ page }) => {
  await withAssistant(page, "conventional", async (host, setup, calls) => {
    await seed(setup);
    const before = (await setup.current()).workspace;
    await page.goto(`${host}/#obra/${setup.project().id}/assistant`);
    await page.getByLabel("Pergunta sobre a obra").fill("Como está o chapisco?");
    await page.getByText(/Consultar fontes da obra/).click();
    await page.getByRole("checkbox", { name: /Chapisco/ }).check();
    const submit = button(page, "Perguntar com fontes");
    await expect(submit).toBeDisabled();
    await expect(button(page, "Usar IA")).toHaveCount(0);
    expect(await calls()).toBe("");
    await page.getByLabel(/Autorizo enviar a pergunta/).check();
    await submit.click();
    await expect(page.getByText("Chapisco em andamento", { exact: true })).toBeVisible();
    await page.getByText(/Conferir evidências/).click();
    await expect(page.getByText(/Chapisco · 15%/).last()).toBeVisible();
    expect(await calls()).toBe("cited\n");
    expect((await setup.current()).workspace).toEqual(before);
  });
});

test("A scheduled computation reads queued evidence once without posting", async ({ page }) => {
  test.skip(process.platform === "win32", "Uses POSIX fixture executable.");
  await withAssistant(page, "scheduled", async (host, setup, calls) => {
    await seed(setup);
    const projectId = setup.project().id;
    await setup.command("connection.bind", { id: "obra@g.us", kind: "group", person: "project", name: "Equipe" });
    await setup.command("automation.rules", {
      interval: 60,
      chats: ["obra@g.us"],
      account: "",
      kinds: [],
      sync: false,
      voice: false,
      ai: true,
      autoSupplier: "",
    });
    await readings(setup, ["messages.read", "tasks.read", "assistant.due.read"], true);
    async function collect() {
      await page.goto(`${host}/#obra/${projectId}/inbox`);
      const done = page.waitForResponse((r) => r.url().endsWith("/api/ai/collect"));
      await button(page, "Buscar novidades").click();
      expect((await done).ok()).toBe(true);
    }
    await collect();
    await expect.poll(calls, { timeout: 10000 }).toBe("source\ncompute\nfinding\n");
    await page.goto(`${host}/#obra/${projectId}/assistant`);
    const result = page.locator("article.op-inset");
    await expect(result).toContainText("Agendado");
    await expect(result).toContainText("Somente tarefas");
    await expect(result).toContainText("Chapisco");
    await expect(result).not.toContainText("Guindaste");
    await collect();
    await page.goto(`${host}/#obra/${projectId}/assistant`);
    await expect(result).toHaveCount(1);
    const project = (await setup.current()).workspace.projects[0];
    expect(project.automation?.queue).toHaveLength(1);
    expect(project.inbox.entries).toHaveLength(0);
    expect(project.planning.tasks[0].progress).toBe(15);
    expect(project.finance.payments).toHaveLength(0);
    expect(await calls()).toBe("source\ncompute\nfinding\n");
  });
});

test("A unified action recovers a lost response and still needs owner review", async ({ page }) => {
  await withAssistant(page, "action", async (host, setup, calls) => {
    await seed(setup);
    const projectId = setup.project().id;
    await readings(setup, ["tasks.read", "assistant.due.read"]);
    await setup.post("agent/permissions/diary.private", { projectId, version: 2, rule: { mode: "review" } });
    const before = (await setup.current()).workspace;
    await page.goto(`${host}/#obra/${projectId}/assistant`);
    let submissions = 0;
    await page.route("**/api/agent/requests", async (route) => {
      submissions++;
      expect(route.request().postDataJSON().purpose).toBe("action");
      expect((await route.fetch()).ok()).toBe(true);
      // The server accepted this turn but the browser missed its response.
      await route.abort("failed");
    });
    await goal(page).fill("Confira os prazos e registre Inspeção agendada no diário privado");
    await goal(page).press("Enter");
    await expect(consent(page)).toBeVisible();
    await alterations(page).check();
    await expect(consent(page)).toHaveCount(0);
    await goal(page).press("Enter");
    await consent(page).click();
    await expect(page.getByLabel("Pergunta sobre a obra")).toBeVisible();
    const result = page.locator("article.op-inset");
    await expect(result).toContainText("Aguardando aprovação", { timeout: 10000 });
    await expect(result).toContainText("Chapisco");
    expect((await setup.current()).workspace).toEqual(before);
    await page.reload();
    await expect(result).toHaveCount(1);
    await button(page, "Aprovar e aplicar").click();
    await expect(result).toContainText("Aplicado");
    const after = (await setup.current()).workspace;
    expect(after.revision).toBe(before.revision + 1);
    expect(after.projects[0].site.notes).toMatchObject([{ text: "Inspeção agendada", published: false }]);
    expect(submissions).toBe(1);
    expect(await calls()).toBe("compute\nfinding\n");
  });
});

test("Assisted previews reopen the correct mobile editors without applying changes", async ({ page }) => {
  await withAssistant(page, "editors", async (host, setup) => {
    await seed(setup);
    const editors = {
      delayPreview: "Revisar atraso",
      diaryPreview: "Preparar diário privado",
      scopePreview: "Revisar escopo",
      enquiryPreview: "Revisar orçamento",
      weeklyReport: "Revisar mensagem semanal",
    };
    await readings(setup, [
      "schedule.read",
      "tasks.read",
      "workers.read",
      "materials.read",
      "inbox.read",
      "reports.read",
      ...Object.keys(editors).map((op) => "assistant." + op + ".read"),
    ]);
    const before = (await setup.current()).workspace;
    await page.setViewportSize({ width: 360, height: 820 });
    await page.goto(host + "/#obra/" + setup.project().id + "/assistant");
    for (const [operation, name] of Object.entries(editors)) {
      await sendQuestion(page, operation + " Pintar cozinha");
      await expect(button(page, name)).toBeVisible({ timeout: 10000 });
    }
    await page.reload();
    for (const name of Object.values(editors)) {
      await button(page, name).click();
      const editor = page.getByRole("dialog");
      await expect(editor).toBeVisible();
      expect(await editor.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
      await page.keyboard.press("Escape");
      await expect(editor).toBeHidden();
    }
    expect((await setup.current()).workspace).toEqual(before);
  });
});

test("One conversation combines a typed deadline, a cash comparison and another direct question", async ({ page }) => {
  await withAssistant(page, "compare", async (host, setup, calls) => {
    await seed(setup);
    await readings(setup, [
      "tasks.read",
      "bills.read",
      "finance.read",
      "assistant.due.read",
      "assistant.cashForecast.read",
    ]);
    const before = (await setup.current()).workspace;
    await page.goto(host + "/#obra/" + setup.project().id + "/assistant");
    const q = "O que vence até sexta?";
    await goal(page).fill(q);
    await goal(page).press("Enter");
    const thread = page.getByRole("log", { name: "Conversa" });
    await expect(thread).toContainText(/Guindaste.*1\.250,00/);
    await expect(consent(page)).toHaveCount(0);
    expect(await calls()).toBe("");
    const followup = "Compare isso com o caixa dos próximos 30 dias.";
    await sendQuestion(page, followup, followup + "\n\nPergunta anterior: " + q);
    const cards = thread.locator(".op-effect");
    await expect(cards).toHaveCount(2, { timeout: 10000 });
    await expect(cards.first()).toContainText(/Guindaste.*1\.250,00/);
    await expect(cards.last()).toContainText(/Variação de caixa.*-R.*1\.250,00/);
    await expect(thread.locator(".conversation-reply .eyebrow")).toHaveText(["Assistente", "Assistente"]);
    await expect(thread).not.toContainText(/Cálculo local|Com IA|Operador da obra/);
    await goal(page).fill("Qual o avanço?");
    await goal(page).press("Enter");
    await expect(thread).toContainText("Avanço físico");
    await expect(thread.locator(".conversation-turn")).toHaveCount(3);
    expect(await calls()).toBe("due\ncashForecast\nfinding\n");
    expect((await setup.current()).workspace).toEqual(before);
  });
});
