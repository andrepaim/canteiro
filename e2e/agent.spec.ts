import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { expect, type Page, test } from "@playwright/test";
import type { Workspace } from "../src/domain/types.ts";

// Fixed sync timestamp across all connector calls, even across midnight.
function connectors() {
  const syncedAt = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const day = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  return `#!${process.execPath}
const args = process.argv.slice(2), now = "${syncedAt}", date = "${day}T15:00:00Z"
const send = data => console.log(JSON.stringify(data))
const reply = data => send({success:true,data})
if (!args.includes("--read-only")) process.exit(1)
if (process.argv[1].endsWith("wacli")) {
  if (args.includes("doctor")) reply({authenticated:true,session_revoked:false,store:{messages:2,chats:1,last_sync_at:now}})
  else if (args.includes("messages") && args.includes("obra@g.us")) {
    const base = {ChatJID:"obra@g.us",SenderJID:"cliente@lid",SenderName:"Cliente",Timestamp:date,FromMe:false,
      IsForwarded:false,ReactionToID:"",MediaType:"",MediaCaption:"",Filename:"",MimeType:"",LocalPath:"",
      Edited:false,Revoked:false,DeletedForMe:false}
    reply({messages:[{...base,MsgID:"m1",Text:"Paguei o frete da cozinha."},
      {...base,MsgID:"m2",Text:"mensagem privada"}],page:{has_more:false,next_cursor:null},source:{last_sync_at:now}})
  } else process.exit(1)
} else if (args.includes("status")) send({accounts:1,readOnly:{turnedOnBy:"--read-only"},latestSync:{status:"completed",completedAt:now}})
else if (args.includes("transaction") && args.includes("conta-obra"))
  send({limit:500,offset:0,total:1,rows:[{id:"bank-abc",date:new Date(date).toISOString(),amount:150,transactionType:"DEBIT",
    currency:"BRL",status:"POSTED",isForecast:0,accountId:"conta-obra",description:"Entrega",importedDescription:"PIX Frete",
    counterparty:"Sol Transportes",accountType:"BANK",rail:null,classification:null}]})
else if (args.includes("schema")) send({tables:[{name:"accounts",columns:[{name:"id"},{name:"name"}]}]})
else if (args.includes("query")) send({truncated:false,rows:[{name:"Conta Obras",id:"conta-obra"}]})
else process.exit(1)
`;
}

async function withAgent(page: Page, suspend: boolean, run: (host: string, dir: string) => Promise<void>) {
  test.skip(process.platform === "win32", "Fixture executables use POSIX shebangs.");
  const dir = await mkdtemp(join(tmpdir(), "canteiro-agent-"));
  const password = randomUUID();
  const exe = connectors();
  await Promise.all(["saldo", "wacli"].map((name) => writeFile(join(dir, name), exe, { mode: 0o700 })));
  const child = spawn(process.execPath, ["--import", "./e2e/agent-provider.ts", "src/server/start.ts"], {
    env: {
      HOME: dir,
      PATH: dir,
      PORT: "0",
      CANTEIRO_DATA: dir,
      CANTEIRO_PASSWORD: password,
      CANTEIRO_AGENT: "1",
      CANTEIRO_WACLI: "1",
      CANTEIRO_SALDO: "1",
      CANTEIRO_OPENAI_KEY: "fixture-only",
      CANTEIRO_OPENAI_MODEL: "fixture-model",
      SUSPEND: suspend ? "1" : "0",
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const exited = once(child, "exit");
  try {
    let host = "";
    for await (const line of createInterface({ input: child.stdout })) {
      const found = line.match(/http:\/\/127\.0\.0\.1:\d+/);
      if (found) {
        host = found[0];
        break;
      }
    }
    expect(host).toBeTruthy();
    await page.context().route("https://**", (route) => route.abort());
    await expect(
      await page.request.post(`${host}/api/login`, { data: { password }, headers: { origin: host } }),
    ).toBeOK();
    await run(host, dir);
  } finally {
    if (child.exitCode === null) child.kill("SIGTERM");
    await exited;
    await rm(dir, { recursive: true, force: true });
  }
}

async function prepare(page: Page, host: string) {
  const post = async (path: string, data: unknown) => {
    const response = await page.request.post(`${host}/api/${path}`, { data, headers: { origin: host } });
    await expect(response).toBeOK();
    return response.json();
  };
  const current = async (): Promise<{ workspace: Workspace; today: string }> =>
    (await page.request.get(`${host}/api/workspace`)).json();
  let { workspace, today } = await current();
  const command = async (type: string, data: unknown) => {
    const result = await post("command", {
      type,
      data,
      projectId: workspace.projects[0]?.id ?? "",
      key: randomUUID(),
      revision: workspace.revision,
    });
    workspace = result.workspace;
  };
  await command("project.new", {
    name: "Obra em Santos",
    client: "Cliente",
    address: "",
    start: today,
    end: today,
    description: "client@example.test",
    status: "Em andamento",
  });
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
  const project = workspace.projects[0];
  expect(await post("ai/collect", { projectId: project.id, revision: workspace.revision })).toMatchObject({ count: 3 });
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
      await withAgent(page, false, async (host, dir) => {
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
  await withAgent(page, true, async (host, dir) => {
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
