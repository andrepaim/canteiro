import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { existsSync } from "node:fs";
import multipart from "@fastify/multipart";
import serveStatic from "@fastify/static";
import Fastify, { type FastifyRequest } from "fastify";
import { z } from "zod";
import { dayIn, jobTimeZone } from "../../vendor/work-ledger/src/core/days.ts";
import { settings } from "../connections/private.ts";
import { label } from "../domain/common.ts";
import { portal } from "../domain/portal.ts";
import { applyOwner, createWorkspace, getProject } from "../domain/workspace.ts";
import { clientDecision, clientQuote } from "../finance/model.ts";
import { register } from "../intelligence/routes.ts";
import { shareable } from "../site/model.ts";
import { archive, Refusal } from "./storage.ts";

const key = z.string().uuid();
const command = z.object({
  key,
  revision: z.number().int().nonnegative(),
  projectId: z.string().max(120),
  type: label,
  data: z.unknown(),
});
const digest = (s: string) => createHash("sha256").update(s).digest();
const cookie = (req: FastifyRequest) => req.headers.cookie?.match(/(?:^|;\s*)canteiro=([a-zA-Z0-9_-]+)/)?.[1] ?? "";
function fileType(bytes: Buffer) {
  if (bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) return "image/png";
  if (bytes.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"))) return "image/jpeg";
  if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (bytes.toString("ascii", 0, 5) === "%PDF-") return "application/pdf";
  if (bytes.toString("ascii", 0, 4) === "OggS") return "audio/ogg";
  if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WAVE") return "audio/wav";
  if (bytes.toString("ascii", 0, 3) === "ID3" || (bytes[0] === 255 && (bytes[1] & 224) === 224)) return "audio/mpeg";
  if (bytes.toString("ascii", 4, 8) === "ftyp") return "audio/mp4";
  if (bytes.subarray(0, 4).equals(Buffer.from("1a45dfa3", "hex"))) return "audio/webm";
  throw new Refusal("Use uma imagem JPEG, PNG ou WebP, um PDF ou um arquivo de áudio válido.");
}
type Options = { file: string; demo: boolean; password: string; origin?: string; dist?: string; clock?: () => number };
export async function buildApp(options: Options) {
  const { demo, password, origin } = options;
  if (!demo && (password.trim().length < 12 || password.length > 1024))
    throw Error("Defina uma senha com pelo menos 12 caracteres.");
  const app = Fastify({ logger: false, bodyLimit: 3 * 1024 * 1024, requestTimeout: 90000 });
  const time = options.clock ?? Date.now;
  const today = () => dayIn(new Date(time()).toISOString(), jobTimeZone);
  const clock = () => ({ id: randomUUID, today: today(), now: new Date(time()).toISOString() });
  const db = archive(options.file, () => createWorkspace(today(), randomUUID, demo));
  app.addHook("onClose", async () => db.close());
  const https = origin?.startsWith("https:");
  const cookieFlags = "; HttpOnly; SameSite=Strict; Path=/" + (https ? "; Secure" : "");
  app.addHook("onRequest", async (req, reply) => {
    const host = req.headers.host ?? "";
    const site = origin ?? "http://" + host;
    if (origin ? host !== new URL(origin).host : !/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host))
      throw new Refusal("Endereço desconhecido.", 403);
    reply
      .header("Cache-Control", "no-store")
      .header("X-Content-Type-Options", "nosniff")
      .header("Referrer-Policy", "no-referrer");
    reply.header(
      "Content-Security-Policy",
      "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; form-action 'self'",
    );
    if (req.method !== "GET" && req.method !== "HEAD" && req.headers.origin !== site)
      throw new Refusal("Origem não permitida.", 403);
    const path = req.routeOptions.url ?? "";
    if (
      path.startsWith("/api/") &&
      !["/api/session", "/api/login"].includes(path) &&
      !path.startsWith("/api/client/") &&
      !db.valid(cookie(req), time())
    )
      throw new Refusal("Entre novamente para continuar.", 401);
  });
  app.setErrorHandler((error, _, reply) => {
    if (error instanceof z.ZodError)
      return reply.status(400).send({ error: "Confira os campos obrigatórios e os valores informados." });
    if (error instanceof Refusal) return reply.status(error.statusCode).send({ error: error.message });
    const code = (error as { statusCode?: number }).statusCode;
    if (code === 413) return reply.status(code).send({ error: "O arquivo ou pedido é muito grande." });
    if (code && code >= 400 && code < 500) return reply.status(code).send({ error: "Pedido inválido." });
    return reply.status(500).send({ error: "Não foi possível concluir a operação." });
  });
  const limited = { start: 0, count: 0 };
  app.get("/api/session", async (req) => ({ demo, logged: db.valid(cookie(req), time()) }));
  app.post("/api/login", async (req, reply) => {
    if (time() - limited.start >= 60000) {
      limited.start = time();
      limited.count = 0;
    }
    if (limited.count >= 10) throw new Refusal("Aguarde um minuto e tente de novo.", 429);
    const input = z.object({ password: z.string().max(1024) }).parse(req.body);
    if (!demo && !timingSafeEqual(digest(input.password), digest(password))) {
      limited.count++;
      throw new Refusal("Senha incorreta.", 401);
    }
    limited.count = 0;
    db.logout(cookie(req));
    reply.header("Set-Cookie", "canteiro=" + db.session(time() + 12 * 3600000) + cookieFlags);
    return { ok: true };
  });
  app.post("/api/logout", async (req, reply) => {
    db.logout(cookie(req));
    reply.header("Set-Cookie", "canteiro=; Max-Age=0" + cookieFlags);
    return { ok: true };
  });
  function state() {
    return { workspace: db.read(), events: db.events(), links: db.links(time()), today: today(), demo };
  }
  app.get("/api/workspace", async () => state());
  function run<T>(fn: () => T): T {
    try {
      return fn();
    } catch (error) {
      if (error instanceof Refusal || error instanceof z.ZodError) throw error;
      if (error instanceof Error && error.constructor === Error) throw new Refusal(error.message);
      throw error;
    }
  }
  function send(projectId: string, revision: number, type: string, data: unknown, key: string = randomUUID()) {
    const stamp = clock();
    return run(() =>
      db.change({ revision, key, type, id: projectId, actor: "owner", now: stamp.now }, (w) => {
        const previous = type === "project.edit" ? getProject(w, projectId).client : undefined;
        const result = applyOwner(w, projectId, type, data, stamp);
        if (previous !== undefined && previous !== getProject(w, projectId).client) db.revoke(projectId);
        return result;
      }),
    );
  }
  app.post("/api/command", async (req) => {
    const { revision, key, projectId, type, data } = command.parse(req.body);
    const selected = send(projectId, revision, type, data, key);
    return { ...state(), selected };
  });
  app.post("/api/share", async (req) => {
    const { id, days, revision } = z
      .object({ id: label, revision: z.number().int().nonnegative(), days: z.number().int().min(0).max(90) })
      .parse(req.body);
    run(() => getProject(db.read(), id));
    if (days === 0) {
      db.revoke(id);
      return { ok: true };
    }
    if (db.read().revision !== revision) throw new Refusal("Atualize a prévia antes de compartilhar.", 409);
    const token = db.issue(id, time() + days * 86400000);
    return { token };
  });
  await app.register(multipart, { limits: { files: 1, parts: 2, fileSize: 12 * 1024 * 1024 } });
  app.post("/api/files/:project", async (req) => {
    const { project } = z.object({ project: label }).parse(req.params);
    const { revision } = z.object({ revision: z.coerce.number().int().nonnegative() }).parse(req.query);
    const file = await req.file();
    if (!file) throw new Refusal("Escolha um arquivo.");
    const bytes = await file.toBuffer();
    const mime = fileType(bytes);
    const name = file.filename.replace(/[^\p{L}\p{N} _.()-]/gu, "_").slice(-150) || "arquivo";
    const id = randomUUID();
    run(() =>
      db.change({ revision, id: project, key: randomUUID(), type: "upload", actor: "owner", now: clock().now }, (w) => {
        const p = getProject(w, project);
        p.files.push({ id, name, mime, size: bytes.length, day: today() });
        db.put(project, id, name, mime, bytes);
        return p.id;
      }),
    );
    return { id, ...state() };
  });
  function readFile(project: string, id: string) {
    const found = db.file(project, id);
    if (!found) throw new Refusal("Arquivo indisponível.", 404);
    return found;
  }
  app.get("/api/files/:project/:id", async (req, reply) => {
    const { project, id } = z.object({ project: label, id: label }).parse(req.params);
    const f = readFile(project, id);
    return reply
      .header("Content-Disposition", "inline; filename*=UTF-8''" + encodeURIComponent(f.name))
      .type(f.mime)
      .send(f.bytes);
  });
  function guest(req: FastifyRequest) {
    const token = req.headers["x-canteiro-access"];
    const projectId = typeof token === "string" ? db.resolve(token, time()) : undefined;
    if (!projectId) throw new Refusal("Link indisponível ou vencido. Peça um novo acesso.", 403);
    return projectId;
  }
  app.get("/api/client/report", async (req) => {
    const p = guest(req),
      w = db.read();
    return { report: portal(getProject(w, p), w.business), revision: w.revision, today: today() };
  });
  app.get("/api/client/files/:id", async (req, reply) => {
    const p = guest(req);
    const { id } = z.object({ id: label }).parse(req.params);
    if (!shareable(getProject(db.read(), p)).includes(id)) throw new Refusal("Arquivo indisponível.", 404);
    const f = readFile(p, id);
    return reply.type(f.mime).send(f.bytes);
  });
  app.post("/api/client/decision", async (req) => {
    const p = guest(req);
    const v = z
      .object({
        kind: z.enum(["change", "quote"]),
        id: z.string().max(160),
        key,
        revision: z.number().int(),
        version: z.number().int().positive(),
        approved: z.boolean(),
      })
      .strict()
      .parse(req.body);
    const stamp = clock();
    run(() =>
      db.change(
        {
          revision: v.revision,
          key: v.key,
          type: "client." + v.kind + (v.approved ? ".approve" : ".reject"),
          id: p,
          actor: "client",
          now: stamp.now,
        },
        (w) => {
          const ctx = { ...stamp, workspace: w, project: getProject(w, p), actor: "client" as const };
          if (v.kind === "quote") clientQuote(ctx, v.version, v.approved);
          else clientDecision(ctx, v.id, v.version, v.approved);
          return p;
        },
      ),
    );
    return { ok: true };
  });
  const config = settings(options.file);
  app.addHook("onClose", async () => config.close());
  await register(app, { get: db.read, today, send, readFile, demo, config, local: !origin, owner: cookie });
  if (options.dist && existsSync(options.dist)) await app.register(serveStatic, { root: options.dist });
  return app;
}
