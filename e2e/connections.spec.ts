import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { expect, test } from "@playwright/test";

// Only these two executables are on the server PATH. There is no route to the tester's own accounts.
const cli = `#!${process.execPath}
const args=process.argv.slice(2), fs=require("node:fs")
const date=new Date(Date.now()-86400000).toISOString().slice(0,10)+"T15:00:00Z"
const say=obj=>console.log(JSON.stringify(obj))
const reply=data=>say({success:true,data})
const group="obra@g.us",contact="contato@lid", auth=__dirname+"/paired"
if(process.argv[1].endsWith("wacli")){
 if(args.includes("auth")&&args.includes("status"))reply({authenticated:fs.existsSync(auth)})
 else if(args.includes("auth")){
 console.error(JSON.stringify({event:"qr_code",data:{code:"synthetic-device-code"}}))
 setTimeout(()=>{fs.writeFileSync(auth,"fixture");reply({authenticated:true})},2100)
 }else if(args.includes("sync")){fs.writeFileSync(__dirname+"/synced","fixture");reply({synced:true,messages_stored:1})}
 else if(args.includes("doctor")&&!fs.existsSync(__dirname+"/synced"))reply({authenticated:fs.existsSync(auth),session_revoked:false,store_error:"missing archive"})
 else if(args.includes("doctor"))reply({authenticated:fs.existsSync(auth),session_revoked:false,store:{messages:1,chats:1,last_sync_at:date}})
 else if(args.includes("chats"))reply([{jid:group,kind:"group",name:"Equipe apartamento",last_message_ts:date}])
 else if(args.includes("contacts"))reply([{jid:contact,name:"Sol Cliente"}])
 else if(args.includes("messages")&&args.includes(group))reply({messages:[{ChatJID:group,MsgID:"abc",SenderJID:contact,SenderName:"Apelido",Timestamp:date,FromMe:false,Text:"Paguei R$ 150,00 da entrada.",IsForwarded:false,ReactionToID:"",MediaType:"",MediaCaption:"",Filename:"",MimeType:"",LocalPath:"",Edited:false,Revoked:false,DeletedForMe:false}],page:{has_more:false,next_cursor:null},source:{last_sync_at:date}})
 else process.exit(2)
}else{
 if(!args.includes("--read-only"))process.exit(2)
 if(args.includes("status"))say({accounts:1,readOnly:{turnedOnBy:"--read-only"},latestSync:{status:"completed",completedAt:date}})
 else if(args.includes("schema"))say({tables:[{name:"accounts",columns:[{name:"id"},{name:"name"}]}]})
 else if(args.includes("query"))say({truncated:false,rows:[{name:"Conta Obras",id:"conta-obra"}]})
 else if(args.includes("transaction")&&args.includes("conta-obra"))say({limit:500,offset:0,total:1,rows:[{id:"bank-abc",date:new Date(date).toISOString(),amount:150,transactionType:"CREDIT",currency:"BRL",status:"POSTED",isForecast:0,accountId:"conta-obra",description:"Entrada",importedDescription:"PIX",counterparty:"Sol",accountType:"BANK",rail:null,classification:null}]})
 else process.exit(2)
}`;
const provider = `globalThis.fetch=async (url,params)=>{
 if(url.endsWith("/models/exemplo"))return Response.json({ok:true})
 if(!url.endsWith("/responses"))throw Error("Unexpected HTTP request")
 const payload=JSON.parse(params.body)
 const items=JSON.parse(payload.input[0].content[0].text).rows
 if(items.length!==2||params.body.includes("bank-abc"))throw Error("Invalid analysis context")
 const rows=items.map(({row},i)=>({row,related:items[1-i].row,proposal:{kind:"keep"},uncertain:true,rationale:"Conferir valor do sinal."}))
 return Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({rows})}]}]})
}`;
test("links the device, resolves the actual group sender, selects an account and reviews both sources with consent", async ({
  page,
}) => {
  test.skip(process.platform === "win32", "Fixture executables use POSIX shebangs.");
  const dir = await mkdtemp(join(tmpdir(), "canteiro-connections-"));
  const password = randomUUID();
  await Promise.all(["wacli", "saldo"].map((name) => writeFile(join(dir, name), cli, { mode: 0o700 })));
  await writeFile(join(dir, "provider.mjs"), provider);
  const proc = spawn(process.execPath, ["--import", join(dir, "provider.mjs"), "src/server/start.ts"], {
    env: { CANTEIRO_DATA: dir, CANTEIRO_PASSWORD: password, PORT: "0", PATH: dir, HOME: dir },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const exited = once(proc, "exit");
  try {
    let host = "";
    for await (const line of createInterface({ input: proc.stdout })) {
      const match = line.match(/http:\/\/127\.0\.0\.1:\d+/);
      if (match) {
        host = match[0];
        break;
      }
    }
    expect(host).toBeTruthy();
    const btn = (name: string) => page.getByRole("button", { name, exact: true });
    const dialog = page.getByRole("dialog");
    await page.goto(host);
    await page.getByLabel("Senha").fill(password);
    await btn("Entrar").click();
    await btn("Configurações").click();
    await btn("Integrações e contas").click();
    await btn("Ativar WhatsApp").click();
    await expect(page.getByText("Conecte seu telefone")).toBeVisible();
    await btn("Gerar QR Code").click();
    await expect(page.getByAltText(/QR Code/)).toBeVisible();
    await expect(page.getByText("Sessão conectada")).toBeVisible({ timeout: 10000 });
    await expect(page.getByText(/Sincronize o histórico/)).toBeVisible();
    await btn("Sincronizar agora").click();
    await expect(page.getByText(/Última sincronização ·/)).toBeVisible();
    await btn("Nova obra").click();
    await page.getByLabel("Nome da obra").fill("Obra de teste");
    await page.getByLabel("Cliente").fill("Sol Teste");
    await btn("Criar obra").click();
    await btn("WhatsApp").click();
    await page.getByLabel("Buscar no WhatsApp").fill("Sol");
    await dialog.getByRole("button", { name: /Sol Cliente/ }).click();
    await btn("Salvar vínculo").click();
    await expect(dialog).toHaveCount(0);
    await btn("Integrações").click();
    await btn("Vincular conversa").click();
    await btn("Grupos").click();
    await dialog.getByRole("button", { name: /Equipe apartamento/ }).click();
    await btn("Salvar vínculo").click();
    await expect(page.getByText("Sol Cliente", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: /Saldo Contas/ }).click();
    await btn("Ativar Saldo").click();
    await page.getByLabel("Conta padrão").selectOption("conta-obra");
    await btn("Usar nesta obra").click();
    await expect(btn("Remover vínculo")).toBeVisible();
    await btn("Configurar Pluggy").click();
    await page.getByLabel("Client ID").fill("demo");
    await page.getByLabel("Client Secret").fill("private-fixture");
    await page.getByLabel("Item IDs").fill("item-demo");
    await btn("Salvar credenciais").click();
    await expect(btn("Editar credenciais")).toBeVisible();
    await page.getByRole("button", { name: /OpenAI Planos/ }).click();
    await page.getByLabel("Chave de API").fill("private-fixture");
    await page.getByLabel("Modelo", { exact: false }).fill("exemplo");
    await btn("Salvar configuração").click();
    await btn("Testar acesso salvo").click();
    await expect(page.getByText(/reconheceu a chave/)).toBeVisible();
    await page.reload();
    for (const url of ["settings", "saldo/status"]) {
      const config = await page.request.get(host + "/api/ai/" + url);
      expect(await config.text()).not.toContain("private-fixture");
    }
    await page.locator(".sidebar").getByText("Caixa de entrada").click();
    await btn("Conferir período").click();
    await btn("Ver prévia").click();
    await expect(dialog).toContainText("Sol Teste");
    await expect(dialog).toContainText("Apelido");
    await expect(dialog).toContainText("Entrada de R$");
    await page.setViewportSize({ width: 375, height: 820 });
    await dialog.getByText("Analisar seleção com OpenAI").click();
    await expect(btn("Analisar com OpenAI")).toBeDisabled();
    await page.getByLabel(/Autorizo o envio dessa seleção/).check();
    await btn("Analisar com OpenAI").click();
    await expect(dialog.getByText(/Conferir valor do sinal/).first()).toBeVisible();
    await dialog.locator(".ai-choices input").first().check();
    await btn("Usar na prévia (1)").click();
    await btn("Importar seleção (2)").click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator("main article")).toHaveCount(2);
    await page.reload();
    await btn("Conferir período").click();
    await btn("Ver prévia").click();
    await expect(btn("Importar seleção (0)")).toBeDisabled();
  } finally {
    await page.context().close();
    if (proc.exitCode === null) proc.kill("SIGTERM");
    await exited;
    await rm(dir, { recursive: true, force: true });
  }
});
