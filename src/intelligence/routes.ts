import type { FastifyInstance } from "fastify";
import { runner } from "../../vendor/work-ledger/src/connectors/run.ts";
import type { Workspace } from "../domain/types.ts";
import { Refusal } from "../server/storage.ts";
import { chats, periodSchema, read } from "./live.ts";
import { askModel, requestSchema } from "./openai.ts";

type Dependencies = {
  get: () => Workspace;
  today: () => string;
  send: (projectId: string, revision: number, type: string, data: unknown) => void;
  readFile: (projectId: string, id: string) => { bytes: Buffer; mime: string; name: string };
  demo?: boolean;
};
export async function register(app: FastifyInstance, deps: Dependencies): Promise<void> {
  async function checked<T>(callback: () => Promise<T>) {
    try {
      return await callback();
    } catch (e) {
      if (e instanceof Error && e.constructor === Error) throw new Refusal(e.message);
      throw e;
    }
  }
  const key = process.env.CANTEIRO_OPENAI_KEY?.trim();
  const model = process.env.CANTEIRO_OPENAI_MODEL?.trim();
  const options = {
    WhatsApp: !deps.demo && process.env.CANTEIRO_WACLI === "1",
    Saldo: !deps.demo && process.env.CANTEIRO_SALDO === "1",
    model: !deps.demo && Boolean(key && model),
  };
  const disabled = "Recurso externo desativado nesta instalação.";
  const project = (id: string) => {
    const p = deps.get().projects.find((x) => x.id === id);
    if (!p) throw Error("Obra não encontrada.");
    return p;
  };
  app.get("/api/ai/options", async () => options);
  app.post("/api/ai/chats", async () =>
    checked(async () => {
      if (!options.WhatsApp) throw Error(disabled);
      return chats(runner("wacli"));
    }),
  );
  app.post("/api/ai/read", async (req) =>
    checked(async () => {
      const input = periodSchema.safeParse(req.body);
      if (!input.success) throw Error("Confira a origem e o período.");
      if (!options[input.data.source]) throw Error(disabled);
      return read(
        project(input.data.projectId),
        deps.today(),
        input.data,
        runner(input.data.source === "WhatsApp" ? "wacli" : "saldo"),
      );
    }),
  );
  app.post("/api/ai/model", async (req) =>
    checked(async () => {
      if (!options.model || !key || !model) throw Error(disabled);
      const input = requestSchema.safeParse(req.body);
      if (!input.success) throw Error("Confira o pedido e autorize o envio à OpenAI.");
      const p = project(input.data.projectId);
      const id = input.data.fileId;
      if (id && !p.files.some((f) => f.id === id)) throw Error("Arquivo indisponível nesta obra.");
      return askModel(p, deps.today(), input.data, id ? deps.readFile(p.id, id) : undefined, {
        key,
        model,
        fetcher: fetch,
      });
    }),
  );
}
