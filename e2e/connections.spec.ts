import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { expect, type Page, test } from "@playwright/test";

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
 }else if(args.includes("sync")){fs.writeFileSync(__dirname+"/synced","fixture");reply({synced:true,messages_stored:2})}
 else if(args.includes("doctor")&&!fs.existsSync(__dirname+"/synced"))reply({authenticated:fs.existsSync(auth),session_revoked:false,store_error:"missing archive"})
 else if(args.includes("doctor"))reply({authenticated:fs.existsSync(auth),session_revoked:false,store:{messages:fs.existsSync(__dirname+"/extra")?5:2,chats:2,last_sync_at:date}})
 else if(args.includes("chats"))reply([{jid:group,kind:"group",name:"Equipe apartamento",last_message_ts:date},{jid:"bia@lid",kind:"dm",name:"Bia Pintura",last_message_ts:date}])
 else if(args.includes("contacts"))reply(args.includes("551100000001")?[{jid:"551100000001@s.whatsapp.net",name:"Tintas Sol"}]:args.includes("Sol")?[{jid:contact,name:"Sol Cliente"}]:[])
 else if(args.includes("media")&&args.includes("download")&&args.includes("--read-only")&&args.includes("voice")){
  const path=args[args.indexOf("--output")+1]
  fs.writeFileSync(path,"OggS")
  reply({chat:group,id:"voice",recorded:false,read_only:true,path,bytes:4,mime_type:"audio/ogg"})
 }
 else if(args.includes("download")&&args.includes("--read-only")&&args.includes(group)){
  const path=args[args.indexOf("--output")+1],id=args[args.indexOf("--id")+1];
  const doc="%PDF-1.4 mock "+(id==="revised"?"2":"1")
  fs.writeFileSync(path,doc)
  reply({chat:group,id,recorded:false,read_only:true,path,bytes:doc.length,mime_type:"application/pdf"})
 }
 else if(args.includes("messages")&&args.includes(group)){
 const base={ChatJID:group,MsgID:"abc",SenderJID:contact,SenderName:"Apelido",Timestamp:date,FromMe:false,Text:"Paguei R$ 150,00 da entrada.",IsForwarded:false,ReactionToID:"",MediaType:"",MediaCaption:"",Filename:"",MimeType:"",LocalPath:"",Edited:false,Revoked:false,DeletedForMe:false}
 const pdfs=fs.existsSync(__dirname+"/extra")?["quote","forward","revised"].map(MsgID=>({...base,MsgID,Text:"",Filename:"Cotacao.pdf",MediaType:"document",MimeType:"application/pdf"})):[]
 reply({messages:[...pdfs,base,{...base,MsgID:"voice",Text:"[Audio]",MediaType:"audio",MimeType:"audio/ogg"}],page:{has_more:false,next_cursor:null},source:{last_sync_at:date}})
 }
 else process.exit(2)
}else{
 if(!args.includes("--read-only"))process.exit(2)
 if(args.includes("status"))say({accounts:1,readOnly:{turnedOnBy:"--read-only"},latestSync:{status:"completed",completedAt:date}})
 else if(args.includes("schema"))say({tables:[{name:"accounts",columns:[{name:"id"},{name:"name"}]}]})
 else if(args.includes("query"))say({truncated:false,rows:[{name:"Conta Obras",id:"conta-obra"}]})
 else if(args.includes("transaction")&&args.includes("conta-obra"))say({limit:500,offset:0,total:1,rows:[{id:"bank-abc",date:new Date(date).toISOString(),amount:150,transactionType:"CREDIT",currency:"BRL",status:"POSTED",isForecast:0,accountId:"conta-obra",description:"Entrada",importedDescription:"PIX",counterparty:"Sol",accountType:"BANK",rail:null,classification:null}]})
 else process.exit(2)
}`;
const provider = `import {generateKeyPairSync, sign, createHash} from "node:crypto";
const {publicKey,privateKey}=generateKeyPairSync("rsa",{modulusLength:2048});
const encode=obj=>Buffer.from(JSON.stringify(obj)).toString("base64url")
globalThis.fetch=async (url,params)=>{
 if(url.endsWith("/jwks.json"))return Response.json({keys:[{...publicKey.export({format:"jwk"}),kid:"test"}]})
 if(url.endsWith("/oauth/token")){
   const [nonce,challenge]=params.body.get("code").split(".")
   if(createHash("sha256").update(params.body.get("code_verifier")).digest("base64url")!==challenge)throw Error("PKCE")
   const unsigned=encode({alg:"RS256",kid:"test"})+"."+encode({iss:"https://auth.openai.com",aud:"oaiapp_fixture",nonce,sub:"account",email:"obra@example.test",exp:Math.floor(Date.now()/1000)+3600})
   const id_token=unsigned+"."+sign("sha256",Buffer.from(unsigned),privateKey).toString("base64url")
   return Response.json({id_token,scope:"openid chatgpt.tokens.use.direct",access_token:"private-fixture",refresh_token:"private-fixture-refresh",expires_in:3600})
 }
 if(url.endsWith("/oauth/revoke"))return new Response("")
 if(params.headers.Authorization!=="Bearer private-fixture")throw Error("Wrong account")
 if(url.endsWith("/models"))return Response.json({models:[{visibility:"list",slug:"one",display_name:"Primeiro"},{visibility:"hidden",slug:"hidden"},{visibility:"list",slug:"two",display_name:"Segundo"}]})
 if(!url.endsWith("/responses"))throw Error("Unexpected HTTP request")
 const payload=JSON.parse(params.body)
 const items=JSON.parse(payload.input[0].content[0].text).rows
 const voice=items.find(i=>i.transcript),bank=items.find(i=>i.source==="movimento")
 if(items.length!==3||!voice?.text.includes("vazamento")||params.body.includes("bank-abc"))throw Error("Invalid analysis context")
 const rows=[
 {row:bank.row,supporting:[],related:items.find(i=>i.source==="mensagem"&&!i.transcript).row,proposal:{kind:"keep"},uncertain:true,rationale:"Conferir valor do sinal."},
 {row:voice.row,supporting:[],related:null,proposal:{kind:"issue",title:"Inspecionar o teto",detail:"Verificar vazamento."},uncertain:false,rationale:"Relato por voz."}
 ]
 if(payload.store!==false||!payload.stream||payload.model!=="two"||"max_output_tokens" in payload)throw Error("Wrong plan request")
 const response={status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({rows})}]}]}
 return new Response("data: "+JSON.stringify({type:"response.completed",response})+"\\n\\n",{headers:{"Content-Type":"text/event-stream"}})
}`;
async function withConnections(page: Page, run: (host: string, dir: string) => Promise<void>) {
  test.skip(process.platform === "win32", "Fixture executables use POSIX shebangs.");
  const dir = await mkdtemp(join(tmpdir(), "canteiro-connections-"));
  const password = randomUUID();
  await Promise.all(["wacli", "saldo"].map((name) => writeFile(join(dir, name), cli, { mode: 0o700 })));
  await writeFile(join(dir, "provider.mjs"), provider);
  const interpreter = join(dir, "transcriber");
  await writeFile(
    interpreter,
    `#!${process.execPath}
if(process.argv[2]!=="-I"||require("node:fs").readFileSync(process.argv[4],"utf8")!=="OggS")process.exit(1)
console.log(JSON.stringify(["Tem vazamento no teto."]))`,
    { mode: 0o700 },
  );
  const proc = spawn(process.execPath, ["--import", join(dir, "provider.mjs"), "src/server/start.ts"], {
    env: {
      CANTEIRO_VOICE_PYTHON: interpreter,
      CANTEIRO_DATA: dir,
      CANTEIRO_PASSWORD: password,
      PORT: "0",
      PATH: dir,
      HOME: dir,
    },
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
    await page.goto(host);
    await page.getByLabel("Senha").fill(password);
    await btn("Entrar").click();
    await run(host, dir);
  } finally {
    await page.context().close();
    if (proc.exitCode === null) proc.kill("SIGTERM");
    await exited;
    await rm(dir, { recursive: true, force: true });
  }
}

test("links the device, resolves the actual group sender, selects an account and reviews both sources with consent", async ({
  page,
}) => {
  await withConnections(page, async (host, dir) => {
    const btn = (name: string) => page.getByRole("button", { name, exact: true });
    const dialog = page.getByRole("dialog");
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
    await expect(page.getByLabel("Chave de API")).toHaveCount(0);
    async function fits() {
      for (const width of [320, 375, 768, 930, 1360]) {
        await page.setViewportSize({ width, height: 860 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      }
    }
    await fits();
    await page.context().route("https://**", (route) => route.abort());
    await page.context().route("**/api/ai/chatgpt/open/*", async (route) => {
      const redirect = await route.fetch({ maxRedirects: 0 });
      expect(redirect.status()).toBe(302);
      const auth = new URL(redirect.headers().location);
      expect(auth.origin).toBe("https://auth.openai.com");
      const q = auth.searchParams;
      expect(q.get("agent_name_hint")).toBe("Canteiro");
      const returned = new URL(String(q.get("redirect_uri")));
      returned.search = new URLSearchParams({
        client_id: "oaiapp_fixture",
        state: String(q.get("state")),
        code: q.get("nonce") + "." + q.get("code_challenge"),
      }).toString();
      await route.fulfill({ status: 302, headers: { location: returned.href } });
    });
    const popup = page.context().waitForEvent("page");
    await btn("Continuar com ChatGPT").click();
    const login = await popup;
    await expect(login.getByText(/Volte à aba/)).toBeVisible();
    await login.close();
    await btn("Entendi").click();
    await expect(page.getByText(/obra@example.test/)).toBeVisible();
    await expect(page.getByLabel("Modelo do ChatGPT").locator("option")).toHaveCount(2);
    await fits();
    await page.getByLabel("Modelo do ChatGPT").selectOption("two");
    await expect(page.getByText("Modelo atualizado.")).toBeVisible();
    await btn("Atualizar modelos").click();
    await expect(page.getByText(/Conexão confirmada/)).toBeVisible();
    await page.reload();
    for (const url of ["settings", "saldo/status"]) {
      const config = await page.request.get(host + "/api/ai/" + url);
      expect(await config.text()).not.toContain("private-fixture");
    }
    await page.locator(".sidebar").getByText("Caixa de entrada").click();
    await btn("Conferir período").click();
    await page.getByLabel(/Transcrever áudios neste computador/).check();
    await btn("Ver prévia").click();
    await expect(dialog).toContainText("Sol Teste");
    await expect(dialog).toContainText("Apelido");
    await expect(dialog).toContainText("Entrada de R$");
    await page.setViewportSize({ width: 375, height: 820 });
    await dialog.getByText("Conferir mensagens e movimentos").click();
    await expect(dialog.getByText("Tem vazamento no teto.")).toBeVisible();
    await expect(btn("Analisar com OpenAI")).toBeDisabled();
    await page.getByLabel(/Autorizo o envio dessa seleção/).check();
    await btn("Analisar com OpenAI").click();
    await expect(dialog.getByText(/Conferir valor do sinal/).first()).toBeVisible();
    await btn("Salvar e revisar (2)").click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator("main article")).toHaveCount(2);
    await page.getByText("Conversas do WhatsApp (2)").click();
    await expect(page.getByText("Paguei R$ 150,00 da entrada.", { exact: true })).toBeVisible();
    await page.reload();
    await btn("Conferir período").click();
    await btn("Ver prévia").click();
    await expect(dialog.getByText(/anexos sem texto ou transcrição/)).toBeVisible();
    await btn("Revisar sem IA").click();
    await expect(btn("Salvar e revisar (0)")).toBeVisible();
    await btn("Fechar").click();
    await page.setViewportSize({ width: 1300, height: 900 });
    await btn("Integrações").click();
    await page.getByRole("button", { name: /OpenAI Planos/ }).click();
    await expect(page.getByLabel("Modelo do ChatGPT")).toHaveValue("two");
    await writeFile(join(dir, "extra"), "fixture");
    await page.getByText(/Automação desta obra/).click();
    await page.getByLabel(/Equipe apartamento · WhatsApp/).check();
    await btn("Salvar regras da obra").click();
    await expect(page.getByText("Alterações salvas")).toBeVisible();
    await page.locator(".sidebar").getByText("Arquivos", { exact: true }).click();
    await btn("Buscar novidades").click();
    await expect(page.getByText("Revisar fila (3)")).toBeVisible();
    const quotes = page.locator(".file-preview").filter({ hasText: "Cotacao.pdf" });
    await expect(quotes).toHaveCount(3);
    for (let i = 0; i < 3; i++) {
      await quotes.nth(i).getByRole("button", { name: "Abrir prévia" }).click();
      await expect(quotes.nth(i).getByRole("link", { name: /Abrir original/ })).toBeVisible();
    }
    await expect(page.getByText(/Conteúdo repetido/)).toHaveCount(2);
    await expect(page.getByRole("button", { name: "Ler com OpenAI" }).first()).toBeDisabled();
    await page.setViewportSize({ width: 375, height: 840 });
    await expect(page.getByText("Salvar seleção privada (3)")).toBeVisible();
    await btn("Salvar seleção privada (3)").click();
    await expect(page.getByText("Privado", { exact: true })).toHaveCount(2);
    await expect(page.getByText(/v1 · 2 origem/)).toBeVisible();
    await expect(page.getByText(/v2 · 1 origem/)).toBeVisible();
    await page.reload();
    await btn("Buscar novidades").click();
    await expect(page.getByText(/3 registros na fila/)).toBeVisible();
    await expect(page.getByText("Privado", { exact: true })).toHaveCount(2);
    await page.setViewportSize({ width: 1300, height: 900 });
    await btn("Integrações").click();
    await page.getByRole("button", { name: /OpenAI Planos/ }).click();
    await btn("Sair do ChatGPT").click();
    await btn("Confirmar saída").click();
    await expect(btn("Entrar novamente")).toBeVisible();
  });
});

test("links WhatsApp while registering a worker and a supplier", async ({ page }) => {
  await withConnections(page, async (_, dir) => {
    const btn = (name: string) => page.getByRole("button", { name, exact: true });
    const dialog = page.getByRole("dialog");
    const picker = btn("Vincular WhatsApp (opcional)");
    const search = dialog.getByLabel("Buscar no WhatsApp");
    await btn("Nova obra").click();
    await page.getByLabel("Nome da obra").fill("Obra de pintura");
    await page.getByLabel("Cliente").fill("Cliente teste");
    await btn("Criar obra").click();
    await btn("Equipe").click();
    await btn("Novo profissional").click();
    await picker.click();
    await expect(dialog.getByText(/Ative o WhatsApp/)).toBeVisible();
    await btn("Cancelar").click();
    await writeFile(join(dir, "paired"), "fixture");
    await writeFile(join(dir, "synced"), "fixture");
    await btn("Integrações").click();
    await btn("Ativar WhatsApp").click();
    await expect(page.getByText("Sessão conectada")).toBeVisible();
    await btn("Equipe").click();
    await btn("Novo profissional").click();
    await dialog.getByLabel("Função ou serviço").fill("Pintora");
    await dialog.locator("[name=rate]").fill("140");
    await picker.click();
    const bia = dialog.getByRole("button", { name: /Bia Pintura/ });
    await expect(bia).toBeVisible();
    await expect(dialog.getByText("Equipe apartamento")).toHaveCount(0);
    await bia.click();
    await expect(dialog.getByLabel("Nome ou empresa")).toHaveValue("Bia Pintura");
    await btn("Remover seleção").click();
    await expect(dialog.getByLabel("Nome ou empresa")).toHaveValue("");
    await dialog.getByLabel("Nome ou empresa").fill("Beatriz");
    await picker.click();
    await search.fill("Bia");
    await search.press("Enter");
    await bia.click();
    await expect(dialog.getByLabel("Nome ou empresa")).toHaveValue("Beatriz");
    await btn("Salvar").click();
    await expect(btn("WhatsApp · 1")).toBeVisible();
    await btn("Materiais").click();
    await page.setViewportSize({ width: 360, height: 780 });
    await btn("Novo fornecedor").click();
    await picker.click();
    await expect(bia).toBeDisabled();
    await expect(bia).toContainText("Já vinculado a Beatriz");
    await search.fill("+55 (11) 0000-0001");
    await dialog.getByRole("button", { name: /Tintas Sol/ }).click();
    await expect(dialog.getByLabel("Nome do fornecedor")).toHaveValue("Tintas Sol");
    await expect(dialog.locator("[name=contact]")).toHaveValue("+551100000001");
    await expect(dialog).toContainText("Sem conversa sincronizada");
    expect(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    await btn("Salvar").click();
    await expect(dialog).toBeHidden();
    await btn("Fornecedores").click();
    await btn("Editar Tintas Sol").click();
    await expect(dialog).toContainText("WhatsApp vinculado · Tintas Sol");
    await btn("Cancelar").click();
    await page.setViewportSize({ width: 1300, height: 900 });
    await page.reload();
    await btn("Integrações").click();
    const links = page.locator(".dir-link");
    await expect(links.filter({ hasText: "Bia Pintura" })).toContainText("Beatriz");
    await expect(links.filter({ hasText: "Tintas Sol" })).toContainText("Fornecedor");
  });
});
