import { Building2, KeyRound, RefreshCw, Stethoscope } from "lucide-react";
import { useEffect, useState } from "react";
import { message, request } from "../ui/api.ts";
import { Badge, Field, Modal } from "../ui/common.tsx";
import type { SaldoStatus } from "./saldo.ts";
import "./saldo.css";

type Status = SaldoStatus & { syncing: boolean };
type Diagnostic = { healthy: boolean; checks: { label: string; status: "pass" | "warning" | "fail" | "skipped" }[] };
const results = { pass: "OK", warning: "Atenção", fail: "Falha", skipped: "Ignorado" };
const latest = { completed: "Concluída", running: "Em andamento", failed: "Falhou", never: "Sem registro" };
const confirmations = {
  sync: {
    title: "Sincronizar o Saldo?",
    detail:
      "O Saldo vai consultar a Pluggy e gravar a atualização incremental de todas as conexões configuradas no perfil local do servidor. Os movimentos de cada obra continuam sujeitos à revisão. Nenhum pagamento será feito.",
    submit: "Confirmar sincronização",
  },
  remove: {
    title: "Remover as credenciais?",
    detail:
      "As chaves e os Item IDs salvos no Canteiro serão removidos. O perfil local e as credenciais externas do Saldo continuam disponíveis.",
    submit: "Remover credenciais",
  },
  online: {
    title: "Verificar acesso à Pluggy?",
    detail:
      "O Saldo vai consultar a Pluggy com as credenciais configuradas para verificar as conexões. O teste não altera o extrato.",
    submit: "Testar conexão",
  },
};
type Action = keyof typeof confirmations;
const details = (status: Status) => {
  const time = status.completedAt;
  if (time)
    return new Date(time).toLocaleString("pt-BR", {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: "America/Sao_Paulo",
    });
  return latest[status.latestSync];
};
export function SaldoPanel({ onChange }: { onChange: () => void }) {
  const [status, setStatus] = useState<Status>();
  const [report, setReport] = useState<Diagnostic>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("Carregando perfil local…");
  const [editing, setEditing] = useState(false);
  const [action, setAction] = useState<Action>();
  useEffect(() => {
    let alive = true;
    request<Status>("ai/saldo/status")
      .then((s) => {
        if (alive) setStatus(s);
      })
      .catch((e) => {
        if (alive) setError(message(e));
      })
      .finally(() => {
        if (alive) setBusy("");
      });
    return () => {
      alive = false;
    };
  }, []);
  async function execute(op: Action | "refresh" | "local" | "save", data?: unknown) {
    if (busy) return;
    setBusy(op === "sync" ? "Sincronizando o Saldo…" : "Consultando o Saldo…");
    setError("");
    setNotice("");
    setReport(undefined);
    setAction(undefined);
    try {
      if (op === "local" || op === "online") {
        setReport(
          await request<Diagnostic>("ai/saldo/diagnose", op === "online" ? { online: true, confirm: true } : {}),
        );
        return;
      }
      if (op === "save") {
        await request("ai/saldo/credentials", data);
        setEditing(false);
        setNotice(
          status?.missingProfile
            ? "Credenciais salvas. Sincronize para criar o perfil local."
            : "Credenciais salvas. Teste a conexão antes de sincronizar.",
        );
      }
      if (op === "remove") {
        await request("ai/saldo/remove", { confirm: true });
        setNotice("As credenciais do Canteiro foram removidas.");
      }
      if (op === "sync") {
        await request("ai/saldo/sync", { confirm: true });
        setNotice("Sincronização concluída. Confira as contas disponíveis.");
      }
      setStatus(await request<Status>("ai/saldo/status"));
      onChange();
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy("");
    }
  }
  const disabled = !!busy || status?.syncing;
  return (
    <div className="saldo-panel stack">
      {status && (
        <div className="saldo-metrics">
          <div>
            <small>Perfil do servidor</small>
            <strong>
              <Building2 size={16} /> {status.accounts} {status.accounts === 1 ? "conta" : "contas"}
            </strong>
          </div>
          <div>
            <small>Última sincronização · Brasília</small>
            <strong>{details(status)}</strong>
          </div>
          <div>
            <small>Credenciais Pluggy</small>
            <strong>{status.configured ? "Salvas no Canteiro" : "Usar perfil do Saldo"}</strong>
          </div>
        </div>
      )}
      {status && !status.connected && (
        <p className="muted">
          {status.message}{" "}
          {status.missingProfile
            ? "O perfil local ainda não existe. Confira o usuário do servidor ou configure a Pluggy e faça a primeira sincronização para liberar o teste de conexão."
            : status.available && !status.configured
              ? "Se já usa o Saldo neste servidor, mantenha o perfil existente. Para começar do zero, configure a Pluggy e sincronize."
              : ""}
        </p>
      )}
      {status?.readOnly && (
        <p className="muted">O servidor está em modo de somente leitura. A sincronização está desativada.</p>
      )}
      <div className="actions">
        <button type="button" className="btn small" disabled={!!busy} onClick={() => execute("refresh")}>
          <RefreshCw />
          Atualizar perfil local
        </button>
        <button
          type="button"
          className="btn small"
          disabled={disabled || !status?.available}
          onClick={() => execute("local")}
        >
          <Stethoscope />
          Diagnóstico local
        </button>
        <button
          type="button"
          className="btn small"
          disabled={disabled || !status?.available || status.missingProfile}
          onClick={() => setAction("online")}
        >
          Testar conexão
        </button>
        <button
          type="button"
          className="btn small primary"
          disabled={disabled || status?.readOnly || status?.latestSync === "running" || !status?.available}
          onClick={() => setAction("sync")}
        >
          Sincronizar agora
        </button>
      </div>
      {busy && (
        <p role="status" className="muted">
          {busy}
        </p>
      )}
      {notice && (
        <p role="status" className="positive">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="inline-error">
          {error}
        </p>
      )}
      {report && (
        <div className="saldo-report">
          <h3>{report.healthy ? "Diagnóstico concluído" : "Revise os pontos indicados no Saldo"}</h3>
          {report.checks.map((c) => (
            <div className="list-row" key={c.label}>
              {c.label}
              <Badge
                tone={
                  c.status === "pass"
                    ? "good"
                    : c.status === "fail"
                      ? "danger"
                      : c.status === "warning"
                        ? "warn"
                        : "neutral"
                }
              >
                {results[c.status]}
              </Badge>
            </div>
          ))}
        </div>
      )}
      <div className="actions">
        <button
          type="button"
          className="btn small"
          disabled={disabled}
          onClick={() => {
            setError("");
            setEditing(true);
          }}
        >
          <KeyRound />
          {status?.configured ? "Editar credenciais" : "Configurar Pluggy"}
        </button>
        {status?.configured && (
          <button type="button" className="btn small danger" disabled={disabled} onClick={() => setAction("remove")}>
            Remover credenciais
          </button>
        )}
      </div>
      {editing && (
        <Modal title="Configurar Pluggy" close={() => setEditing(false)}>
          <form
            className="stack saldo-form"
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              const read = (name: string) => String(form.get(name) ?? "").trim();
              const clientId = read("clientId"),
                clientSecret = read("clientSecret"),
                itemIds = read("itemIds")
                  .split(/[\n,]/)
                  .map((i) => i.trim())
                  .filter(Boolean);
              if (!clientId && !clientSecret && !itemIds.length) {
                setError("Informe o que deseja alterar.");
                return;
              }
              void execute("save", {
                ...(clientId ? { clientId } : {}),
                ...(clientSecret ? { clientSecret } : {}),
                ...(itemIds.length ? { itemIds } : {}),
              });
            }}
          >
            <div>
              <h3>1. Abra sua aplicação</h3>
              <p>
                No{" "}
                <a href="https://dashboard.pluggy.ai" target="_blank" rel="noreferrer">
                  painel da Pluggy
                </a>
                , abra Applications e crie ou selecione sua aplicação. Copie as duas chaves.
              </p>
            </div>
            {status?.configured && <p className="muted">Campos vazios mantêm os valores já salvos.</p>}
            <Field label="Client ID">
              <input
                type="password"
                name="clientId"
                required={!status?.configured}
                maxLength={1024}
                autoComplete="off"
                spellCheck={false}
              />
            </Field>
            <Field label="Client Secret">
              <input
                type="password"
                name="clientSecret"
                required={!status?.configured}
                maxLength={1024}
                autoComplete="new-password"
                spellCheck={false}
              />
            </Field>
            <div>
              <h3>2. Conecte os bancos</h3>
              <p>
                Acesse{" "}
                <a href="https://meu.pluggy.ai" target="_blank" rel="noreferrer">
                  meu.pluggy.ai
                </a>{" "}
                e autorize cada conexão no banco. Volte à aplicação e selecione <b>Ir para Demo</b>. No menu de três
                pontos, escolha <b>Copiar Item ID</b>.
              </p>
            </div>
            <Field label="Item IDs" hint="Um por linha ou separados por vírgulas. Ao editar, inclua todos os bancos.">
              <textarea name="itemIds" spellCheck={false} autoComplete="off" required={!status?.configured} />
            </Field>
            <p className="muted">
              As credenciais ficam no armazenamento privado do servidor, fora das obras. Salvar não inicia uma
              sincronização.
            </p>
            {error && (
              <p role="alert" className="inline-error">
                {error}
              </p>
            )}
            <div className="actions">
              <button className="btn primary" disabled={!!busy} type="submit">
                Salvar credenciais
              </button>
              <button type="button" className="btn" onClick={() => setEditing(false)}>
                Cancelar
              </button>
            </div>
          </form>
        </Modal>
      )}
      {action && (
        <Modal title={confirmations[action].title} close={() => setAction(undefined)}>
          <div className="stack">
            <p>{confirmations[action].detail}</p>
            <div className="actions">
              <button type="button" className="btn primary" onClick={() => execute(action)}>
                {confirmations[action].submit}
              </button>
              <button type="button" className="btn" onClick={() => setAction(undefined)}>
                Cancelar
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
