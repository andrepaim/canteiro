import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, expect, it, vi } from "vitest";
import type { ContractDraft } from "../../src/operator/contractTypes.ts";
import { buildApp } from "../../src/server/app.ts";

const password = randomUUID();
const local = { origin: "http://localhost", host: "localhost" };
const clock = () => Date.parse("2026-10-05T14:00:00Z");
const pdf = readFileSync(new URL("../../e2e/fixtures/contract.pdf", import.meta.url));

async function login(app: FastifyInstance) {
  const response = await app.inject({ method: "POST", url: "/api/login", headers: local, payload: { password } });
  expect(response.statusCode).toBe(200);
  const cookie = response.headers["set-cookie"]?.toString().split(";")[0];
  if (!cookie) throw Error("Missing owner cookie");
  const headers = { ...local, cookie };
  return {
    headers,
    get: (url: string) => app.inject({ method: "GET", url, headers }),
    async post<T>(url: string, payload: object) {
      const res = await app.inject({ method: "POST", url, headers, payload });
      expect(res.statusCode, res.body).toBe(200);
      return res.json<T>();
    },
    async stage(content: Buffer = pdf) {
      const result = await app.inject({
        method: "POST",
        url: "/api/contracts/new?key=" + randomUUID(),
        headers: { ...headers, "content-type": "multipart/form-data; boundary=fixture" },
        payload: Buffer.concat([
          Buffer.from(
            '--fixture\r\nContent-Disposition: form-data; name="file"; filename="fixture.pdf"\r\nContent-Type: application/pdf\r\n\r\n',
          ),
          content,
          Buffer.from("\r\n--fixture--\r\n"),
        ]),
      });
      expect(result.statusCode).toBe(200);
      return result.json<ContractDraft>();
    },
  };
}

async function reviewed(app: FastifyInstance) {
  const owner = await login(app);
  const draft = await owner.stage();
  Object.assign(draft.data.project, { name: "Estúdio", client: "Carolina" });
  const path = "/api/contracts/" + draft.id;
  const preview = await owner.post<ContractDraft>(path + "/preview", { version: draft.version, data: draft.data });
  expect(preview.preview?.errors).toEqual([]);
  expect((await owner.get("/api/workspace")).json().workspace).toMatchObject({ revision: 0, projects: [] });
  const payload = { key: randomUUID(), version: preview.version, digest: preview.preview?.digest, ack: true };
  return { owner, path, payload };
}
afterEach(() => vi.unstubAllEnvs());

it("keeps owner contract application, acceptance and PDF bytes out of guest access", async () => {
  vi.stubEnv("CANTEIRO_AGENT", "0");
  const app = await buildApp({ file: ":memory:", demo: false, password, clock });
  try {
    const { owner, path, payload } = await reviewed(app);
    expect((await app.inject({ method: "POST", url: path + "/apply", headers: local, payload })).statusCode).toBe(401);
    expect((await owner.get("/api/workspace")).json().workspace.projects).toEqual([]);
    const result = await owner.post<ContractDraft>(path + "/apply", payload);
    const { token } = await owner.post<{ token: string }>("/api/share", { id: result.projectId, revision: 1, days: 1 });
    const headers = { ...local, "x-canteiro-access": token };
    const guest = (url: string) => app.inject({ method: "GET", url, headers });
    expect((await guest("/api/client/report")).json().report.files).toEqual([]);
    expect((await guest("/api/client/files/" + result.fileId)).statusCode).toBe(404);
    expect((await guest(path + "/pdf")).statusCode).toBe(401);
    expect((await owner.get(path + "/pdf")).rawPayload).toEqual(pdf);
    const accept = {
      key: randomUUID(),
      revision: 1,
      signed: "2026-09-01",
      due: "2026-09-30",
      proof: "Fixture",
      ack: true,
      visible: true,
    };
    expect((await app.inject({ method: "POST", url: path + "/accept", headers, payload: accept })).statusCode).toBe(
      401,
    );
    const state = (await owner.get("/api/workspace")).json();
    expect(state.events).toMatchObject([{ actor: "owner", kind: "contract.apply" }]);
    expect(state.workspace.projects[0].finance).toMatchObject({ proposals: [], payments: [], milestones: [] });
    await owner.post(path + "/accept", accept);
    const repeated = await app.inject({
      method: "POST",
      url: path + "/accept",
      headers: owner.headers,
      payload: { ...accept, key: randomUUID(), revision: 2 },
    });
    expect(repeated.statusCode).toBe(409);
    const final = (await owner.get("/api/workspace")).json();
    expect(final.workspace.projects[0].finance.proposals).toHaveLength(1);
    expect(final.events).toHaveLength(2);
    expect((await guest("/api/client/files/" + result.fileId)).statusCode).toBe(404);
  } finally {
    await app.close();
  }
});

it("restores an applied contract and replay receipt without the pending PDF, grants, link or session", async () => {
  vi.stubEnv("CANTEIRO_AGENT", "1");
  const root = mkdtempSync(join(tmpdir(), "canteiro-contract-restore-"));
  const file = join(root, "canteiro.sqlite");
  const open = (path: string) => buildApp({ file: path, demo: false, password, clock });
  try {
    const live = await open(file);
    const { snapshot, receipt, path, payload, pending, token, cookie } = await (async () => {
      try {
        const { owner, path, payload } = await reviewed(live);
        const applied = await owner.post<ContractDraft>(path + "/apply", payload);
        const grant = await owner.post<{ rules: object }>("/api/agent/permissions/documents.read", {
          projectId: applied.projectId,
          version: 0,
          rule: { mode: "read" },
        });
        expect(grant.rules).toHaveProperty(["documents.read"]);
        const { token } = await owner.post<{ token: string }>("/api/share", {
          id: applied.projectId,
          revision: 1,
          days: 1,
        });
        const pending = await owner.stage(
          readFileSync(new URL("../../e2e/fixtures/contract-scan.pdf", import.meta.url)),
        );
        const snapshot = execFileSync(process.execPath, ["src/server/backup.ts"], {
          encoding: "utf8",
          env: { CANTEIRO_DATA: root },
        }).trim();
        expect((await owner.get("/api/contracts/" + pending.id)).statusCode).toBe(200);
        return { snapshot, receipt: applied.receipt, path, payload, pending, token, cookie: owner.headers.cookie };
      } finally {
        await live.close();
      }
    })();
    const restored = await open(snapshot);
    try {
      expect((await restored.inject({ method: "GET", url: "/api/workspace", headers: { cookie } })).statusCode).toBe(
        401,
      );
      expect(
        (await restored.inject({ method: "GET", url: "/api/client/report", headers: { "x-canteiro-access": token } }))
          .statusCode,
      ).toBe(403);
      const owner = await login(restored);
      expect((await owner.get("/api/agent/permissions?projectId=" + receipt?.projectId)).json().rules).toEqual({});
      expect((await owner.get("/api/contracts/" + pending.id + "/pdf")).statusCode).toBe(404);
      expect((await owner.get(path + "/pdf")).rawPayload).toEqual(pdf);
      expect((await owner.post<ContractDraft>(path + "/apply", payload)).receipt).toEqual(receipt);
      const state = (await owner.get("/api/workspace")).json();
      expect(state.events).toHaveLength(1);
      expect(state.workspace.projects[0].planning.phases).toHaveLength(3);
      expect(state.workspace.projects[0].finance.lines).toHaveLength(3);
    } finally {
      await restored.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
