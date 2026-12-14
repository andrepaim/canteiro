import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { runner } from "../../vendor/work-ledger/src/connectors/run.ts";
import { preflight } from "../../vendor/work-ledger/src/connectors/wacli.ts";
import type { settings } from "../connections/private.ts";
import { registerSaldo } from "../connections/saldo.ts";
import { registerWhatsApp, whatsappReadOnly } from "../connections/whatsapp.ts";
import { label } from "../domain/common.ts";
import type { Workspace } from "../domain/types.ts";
import { Refusal } from "../server/storage.ts";
import { analyze } from "./analyze.ts";
import { chats, directory, periodSchema, read } from "./live.ts";
import { askModel, requestSchema } from "./openai.ts";
import { candidateSchema } from "./schema.ts";

type Dependencies = {
  get: () => Workspace;
  today: () => string;
  send: (projectId: string, revision: number, type: string, data: unknown) => void;
  readFile: (projectId: string, id: string) => { bytes: Buffer; mime: string; name: string };
  owner: (req: FastifyRequest) => string;
  config: ReturnType<typeof settings>;
  demo: boolean;
};
export async function register(app: FastifyInstance, deps: Dependencies) {
  const { config, demo } = deps;
  async function checked<T>(callback: () => Promise<T>) {
    try {
      return await callback();
    } catch (e) {
      if (e instanceof Error && e.constructor === Error) throw new Refusal(e.message);
      throw e;
    }
  }
  const disabled = "Recurso externo desativado nesta instalação.";
  const service = z.enum(["WhatsApp", "Saldo", "OpenAI"]);
  const enabled = (name: z.infer<typeof service>) => {
    const env = { WhatsApp: process.env.CANTEIRO_WACLI, Saldo: process.env.CANTEIRO_SALDO, OpenAI: "1" }[name];
    return !demo && (config.get("on." + name) ?? env) === "1";
  };
  const model = () => config.get("model") ?? process.env.CANTEIRO_OPENAI_MODEL?.trim() ?? "";
  const key = () => config.get("key") ?? process.env.CANTEIRO_OPENAI_KEY?.trim() ?? "";
  const options = () => ({
    WhatsApp: enabled("WhatsApp"),
    Saldo: enabled("Saldo"),
    model: enabled("OpenAI") && !!key() && !!model(),
  });
  const setup = () => ({
    ...options(),
    demo,
    configured: !demo && !!key(),
    saved: !demo && !!config.get("key"),
    modelName: demo ? "" : model(),
    aiEnabled: enabled("OpenAI"),
  });
  const project = (id: string) => {
    const p = deps.get().projects.find((x) => x.id === id);
    if (!p) throw Error("Obra não encontrada.");
    return p;
  };
  const ai = () => {
    if (!options().model) throw new Refusal(disabled);
    return { key: key(), model: model(), fetcher: fetch };
  };
  app.get("/api/ai/options", async () => options());
  app.get("/api/ai/settings", async () => setup());
  app.post("/api/ai/settings", async (req) => {
    if (demo) throw new Refusal(disabled);
    const v = z
      .discriminatedUnion("action", [
        z.strictObject({ action: z.literal("toggle"), service, enabled: z.boolean() }),
        z.strictObject({
          action: z.literal("credentials"),
          model: z
            .string()
            .trim()
            .regex(/^[\w.:/-]{1,140}$/),
          key: z.string().trim().min(10).max(512).regex(/^\S+$/).optional(),
        }),
        z.strictObject({ action: z.literal("remove") }),
      ])
      .parse(req.body);
    if (v.action === "toggle") config.set("on." + v.service, v.enabled ? "1" : "0");
    else if (v.action === "credentials") {
      if (!v.key && !key()) throw new Refusal("Informe a chave da OpenAI.");
      if (v.key) config.set("key", v.key);
      config.set("model", v.model);
      config.set("on.OpenAI", "1");
    } else {
      config.set("key", "");
      config.set("model", "");
      config.set("on.OpenAI", "0");
    }
    return setup();
  });
  app.post("/api/ai/test", async () => {
    const config = ai();
    try {
      const response = await fetch("https://api.openai.com/v1/models/" + encodeURIComponent(config.model), {
        headers: { Authorization: "Bearer " + config.key },
        redirect: "error",
        signal: AbortSignal.timeout(12000),
      });
      await response.body?.cancel();
      if (response.ok) return { ok: true };
      throw new Refusal(
        response.status === 401 ? "Chave recusada pela OpenAI." : "Não foi possível verificar o acesso a esse modelo.",
      );
    } catch (e) {
      if (e instanceof Refusal) throw e;
      throw new Refusal("Falha de conexão com a OpenAI.");
    }
  });
  const wa = () => enabled("WhatsApp");
  const checkWa = () => {
    if (!wa()) throw new Refusal(disabled);
  };
  await registerWhatsApp(app, { enabled: wa, owner: deps.owner });
  await registerSaldo(app, { enabled: () => enabled("Saldo"), get: config.get, set: config.set });
  app.get("/api/ai/whatsapp/status", async () => {
    checkWa();
    const readOnly = whatsappReadOnly();
    const run = runner("wacli", { timeoutMs: 12000 });
    const result = await preflight(run);
    if (result.ok) return { connected: true, readOnly, syncedAt: result.value.syncedAt };
    const problem = result.refusal.problem;
    // A fresh installation has no store yet. Session state is independent of archive readiness.
    if (problem === "unexpected-answer") {
      const status = await run(["--read-only", "--json", "auth", "status"]);
      if (status.ok && status.value.exitCode === 0) {
        try {
          const session = z
            .object({ success: z.literal(true), data: z.object({ authenticated: z.boolean() }) })
            .parse(JSON.parse(status.value.stdout));
          const connected = session.data.authenticated;
          return { connected, readOnly, problem: connected ? "archive-unavailable" : "not-signed-in" };
        } catch {
          // Keep the original preflight error and never expose CLI output.
        }
      }
    }
    return { connected: false, readOnly, problem };
  });
  app.post("/api/ai/directory", async (req) =>
    checked(async () => {
      checkWa();
      const { query, filter } = z
        .strictObject({
          query: z.string().trim().max(100),
          filter: z.enum(["Todos", "Contatos", "Grupos"]).default("Todos"),
        })
        .parse(req.body);
      return directory(runner("wacli"), query, filter);
    }),
  );
  app.post("/api/ai/chats", async () =>
    checked(async () => {
      checkWa();
      return chats(runner("wacli"));
    }),
  );
  app.post("/api/ai/read", async (req) =>
    checked(async () => {
      const input = periodSchema.safeParse(req.body);
      if (!input.success) throw Error("Confira a origem e o período.");
      if (!options()[input.data.source]) throw Error(disabled);
      return read(
        project(input.data.projectId),
        deps.today(),
        input.data,
        runner(input.data.source === "WhatsApp" ? "wacli" : "saldo"),
      );
    }),
  );
  app.post("/api/ai/analyze", async (req) =>
    checked(async () => {
      const config = ai();
      const { projectId, items } = z
        .strictObject({ projectId: label, consent: z.literal(true), items: z.array(candidateSchema).min(1).max(20) })
        .parse(req.body);
      return analyze(project(projectId), deps.today(), items, config);
    }),
  );
  app.post("/api/ai/model", async (req) =>
    checked(async () => {
      const config = ai();
      const input = requestSchema.safeParse(req.body);
      if (!input.success) throw Error("Confira o pedido e autorize o envio à OpenAI.");
      const p = project(input.data.projectId),
        id = input.data.fileId;
      if (id && !p.files.some((f) => f.id === id)) throw Error("Arquivo indisponível nesta obra.");
      return askModel(p, deps.today(), input.data, id ? deps.readFile(p.id, id) : undefined, config);
    }),
  );
}
