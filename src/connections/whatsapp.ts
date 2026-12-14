import { type ChildProcess, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import QRCode from "qrcode";
import { z } from "zod";
import { runner } from "../../vendor/work-ledger/src/connectors/run.ts";
import { Refusal } from "../server/storage.ts";

const start = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("qr") }),
  z.strictObject({ mode: z.literal("phone"), phone: z.string().regex(/^[1-9]\d{7,14}$/) }),
  z.strictObject({ mode: z.literal("sync") }),
]);
const ticket = z.strictObject({ id: z.string().uuid() });
type Input = z.infer<typeof start>;
type Dependencies = { enabled: () => boolean; owner: (req: FastifyRequest) => string };
export type PairingState = {
  id: string;
  mode: Input["mode"];
  state: "checking" | "waiting" | "syncing" | "done" | "error";
  message?: string;
  image?: string;
  code?: string;
  validUntil?: number;
};
type Job = {
  owner: string;
  view: PairingState;
  serial: number;
  child?: ChildProcess;
  until: number;
  lastPoll: number;
  ended?: number;
};
const failure =
  "O wacli não concluiu a operação. Confira a instalação, a conexão e se outra sincronização está em andamento.";
const blocked = "O WhatsApp está desativado ou em modo somente leitura.";
const expired = "Tempo esgotado. Confira a conexão antes de tentar outra vez.";

function clearSecret(job: Job) {
  job.serial++;
  delete job.view.image;
  delete job.view.code;
  delete job.view.validUntil;
}
function finish(job: Job, message?: string) {
  if (job.ended !== undefined) return;
  clearSecret(job);
  job.ended = Date.now();
  job.view.state = message ? "error" : "done";
  if (message) job.view.message = message;
  const child = job.child;
  if (child) {
    child.kill("SIGTERM");
    const hardStop = setTimeout(() => {
      if (job.child === child) child.kill("SIGKILL");
    }, 2000);
    hardStop.unref();
    child.once("close", () => clearTimeout(hardStop));
  }
}
function event(job: Job, line: string) {
  if (job.ended !== undefined || job.view.state === "syncing") return;
  let input: unknown;
  try {
    input = JSON.parse(line);
  } catch {
    return;
  }
  const parsed = z
    .object({ event: z.string(), data: z.object({ code: z.string().min(1).max(1024).optional() }).optional() })
    .safeParse(input);
  if (!parsed.success) return;
  const { event, data } = parsed.data;
  const code = data?.code;
  if (event === "connected") {
    clearSecret(job);
    job.view.state = "syncing";
  } else if (event === "pair_code" && job.view.mode === "phone" && code && /^[A-Z0-9]{4}-?[A-Z0-9]{4}$/i.test(code)) {
    clearSecret(job);
    job.view.code = code;
    job.view.validUntil = Date.now() + 60000;
  } else if (event === "qr_code" && job.view.mode === "qr" && code) {
    clearSecret(job);
    // Limit QR rendering independently of the byte cap on stderr.
    if (job.serial > 20) {
      finish(job, failure);
      return;
    }
    const serial = job.serial;
    job.view.validUntil = Date.now() + 60000;
    // Render locally. Neither the source text nor any arbitrary CLI diagnostics leave the server.
    void QRCode.toDataURL(code, { width: 360, margin: 4, errorCorrectionLevel: "M" })
      .then((image) => {
        if (job.serial === serial) job.view.image = image;
      })
      .catch(() => {
        if (job.serial === serial) finish(job, failure);
      });
  }
}

function run(job: Job, args: string[], done: (result: unknown) => void) {
  const child = spawn("wacli", args, { stdio: ["ignore", "pipe", "pipe"], shell: false, windowsHide: true });
  job.child = child;
  let output = "",
    pending = "",
    received = 0;
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (text: string) => {
    if (job.ended !== undefined) return;
    if (output.length + text.length > 16384) {
      finish(job, failure);
      return;
    }
    output += text;
  });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (text: string) => {
    if (job.ended !== undefined || job.view.state !== "waiting") return;
    received += text.length;
    if (received > 65536) {
      finish(job, failure);
      return;
    }
    const lines = (pending + text).split("\n");
    pending = lines.pop() ?? "";
    for (const line of lines) event(job, line);
  });
  child.once("error", () => finish(job, failure));
  child.once("close", (status) => {
    job.child = undefined;
    pending = "";
    if (job.ended !== undefined) return;
    if (status !== 0) {
      finish(job, failure);
      return;
    }
    try {
      const envelope = z.object({ success: z.literal(true), data: z.unknown() }).parse(JSON.parse(output));
      done(envelope.data);
    } catch {
      finish(job, failure);
    }
  });
}

export function whatsappReadOnly() {
  return !/^(?:0|false|no|off)?$/i.test(process.env.WACLI_READONLY?.trim() ?? "");
}

export function registerWhatsApp(app: FastifyInstance, deps: Dependencies) {
  let job: Job | undefined;
  let scheduled = false;
  const writable = () => deps.enabled() && !whatsappReadOnly();
  function session(req: FastifyRequest) {
    const token = deps.owner(req);
    if (!token) throw new Refusal("Entre novamente para continuar.", 401);
    return createHash("sha256").update(token).digest("hex");
  }
  function check() {
    const now = Date.now();
    if (!job) return;
    if (job.ended !== undefined) {
      if (!job.child && now - job.ended > 30000) job = undefined;
      return;
    }
    if (!writable()) finish(job, blocked);
    else if (now >= job.until || now - job.lastPoll > 45000) finish(job, expired);
    else if (job.view.validUntil && now >= job.view.validUntil) clearSecret(job);
  }
  const timer = setInterval(check, 1000);
  timer.unref();
  app.addHook("onClose", async () => {
    clearInterval(timer);
    if (job) finish(job, "Operação interrompida.");
  });
  function begin(active: Job, input: Input) {
    run(active, ["--read-only", "--json", "auth", "status"], (result) => {
      const { authenticated } = z.object({ authenticated: z.boolean() }).parse(result);
      if (!writable()) {
        finish(active, blocked);
        return;
      }
      if (authenticated && input.mode !== "sync") {
        finish(active, "Já existe uma conta conectada. Atualize a tela para consultar a sessão.");
        return;
      }
      if (!authenticated && input.mode === "sync") {
        finish(active, "Conecte uma conta antes de sincronizar.");
        return;
      }
      // wacli 0.26 rejects --qr-format text with --json. --events emits qr_code on
      // stderr with the default format, keeping stdout solely for the final envelope.
      const args = input.mode === "sync" ? ["sync", "--once", "--presence-mode", "quiet"] : ["auth"];
      if (input.mode === "phone") args.push("--phone", input.phone);
      active.until = Date.now() + 180000;
      active.view.state = input.mode === "sync" ? "syncing" : "waiting";
      run(active, ["--events", "--json", ...args, "--idle-exit", "15s"], (result) => {
        if (active.view.mode === "sync")
          z.object({ synced: z.literal(true), messages_stored: z.number().int().nonnegative() }).parse(result);
        else z.object({ authenticated: z.literal(true) }).parse(result);
        finish(active);
      });
    });
  }
  function owned(req: FastifyRequest) {
    const owner = session(req);
    const checked = ticket.safeParse(req.body);
    if (!checked.success) throw new Refusal("Identificador de operação inválido.");
    const { id } = checked.data;
    check();
    if (!job || job.view.id !== id || job.owner !== owner)
      throw new Refusal("Operação indisponível ou encerrada.", 404);
    return job;
  }
  app.post("/api/ai/wa/start", async (req, reply) => {
    const owner = session(req);
    if (!writable()) throw new Refusal(blocked, 403);
    const input = start.safeParse(req.body);
    if (!input.success) throw new Refusal("Selecione um método e confira o número com código do país e DDD.");
    check();
    if (scheduled || (job && (job.child || job.ended === undefined)))
      throw new Refusal("Há uma operação do WhatsApp em andamento.", 409);
    job = {
      owner,
      view: { mode: input.data.mode, state: "checking", id: randomUUID() },
      serial: 0,
      until: Date.now() + 10000,
      lastPoll: Date.now(),
    };
    try {
      begin(job, input.data);
    } catch {
      finish(job, failure);
    }
    return reply.header("Cache-Control", "no-store").send(job.view);
  });
  app.post("/api/ai/wa/status", async (req, reply) => {
    const active = owned(req);
    active.lastPoll = Date.now();
    return reply.header("Cache-Control", "no-store").send(active.view);
  });
  app.post("/api/ai/wa/cancel", async (req) => {
    const active = owned(req);
    finish(active, "Operação interrompida. Confira o estado da conta no WhatsApp.");
    return { ok: true };
  });

  return async () => {
    check();
    if (!writable() || scheduled || (job && (job.child || job.ended === undefined)))
      throw Error("WhatsApp indisponível ou ocupado.");
    scheduled = true;
    try {
      const result = await runner("wacli", { timeoutMs: 180000 })([
        "--json",
        "sync",
        "--once",
        "--presence-mode",
        "quiet",
        "--idle-exit",
        "10s",
      ]);
      if (!result.ok || result.value.exitCode !== 0) throw Error("Confira a sincronização do WhatsApp.");
      z.object({ success: z.literal(true), data: z.object({ synced: z.literal(true) }) }).parse(
        JSON.parse(result.value.stdout),
      );
    } finally {
      scheduled = false;
    }
  };
}
