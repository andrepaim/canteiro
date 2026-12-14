import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { Portal } from "../src/domain/portal.ts";
import type { Project } from "../src/domain/types.ts";
import { buildApp } from "../src/server/app.ts";

const password = "senha-para-testes";
const headers = { origin: "http://localhost", host: "localhost" };
let app: Awaited<ReturnType<typeof buildApp>>;
let owner = { cookie: "", ...headers };
beforeEach(async () => {
  app = await buildApp({ demo: true, password, file: ":memory:" });
  const login = await app.inject({ method: "POST", url: "/api/login", headers, payload: { password } });
  owner = { cookie: String(login.headers["set-cookie"]).split(";")[0], ...headers };
});
afterEach(async () => {
  await app.close();
});
const read = async () => (await app.inject({ url: "/api/workspace", headers: owner })).json().workspace;
const post = (url: string, payload: object, auth: Record<string, string> = owner) =>
  app.inject({ method: "POST", url, payload, headers: auth });
it("a clean installation has no examples and needs a private password and same-origin requests", async () => {
  const clean = await buildApp({ demo: false, password, file: ":memory:" });
  try {
    expect((await clean.inject("/api/workspace")).statusCode).toBe(401);
    expect((await clean.inject("/api/ai/options")).statusCode).toBe(401);
    expect(
      (await clean.inject({ method: "POST", url: "/api/login", headers, payload: { password: "fake" } })).statusCode,
    ).toBe(401);
    const login = await clean.inject({ method: "POST", url: "/api/login", headers, payload: { password } });
    const auth = { cookie: String(login.headers["set-cookie"]).split(";")[0], ...headers };
    const state = await clean.inject({ url: "/api/workspace", headers: auth });
    expect(state.json().workspace.projects).toEqual([]);
    expect((await clean.inject({ method: "POST", url: "/api/logout", headers: auth })).statusCode).toBe(200);
    expect((await clean.inject({ url: "/api/workspace", headers: auth })).statusCode).toBe(401);
  } finally {
    await clean.close();
  }
  expect((await post("/api/command", {}, { ...owner, origin: "https://outside.invalid" })).statusCode).toBe(403);
  expect((await app.inject({ url: "/api/workspace", headers: { ...owner, host: "outside.invalid" } })).statusCode).toBe(
    403,
  );
});
it("an expired, rotated or revoked guest capability cannot read owner data, and a client decision is versioned", async () => {
  const p: Project = (await read()).projects[0];
  const share = async (days: number) => ({
    "x-canteiro-access": (await post("/api/share", { id: p.id, days, revision: 0 })).json().token,
    ...headers,
  });
  const old = await share(2);
  const guest = await share(1);
  const report = (auth: typeof guest) => app.inject({ url: "/api/client/report", headers: auth });
  expect((await report(old)).statusCode).toBe(403);
  expect((await app.inject({ url: "/api/workspace", headers: guest })).statusCode).toBe(401);
  expect((await post("/api/command", {}, guest)).statusCode).toBe(401);
  const before = await report(guest);
  const visible: Portal = before.json().report;
  expect(visible.progress).toBe(42);
  expect(before.body).not.toMatch(
    /privado|Visita à loja|unitCost|margin|sourceId|rate|evidence|Rafael Martins|Vila Mariana|inbox|forecastCost/i,
  );
  const item = visible.finance.changes.find((c) => c.pending);
  if (!item) throw Error("demo");
  const input = { kind: "change", id: item.id, version: item.version, revision: 0, key: randomUUID(), approved: true };
  const decision = await post("/api/client/decision", input, guest);
  expect(decision.statusCode, decision.body).toBe(200);
  expect((await post("/api/client/decision", input, guest)).statusCode).toBe(200);
  expect((await post("/api/client/decision", { ...input, key: randomUUID() }, guest)).statusCode).toBe(409);
  const after = (await report(guest)).json().report;
  expect(after.finance.price).toEqual(visible.finance.price + item.price);
  expect(after.finance.changes[0]?.pending).toBe(false);
  await share(0);
  expect((await report(guest)).statusCode).toBe(403);
});
it("creates an independent job and refuses duplicate cross-project edits and stale commands", async () => {
  const payload = {
    name: "Ampliação",
    client: "Lia",
    address: "SP",
    start: "2026-01-02",
    end: "2026-03-02",
    description: "",
    status: "Orçamento",
  };
  const cmd = { projectId: "", revision: 0, key: randomUUID(), type: "project.new", data: payload };
  const res = await post("/api/command", cmd);
  expect(res.statusCode, res.body).toBe(200);
  expect((await post("/api/command", cmd)).json().selected).toBe(res.json().selected);
  expect((await post("/api/command", { ...cmd, key: randomUUID() })).statusCode).toBe(409);
  const state = await read();
  expect(state.projects.length).toBe(3);
  expect(state.projects[0].finance.payments.length).toBe(0);
  expect(
    (await post("/api/command", { ...cmd, key: randomUUID(), revision: 1, data: { ...payload, end: "2000-01-01" } }))
      .statusCode,
  ).toBe(400);
});

it("authorizes every file read separately, including after unpublication", async () => {
  const [p, other] = (await read()).projects as Project[];
  const upload = async (project: string, revision: number, name: string, content: string) => {
    const payload = Buffer.from(
      '--part\r\nContent-Disposition: form-data; name="file"; filename="' +
        name +
        '"\r\nContent-Type: application/pdf\r\n\r\n' +
        content +
        "\r\n--part--\r\n",
    );
    return app.inject({
      method: "POST",
      url: "/api/files/" + project + "?revision=" + revision,
      headers: { ...owner, "content-type": "multipart/form-data; boundary=part" },
      payload,
    });
  };
  expect((await upload(p.id, 0, "fake.pdf", "<html>")).statusCode).toBe(400);
  const first = await upload(p.id, 0, "vistoria.pdf", "%PDF-1.7 visible");
  expect(first.statusCode, first.body).toBe(200);
  const id = first.json().id;
  const secret = (await upload(p.id, 1, "privado.pdf", "%PDF-1.7 secret")).json().id;
  const outside = (await upload(other.id, 2, "outra.pdf", "%PDF-1.7 other")).json().id;
  const cmd = (type: string, revision: number, data: object) =>
    post("/api/command", { projectId: p.id, revision, key: randomUUID(), type, data });
  const note = await cmd("site.note", 3, { text: "Vistoria", day: p.start, files: [id], published: true });
  expect(note.statusCode, note.body).toBe(200);
  const row = note.json().workspace.projects[0].site.notes.at(-1);
  const guest = {
    "x-canteiro-access": (await post("/api/share", { id: p.id, days: 3, revision: 4 })).json().token,
    ...headers,
  };
  const fetch = (url: string) => app.inject({ url, headers: guest });
  expect((await fetch("/api/files/" + p.id + "/" + id)).statusCode).toBe(401);
  expect((await fetch("/api/client/report")).body).not.toMatch(/privado.pdf|outra.pdf/);
  expect((await fetch("/api/client/files/" + id)).body).toBe("%PDF-1.7 visible");
  for (const file of [secret, outside]) expect((await fetch("/api/client/files/" + file)).statusCode).toBe(404);
  expect((await cmd("site.publish", 4, { id: row.id, published: false })).statusCode).toBe(200);
  expect((await fetch("/api/client/files/" + id)).statusCode).toBe(404);
});
it("changing the client revokes the previous capability and stale previews cannot publish a new one", async () => {
  const p: Project = (await read()).projects[0];
  const input = { id: p.id, revision: 0, days: 7 };
  const { token } = (await post("/api/share", input)).json();
  const change = await post("/api/command", {
    projectId: p.id,
    revision: 0,
    key: randomUUID(),
    type: "project.edit",
    data: { ...p, client: "Outra pessoa" },
  });
  expect(change.statusCode).toBe(200);
  expect(change.json().links).toEqual([]);
  expect(
    (await app.inject({ url: "/api/client/report", headers: { ...headers, "x-canteiro-access": token } })).statusCode,
  ).toBe(403);
  expect((await post("/api/share", input)).statusCode).toBe(409);
});
