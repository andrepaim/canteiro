import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { createWorkspace } from "../../src/domain/workspace.ts";
import { apply } from "../../src/finance/model.ts";
import { fromMovement } from "../../src/inbox/intake.ts";
import { apply as inbox } from "../../src/inbox/model.ts";
import { archive } from "../../src/server/storage.ts";
import { dayIn, jobTimeZone } from "../../vendor/work-ledger/src/core/days.ts";
import { startServer } from "../server.ts";

// Record exactly what crosses the provider boundary in a private test server.
// Never delegate a request to the network.
const provider = `
import { writeFileSync } from "node:fs";
globalThis.fetch = async (url, { body }) => {
  if (String(url) !== "https://api.openai.com/v1/responses") throw Error("Unexpected provider");
  writeFileSync(new URL("./request.json", import.meta.url), body);
  const { input, tools } = JSON.parse(body);
  const keys = tools.find(t => t.name === "consult").parameters.properties.key.enum;
  const done = input.some(i => i.type === "function_call_output");
  const output = done
    ? [{ type: "function_call", name: "submitFinding", call_id: "finish",
         arguments: JSON.stringify({ finding: { answer: "Consulta concluída", operations: [] } }) }]
    : keys.filter(key => key !== "context").map((key, i) => ({
        type: "function_call", name: "consult", call_id: "read_" + i, arguments: JSON.stringify({ key })
      }));
  return new Response("data: " + JSON.stringify({ type: "response.completed", response: { status: "completed", output } }) + "\\n\\n",
    { headers: { "Content-Type": "text/event-stream" } });
};
`;

async function install(page: Page, run: (origin: string, id: string, dir: string, token: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "canteiro-invoices-"));
  const password = randomUUID();
  const now = new Date().toISOString();
  const today = dayIn(now, jobTimeZone);
  const workspace = createWorkspace(today, randomUUID, false, true);
  const project = workspace.projects[0];
  const ctx = { workspace, project, now, today, id: randomUUID, actor: "owner" as const };
  const party = "Loja de Tintas";
  for (const [name, amount] of [
    ["Tinta azul", 3000],
    ["Verniz", 5000],
  ] as const)
    apply(ctx, "finance.bill.add", { name, party, due: today, amount, reimbursable: false });
  const bytes = Buffer.from("%PDF-1.4\n%%EOF");
  const file = { id: randomUUID(), name: "NF-privada.pdf", day: today, size: bytes.length, mime: "application/pdf" };
  project.files.push({
    ...file,
    intake: {
      hash: "hash-1",
      category: "Nota fiscal",
      description: "Compra de tinta",
      amount: 3000,
      party,
      refs: [],
      version: 1,
      original: file.name,
      authors: [party],
      saved: now,
    },
  });
  inbox(ctx, "ai.import", {
    items: [3000, 5000].map((amount) =>
      fromMovement(project, `bank-secret-${amount}`, {
        amount,
        party,
        day: today,
        direction: "out",
        memo: `PIX privado ${amount}`,
      }),
    ),
  });
  const db = archive(join(dir, "canteiro.sqlite"), () => workspace);
  db.put(project.id, file.id, file.name, file.mime, bytes);
  const token = db.issue(project.id, Date.now() + 600000);
  db.close();
  const preload = join(dir, "responses.mjs");
  await writeFile(preload, provider);
  const server = await startServer({
    dir,
    password,
    preload,
    env: { CANTEIRO_AGENT: "1", CANTEIRO_OPENAI_KEY: "fixture-only", CANTEIRO_OPENAI_MODEL: "fixture-model" },
  });
  try {
    const origin = server.url;
    await expect(await page.request.post(`${origin}/api/login`, { data: { password }, headers: { origin } })).toBeOK();
    await run(origin, project.id, dir, token);
  } finally {
    await page.context().close();
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  }
}

test("Invoices · link one matching obligation without changing the ledger", async ({ page }) => {
  await install(page, async (origin, id, _dir, token) => {
    const current = async () =>
      (await (await page.request.get(`${origin}/api/workspace`)).json()).workspace.projects[0];
    const before = await current();
    await page.goto(`${origin}/#obra/${id}/finance`);
    const accounts = page.getByRole("button", { name: "Contas", exact: true });
    await accounts.click();
    const pending = page.getByRole("heading", { name: "Notas fiscais sem vínculo" });
    await expect(pending).toBeVisible();
    const match = page.getByRole("button", { name: /^Vincular a / });
    await expect(match).toHaveCount(1);
    await expect(match).toContainText("Tinta azul");
    await match.click();
    await expect(pending).toBeHidden();
    await page.reload();
    await accounts.click();
    await expect(page.getByRole("heading", { name: "Contas da obra" })).toBeVisible();
    await expect(match).toHaveCount(0);
    const after = await current();
    expect(after.files[0].intake.linked).toBe(`cost:${before.finance.bills[0].id}`);
    expect(after.finance).toEqual(before.finance);
    const headers = { "x-canteiro-access": token };
    const report = await page.request.get(`${origin}/api/client/report`, { headers });
    await expect(report).toBeOK();
    expect(await report.text()).not.toContain("NF-privada.pdf");
    expect((await page.request.get(`${origin}/api/client/files/${after.files[0].id}`, { headers })).status()).toBe(404);
  });
});

test("Finance permissions · isolate bank evidence from accounts, payments and summary", async ({ page }) => {
  await install(page, async (origin, id, dir) => {
    const base = `${origin}/#obra/${id}/`;
    const panel = page.locator("details.op");
    async function permit(label: string, mode: string) {
      await page.getByRole("button", { name: `Configurar Consultar ${label}`, exact: true }).click();
      const modal = page.getByRole("dialog");
      await modal.getByLabel("Modo de acesso").selectOption(mode);
      await modal.getByText("Salvar permissão", { exact: true }).click();
      await modal.getByText("Confirmar alteração", { exact: true }).click();
      await expect(modal).toBeHidden();
    }
    async function ask(bank: boolean) {
      await page.goto(`${base}assistant`);
      const chat = page.getByRole("region", { name: "Conversa com o assistente" });
      await chat.getByLabel("Pergunta sobre a obra").fill(bank ? "Confira o movimento" : "Confira as contas");
      await expect(chat.getByLabel("Preparar alterações")).not.toBeChecked();
      await chat.getByText(/Evidências deste pedido/).click();
      const item = chat.getByLabel(/PIX privado 3000/);
      if (bank) await item.check();
      else await expect(item).toBeDisabled();
      await expect(chat.getByLabel(/NF-privada/)).toBeDisabled();
      await chat.getByRole("button", { name: "Enviar", exact: true }).click();
      await chat.getByRole("button", { name: "Autorizar envio" }).click();
      await expect(chat.getByText("Consulta concluída")).toHaveCount(bank ? 2 : 1);
      const body = await readFile(join(dir, "request.json"), "utf8");
      expect(body).not.toMatch(/bank-secret-|Loja de Tintas|PIX privado|NF-privada/);
      const { input } = JSON.parse(body);
      return Object.fromEntries(
        input
          .filter((i: { type: string }) => i.type === "function_call")
          .map((call: { arguments: string; call_id: string }) => [
            JSON.parse(call.arguments).key,
            JSON.parse(
              input.find((i: { output: string; call_id: string }) => i.output && i.call_id === call.call_id).output,
            ).items,
          ]),
      );
    }
    await page.goto(`${base}connections`);
    await panel.getByText(/Permissões por ação ·/).click();
    await permit("contas", "read");
    const accounts = await ask(false);
    expect(Object.keys(accounts)).toEqual(["bills.read"]);
    expect(accounts["bills.read"]).toHaveLength(2);
    await page.goto(`${base}connections`);
    await panel.getByText(/Permissões por ação ·/).click();
    await permit("contas", "off");
    await permit("pagamentos", "read");
    await permit("Financeiro", "read");
    await permit("movimentos do Saldo", "read");
    const result = await ask(true);
    expect(Object.keys(result).sort()).toEqual(["finance.read", "payments.read", "saldo.read"]);
    expect(result["finance.read"][0]).toHaveProperty("forecast30");
    expect(result["payments.read"]).toEqual([]);
    expect(result["saldo.read"]).toEqual([
      expect.objectContaining({ amount: 3000, ref: expect.stringMatching(/^R\d+$/) }),
    ]);
  });
});
