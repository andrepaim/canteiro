import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import type { Workspace } from "../src/domain/types.ts";
import { startServer } from "./server.ts";

export type FieldMode = "delivery" | "progress" | "followup" | "scheduled";
type Scenario = FieldMode | "payment" | "suspend";

const messages = {
  delivery: "Entreguei 20 dos 40 sacos. O restante chega sexta.",
  progress: "Elétrica ficou em 70%",
  followup: "Cotar a bancada de granito",
  scheduled: "Cotar a bancada de granito",
  payment: "Paguei o frete da cozinha.",
  suspend: "Paguei o frete da cozinha.",
};
// Fixed sync timestamp across all connector calls, even across midnight.
export function connectors(mode: Scenario) {
  const syncedAt = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const day = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const payment = mode === "payment" || mode === "suspend";
  const timestamp = payment ? `${day}T15:00:00Z` : syncedAt;
  const chat = mode === "delivery" ? "cliente@lid" : "obra@g.us";
  const texts = payment ? [messages[mode], "mensagem privada"] : [messages[mode]];
  return `#!${process.execPath}
const args = process.argv.slice(2), now = "${syncedAt}", date = "${timestamp}"
const send = data => console.log(JSON.stringify(data))
const reply = data => send({success:true,data})
if (!args.includes("--read-only")) process.exit(1)
if (process.argv[1].endsWith("wacli")) {
  if (args.includes("doctor")) reply({authenticated:true,session_revoked:false,store:{messages:${texts.length},chats:1,last_sync_at:now}})
  else if (args.includes("messages") && args.includes("${chat}")) {
    const base = {ChatJID:"${chat}",SenderJID:"cliente@lid",SenderName:"Cliente",Timestamp:date,FromMe:false,
      IsForwarded:false,ReactionToID:"",MediaType:"",MediaCaption:"",Filename:"",MimeType:"",LocalPath:"",
      Edited:false,Revoked:false,DeletedForMe:false}
    reply({messages:${JSON.stringify(texts)}.map((Text,i)=>({...base,MsgID:"m"+(i+1),Text})),page:{has_more:false,next_cursor:null},source:{last_sync_at:now}})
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

export async function withAgent(page: Page, mode: Scenario, run: (host: string, dir: string) => Promise<void>) {
  test.skip(process.platform === "win32", "Fixture executables use POSIX shebangs.");
  const dir = await mkdtemp(join(tmpdir(), "canteiro-agent-"));
  const password = randomUUID();
  const exe = connectors(mode);
  await Promise.all(["saldo", "wacli"].map((name) => writeFile(join(dir, name), exe, { mode: 0o700 })));
  const server = await startServer({
    dir,
    password,
    preload: "./e2e/agent-provider.ts",
    env: {
      HOME: dir,
      PATH: dir,
      CANTEIRO_AGENT: "1",
      CANTEIRO_WACLI: "1",
      CANTEIRO_SALDO: "1",
      CANTEIRO_OPENAI_KEY: "fixture-only",
      CANTEIRO_OPENAI_MODEL: "fixture-model",
      CANTEIRO_AGENT_SCHEDULED: mode === "payment" || mode === "suspend" ? "0" : "1",
      FIXTURE_SCENARIO: mode,
    },
  });
  const host = server.url;
  try {
    await page.context().route("https://**", (route) => route.abort());
    await expect(
      await page.request.post(`${host}/api/login`, { data: { password }, headers: { origin: host } }),
    ).toBeOK();
    await run(host, dir);
  } finally {
    await page.context().close();
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  }
}

export async function setupProject(page: Page, host: string) {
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
  return { post, current, command, today, project: () => workspace.projects[0], revision: () => workspace.revision };
}

// Exercise the same consent and source controls an owner uses in the conversation.
export async function requestChanges(page: Page, goal: string, evidence?: RegExp) {
  const chat = page.getByRole("region", { name: "Conversa com o assistente" });
  await chat.getByLabel("Pergunta sobre a obra").fill(goal);
  await chat.getByLabel("Preparar alterações").check();
  if (evidence) {
    await chat.getByText(/Evidências deste pedido/).click();
    await chat.getByRole("checkbox", { name: evidence }).check();
  }
  const confirm = chat.getByRole("button", { name: "Autorizar envio" });
  await expect(confirm).toHaveCount(0);
  await chat.getByRole("button", { name: "Enviar", exact: true }).click();
  await confirm.click();
  return chat;
}
