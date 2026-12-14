import { execFile } from "node:child_process";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";

const key = "saldo.pluggy";
const api = "/api/ai/saldo";
const token = z
  .string()
  .trim()
  .min(1)
  .max(1024)
  .regex(/^[!-~]+$/);
const credentials = z.strictObject({
  clientId: token,
  clientSecret: token,
  itemIds: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(180)
        .regex(/^[a-zA-Z0-9_-]+$/),
    )
    .min(1)
    .max(100),
});
type Credentials = z.infer<typeof credentials>;
type Dependencies = {
  enabled: () => boolean;
  get: (key: string) => string | undefined;
  set: (key: string, value: string) => void;
};
const cliStatus = z.object({
  missingProfile: z.boolean().optional(),
  accounts: z.number().int().nonnegative(),
  latestSync: z
    .object({
      status: z.enum(["completed", "failed", "running"]),
      completedAt: z.iso.datetime({ offset: true }).nullish(),
    })
    .nullable(),
  readOnly: z.object({ turnedOnBy: z.enum(["--read-only", "SALDO_READ_ONLY"]) }),
});
const schema = z.object({
  tables: z.array(z.object({ name: z.string(), columns: z.array(z.object({ name: z.string() })) })),
});
const rows = z.object({
  truncated: z.literal(false),
  rows: z
    .array(
      z.object({
        id: z
          .string()
          .min(1)
          .max(180)
          .refine((id) => id.trim() === id && !id.startsWith("-") && !id.includes("\0")),
        name: z.string().trim().max(512).nullable(),
      }),
    )
    .max(5000),
});
const report = z.object({
  mode: z.enum(["local", "online"]),
  healthy: z.boolean(),
  checks: z.array(
    z.object({
      id: z.string(),
      status: z.enum(["pass", "fail", "warning", "skipped"]),
    }),
  ),
});
const checkedLabels = new Map([
  ["mode.read_only", "Consulta em modo de leitura"],
  ["database.access", "Acesso ao perfil local"],
  ["doctor.remaining", "Outras verificações"],
  ["pluggy.authentication", "Autenticação na Pluggy"],
  ["pluggy.consents", "Autorizações bancárias"],
  ["pluggy.items.fresh", "Atualização das conexões"],
  ["pluggy.online", "Consulta à Pluggy"],
  ["pluggy.accounts.complete", "Contas disponíveis"],
  ["config.pluggy", "Credenciais e conexões"],
  ["database.schema", "Versão do perfil"],
  ["database.integrity", "Integridade dos dados"],
  ["database.foreign_keys", "Vínculos do perfil"],
  ["files.private_modes", "Privacidade dos arquivos"],
  ["sync.latest", "Última sincronização"],
  ["items.local_state", "Conexões locais"],
  ["transactions.available", "Movimentos locais"],
  ["pluggy.items.reachable", "Acesso às conexões na Pluggy"],
  ["pluggy.items.coverage", "Cobertura das conexões"],
]);
class SaldoError extends Error {
  status: number;
  constructor(text: string, status = 400) {
    super(text);
    this.status = status;
  }
}
const missing = "Instale o Saldo CLI no servidor e disponibilize o comando saldo.";
const unavailable = "Confira o perfil local e a versão do Saldo. Execute o diagnóstico para verificar a configuração.";
const invalid = "Confira o Client ID, o Client Secret e os Item IDs da sua aplicação Pluggy.";
const locked = "O Saldo está em modo de somente leitura. A sincronização está desativada.";
function readOnly() {
  return !/^(0|false|no|off|)$/i.test(process.env.SALDO_READ_ONLY?.trim() ?? "");
}
function stored(deps: Dependencies) {
  const raw = deps.get(key);
  if (!raw) return undefined;
  try {
    return credentials.parse(JSON.parse(raw));
  } catch {
    throw new SaldoError(invalid);
  }
}

// The CLI is the only boundary to Saldo. Credentials travel through the child's
// environment, never through command arguments or workspace snapshots.
type Operation = "status" | "schema" | "accounts" | "local" | "online" | "sync";
const commands: Record<Operation, string[]> = {
  status: ["status"],
  schema: ["query", "schema"],
  accounts: ["query", "run", "--max-rows", "5000"],
  local: ["doctor", "--local"],
  online: ["doctor", "--online"],
  sync: ["sync", "--yes"],
};
type Runner = (
  args: string[],
  env: NodeJS.ProcessEnv,
  input: string,
  timeout: number,
) => Promise<{ code: number; json: unknown }>;
const execute: Runner = (args, env, input, timeout) =>
  new Promise((resolve, reject) => {
    const proc = execFile(
      "saldo",
      args,
      { env, timeout, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
      (error, stdout) => {
        if (error?.code === "ENOENT") return reject(new SaldoError(missing, 503));
        if (error?.killed)
          return reject(
            new SaldoError("O Saldo demorou a responder. Confira a situação local antes de tentar novamente.", 504),
          );
        let json: unknown;
        try {
          json = JSON.parse(stdout);
        } catch {
          json = null;
        }
        resolve({ code: error ? (typeof error.code === "number" ? error.code : 1) : 0, json });
      },
    );
    proc.stdin?.on("error", () => {}).end(input);
  });
async function run(op: Operation, runner: Runner, access?: Credentials) {
  const writing = op === "sync";
  if (writing && readOnly()) throw new SaldoError(locked, 409);
  const args = ["--json", "--redact", ...(writing ? [] : ["--read-only"]), ...commands[op]];
  const env: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (
      /^(PATH|HOME|USERPROFILE|APPDATA|SYSTEMROOT|WINDIR|TEMP|TMPDIR|TMP|LANG|TZ|SALDO_HOME|SALDO_READ_ONLY|FINANCE_DB_PATH|NODE_EXTRA_CA_CERTS)$/i.test(
        name,
      )
    )
      env[name] = value;
    if (
      (op === "local" || op === "online" || writing) &&
      /^PLUGGY_(API_KEY|CLIENT_ID|CLIENT_SECRET|ITEM_IDS|CONFIG_FILE)$/.test(name)
    )
      env[name] = value;
  }
  if (access) {
    delete env.PLUGGY_API_KEY;
    env.PLUGGY_CLIENT_ID = access.clientId;
    env.PLUGGY_CLIENT_SECRET = access.clientSecret;
    env.PLUGGY_ITEM_IDS = access.itemIds.join(",");
  }
  const input = op === "accounts" ? "SELECT id, name FROM accounts ORDER BY name, id" : "";
  const result = await runner(args, env, input, writing ? 180000 : op === "online" ? 60000 : 30000);
  if (result.code === 0 || (result.code === 4 && (op === "local" || op === "online"))) return result.json;
  // Saldo reports NOT_FOUND (3) for a new profile until the first sync.
  if (op === "status" && result.code === 3)
    return { missingProfile: true, accounts: 0, latestSync: null, readOnly: { turnedOnBy: "--read-only" } };
  if (writing)
    throw new SaldoError(
      result.code === 4
        ? "O Saldo registrou um conflito. Aguarde a sincronização em curso e confira o perfil."
        : "A sincronização não terminou. Verifique o acesso à Pluggy, os Item IDs e a conexão.",
      409,
    );
  throw new SaldoError(unavailable, 503);
}

export async function saldoStatus(deps: Dependencies, runner: Runner = execute) {
  const configured = !!deps.get(key);
  const initial = {
    available: false,
    missingProfile: false,
    connected: false,
    configured,
    accounts: 0,
    readOnly: readOnly(),
    latestSync: "never" as const,
    completedAt: null,
    message: "Saldo desativado.",
  };
  if (!deps.enabled()) return initial;
  try {
    const status = cliStatus.safeParse(await run("status", runner));
    if (!status.success) return { ...initial, message: unavailable };
    const { accounts, latestSync, readOnly: mode } = status.data;
    return {
      ...initial,
      available: true,
      connected: accounts > 0,
      missingProfile: !!status.data.missingProfile,
      accounts,
      latestSync: latestSync?.status ?? ("never" as const),
      readOnly: initial.readOnly || mode.turnedOnBy === "SALDO_READ_ONLY",
      completedAt: latestSync?.status === "completed" ? (latestSync.completedAt ?? null) : null,
      message: accounts ? "Perfil local disponível." : "Nenhuma conta sincronizada.",
    };
  } catch (error) {
    return {
      ...initial,
      available: error instanceof SaldoError && error.message === unavailable,
      message: error instanceof SaldoError ? error.message : unavailable,
    };
  }
}
export type SaldoStatus = Awaited<ReturnType<typeof saldoStatus>>;
async function listAccounts(runner: Runner) {
  const result = schema.safeParse(await run("schema", runner));
  const columns = result.data?.tables.find((t) => t.name === "accounts")?.columns.map((c) => c.name);
  if (!columns?.includes("id") || !columns.includes("name"))
    throw new SaldoError("Atualize o Saldo CLI para consultar a lista de contas.", 409);
  const data = rows.safeParse(await run("accounts", runner));
  if (!data.success || new Set(data.data.rows.map((r) => r.id)).size !== data.data.rows.length)
    throw new SaldoError("O Saldo retornou uma lista incompleta de contas. Confira o perfil.", 409);
  return data.data.rows.map(({ id, name }, i) => ({ id, name: name?.slice(0, 180) || `Conta ${i + 1}` }));
}
const update = credentials.partial();
function parseAccess(deps: Dependencies, input: unknown) {
  const supplied = update.safeParse(input);
  if (!supplied.success) throw new SaldoError(invalid);
  const data = credentials.safeParse({ ...stored(deps), ...supplied.data });
  if (!data.success) throw new SaldoError(invalid);
  return { ...data.data, itemIds: [...new Set(data.data.itemIds)] };
}

export async function registerSaldo(app: FastifyInstance, deps: Dependencies, runner: Runner = execute) {
  let syncing = false;
  async function route(reply: FastifyReply, action: () => Promise<unknown>) {
    reply.header("Cache-Control", "no-store");
    if (!deps.enabled()) return reply.code(403).send({ error: "Ative o Saldo nesta instalação." });
    try {
      return await action();
    } catch (error) {
      const safe =
        error instanceof SaldoError
          ? error
          : new SaldoError("Falha ao consultar o Saldo. Confira a instalação e tente novamente.", 503);
      return reply.code(safe.status).send({ error: safe.message });
    }
  }
  function requireIdle() {
    if (syncing) throw new SaldoError("Já existe uma sincronização em andamento.", 409);
  }
  const confirmed = z.strictObject({ confirm: z.literal(true) });
  app.get(`${api}/status`, async (_, reply) =>
    route(reply, async () => ({ ...(await saldoStatus(deps, runner)), syncing })),
  );
  app.get(`${api}/accounts`, async (_, reply) => route(reply, () => listAccounts(runner)));
  app.post(`${api}/credentials`, async (req, reply) =>
    route(reply, async () => {
      requireIdle();
      const access = parseAccess(deps, req.body);
      deps.set(key, JSON.stringify(access));
      return { saved: true, items: access.itemIds.length };
    }),
  );
  app.post(`${api}/remove`, async (req, reply) =>
    route(reply, async () => {
      requireIdle();
      if (!confirmed.safeParse(req.body).success) throw new SaldoError("Confirme a remoção das credenciais.");
      deps.set(key, "");
      return { removed: true };
    }),
  );
  app.post(`${api}/diagnose`, async (req, reply) =>
    route(reply, async () => {
      const input = z
        .strictObject({ online: z.boolean().default(false), confirm: z.literal(true).optional() })
        .safeParse(req.body);
      if (!input.success || (input.data.online && !input.data.confirm))
        throw new SaldoError("Confirme a consulta à Pluggy.");
      const mode = input.data.online ? "online" : "local";
      const parsed = report.safeParse(await run(mode, runner, stored(deps)));
      if (!parsed.success || parsed.data.mode !== mode) throw new SaldoError(unavailable);
      return {
        healthy: parsed.data.healthy,
        checks: parsed.data.checks.flatMap((c) => {
          const label = checkedLabels.get(c.id);
          return label ? [{ label, status: c.status }] : [];
        }),
      };
    }),
  );
  async function synchronize() {
    if (!deps.enabled()) throw new SaldoError("Ative o Saldo.");
    requireIdle();
    syncing = true;
    try {
      const result = await run("sync", runner, stored(deps));
      if (!z.object({ mode: z.string(), counts: z.object({}) }).safeParse(result).success)
        throw new SaldoError("Confira a conclusão da sincronização no Saldo antes de repetir.", 409);
      return { synced: true };
    } finally {
      syncing = false;
    }
  }
  app.post(`${api}/sync`, async (req, reply) =>
    route(reply, async () => {
      requireIdle();
      if (!confirmed.safeParse(req.body).success) throw new SaldoError("Confirme a sincronização incremental.");
      return synchronize();
    }),
  );
  return synchronize;
}
