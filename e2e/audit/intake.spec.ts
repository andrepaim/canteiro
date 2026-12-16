import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { setupProject } from "../agent-fixture.ts";
import { startServer } from "../server.ts";

// Only the fixture executable is on PATH. It serves one message and the matching original.
const cli = `#!${process.execPath}
const args=process.argv.slice(2), fs=require("node:fs"), group="obra@g.us"
const date=new Date(Date.now()-86400000).toISOString().slice(0,10)+"T15:00:00Z"
const reply=data=>console.log(JSON.stringify({success:true,data}))
if (!args.includes("--read-only")) process.exit(1)
if (args.includes("doctor")) reply({authenticated:true,session_revoked:false,store:{messages:1,chats:1,last_sync_at:date}})
else if (args.includes("download") && args.includes(group) && args.includes("quote")) {
  const path=args[args.indexOf("--output")+1], doc=fs.readFileSync("e2e/fixtures/contract.pdf")
  fs.writeFileSync(path,doc)
  reply({chat:group,id:"quote",recorded:false,read_only:true,path,bytes:doc.length,mime_type:"application/pdf"})
} else if (args.includes("messages") && args.includes(group)) {
  const message={ChatJID:group,MsgID:"quote",SenderJID:"contato@lid",SenderName:"Fornecedor",Timestamp:date,FromMe:false,
    Text:"",IsForwarded:false,ReactionToID:"",MediaType:"document",MediaCaption:"",Filename:"Sigiloso.pdf",
    MimeType:"application/pdf",LocalPath:"",Edited:false,Revoked:false,DeletedForMe:false}
  reply({messages:[message],page:{has_more:false,next_cursor:null},source:{last_sync_at:date}})
} else process.exit(1)
`;

const provider = `import {appendFileSync,readFileSync} from "node:fs"
globalThis.fetch=async (url,options)=>{
  appendFileSync(new URL("./calls",import.meta.url),"request\\n")
  const body=JSON.parse(options.body)
  const pdf=readFileSync("e2e/fixtures/contract.pdf").toString("base64")
  if (url!=="https://api.openai.com/v1/responses" || body.store!==false ||
    body.text.format.name!=="documento_canteiro" || body.input[0].content[0].file_data!=="data:application/pdf;base64,"+pdf)
    throw Error("Unexpected provider request")
  const fields={name:"Contrato interno.pdf",category:"Contrato",description:"Página 1",party:"Fornecedor",amount:12345,
    lines:[],freight:null,validUntil:null,delivery:null}
  return Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify(fields)}]}]})
}`;

test("WhatsApp PDF requires consent for extraction and stays private after filing", async ({ page, request }) => {
  test.skip(process.platform === "win32", "Fixture executable uses a POSIX shebang.");
  const dir = await mkdtemp(join(tmpdir(), "canteiro-intake-"));
  const password = randomUUID();
  const calls = join(dir, "calls");
  const preload = join(dir, "model.mjs");
  await writeFile(calls, "");
  await writeFile(join(dir, "wacli"), cli, { mode: 0o700 });
  await writeFile(preload, provider);
  const server = await startServer({
    dir,
    password,
    preload,
    env: {
      HOME: dir,
      PATH: dir,
      CANTEIRO_WACLI: "1",
      CANTEIRO_OPENAI_KEY: "fixture-only",
      CANTEIRO_OPENAI_MODEL: "fixture-model",
    },
  });
  const host = server.url;
  try {
    await page.context().route("https://**", (route) => route.abort());
    const headers = { origin: host };
    await expect(await page.request.post(`${host}/api/login`, { data: { password }, headers })).toBeOK();
    const setup = await setupProject(page, host);
    const id = setup.project().id;
    await setup.command("connection.bind", { id: "obra@g.us", kind: "group", person: "project", name: "Equipe" });
    await setup.command("automation.rules", {
      interval: 0,
      chats: ["obra@g.us"],
      account: "",
      kinds: ["document"],
      sync: false,
      voice: false,
      ai: false,
      autoSupplier: "",
    });
    await page.goto(`${host}/#obra/${id}/documents`);
    await page.getByRole("button", { name: "Buscar novidades" }).click();
    const card = page.locator(".file-preview").filter({ hasText: "Sigiloso.pdf" });
    await card.getByRole("button", { name: "Abrir prévia" }).click();
    const link = card.getByRole("link", { name: /Abrir original/ });
    await expect(link).toBeVisible();
    const path = await link.getAttribute("href");
    const token = path?.split("/").pop();
    const { workspace } = await setup.current();
    const { token: access } = await setup.post("share", { id, days: 1, revision: workspace.revision });
    // Playwright's standalone request fixture does not share the owner's cookie jar.
    const guest = { headers: { "x-canteiro-access": access } };
    expect((await request.get(host + path, guest)).status()).toBe(401);
    const original = await readFile("e2e/fixtures/contract.pdf");
    expect(await (await page.request.get(host + path)).body()).toEqual(original);
    const extract = card.getByRole("button", { name: "Ler com OpenAI" });
    await expect(extract).toBeDisabled();
    const denied = await page.request.post(`${host}/api/ai/extract`, {
      headers,
      data: { projectId: id, revision: workspace.revision, token, consent: false },
    });
    expect(denied.status()).toBe(400);
    expect(await readFile(calls, "utf8")).toBe("");
    const consent = card.getByLabel(/Autorizo enviar este documento/);
    await consent.check();
    await extract.click();
    await expect(card.getByLabel("Nome para salvar")).toHaveValue("Contrato interno.pdf");
    await expect(consent).not.toBeChecked();
    await expect(extract).toBeDisabled();
    expect((await setup.current()).workspace.projects[0].files).toEqual([]);
    await page.getByRole("button", { name: "Salvar seleção privada (1)" }).click();
    await expect(page.getByText("Privado", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText("Privado", { exact: true })).toBeVisible();
    const project = (await setup.current()).workspace.projects[0];
    expect(project.files).toHaveLength(1);
    expect(project.finance).toEqual(workspace.projects[0].finance);
    const file = project.files[0];
    expect(file.name).toBe("Contrato interno.pdf");
    expect(await (await page.request.get(`${host}/api/files/${id}/${file.id}`)).body()).toEqual(original);
    const report = await request.get(`${host}/api/client/report`, guest);
    await expect(report).toBeOK();
    expect((await report.json()).report.files).toEqual([]);
    expect(await report.text()).not.toMatch(/Sigiloso|Contrato interno/);
    expect((await request.get(`${host}/api/client/files/${file.id}`, guest)).status()).toBe(404);
    expect(await readFile(calls, "utf8")).toBe("request\n");
  } finally {
    await page.context().close();
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  }
});
