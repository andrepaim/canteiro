import { ArrowUpRight, ExternalLink, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, explain } from "../intelligence/fields.tsx";
import { Badge, Field, Modal } from "../ui/common.tsx";
import type { PlanView } from "./chatgpt.ts";

type Attempt = { id: string; url: string };
const cancel = (id: string) => api("chatgpt/cancel", { id });
function Usage() {
  return (
    <a className="text-link" href="https://chatgpt.com/settings/usage" target="_blank" rel="noreferrer">
      Gerenciar uso <ExternalLink size={14} />
    </a>
  );
}
export function ChatGPT({ state, reload }: { state: PlanView; reload: () => Promise<void> }) {
  const [attempt, track] = useState<Attempt>(),
    [busy, wait] = useState(false);
  const [error, fail] = useState(""),
    [notice, tell] = useState(""),
    [logout, confirm] = useState<string>();
  const mounted = useRef(false),
    ticket = useRef("");
  const current = useRef(reload);
  useEffect(() => {
    current.current = reload;
  }, [reload]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (ticket.current) void cancel(ticket.current).catch(() => {});
      ticket.current = "";
    };
  }, []);
  useEffect(() => {
    if (!attempt) return;
    const { id } = attempt;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      if (stopped || ticket.current !== id) return;
      try {
        const result = await api<{ done: boolean }>("chatgpt/status", { id });
        if (stopped || ticket.current !== id) return;
        if (!result.done) {
          timer = setTimeout(poll, 1200);
          return;
        }
        ticket.current = "";
        await current.current();
        track(undefined);
      } catch (e) {
        if (stopped) return;
        ticket.current = "";
        track(undefined);
        fail(explain(e));
        await current.current().catch(() => {});
      }
    }
    timer = setTimeout(poll, 800);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [attempt]);
  async function start(account?: string) {
    const tab = window.open("about:blank", "_blank");
    if (tab) tab.opener = null;
    fail("");
    tell("");
    wait(true);
    try {
      const job = await api<Attempt>("chatgpt/start", { account });
      if (!mounted.current) {
        tab?.close();
        await cancel(job.id);
        return;
      }
      ticket.current = job.id;
      track(job);
      if (tab && !tab.closed) tab.location.replace(job.url);
    } catch (e) {
      tab?.close();
      fail(explain(e));
    } finally {
      wait(false);
    }
  }
  async function stop() {
    const id = ticket.current;
    ticket.current = "";
    track(undefined);
    wait(true);
    try {
      if (id) await cancel(id);
      await reload();
    } catch (e) {
      fail(explain(e));
    } finally {
      wait(false);
    }
  }
  async function manage(action: string, fields: Record<string, string> = {}) {
    confirm(undefined);
    fail("");
    tell("");
    wait(true);
    try {
      const response = await api<{ revoked?: boolean }>("chatgpt/manage", { action, ...fields });
      if (response.revoked === false)
        fail(
          "Sessão encerrada neste computador. A revogação remota não foi confirmada. Desconecte o Canteiro nas configurações do ChatGPT.",
        );
      else if (action === "models") tell("Conexão confirmada. Modelos atualizados sem enviar dados da obra.");
      else if (action === "model") tell("Modelo atualizado.");
      else if (action === "logout") tell("Sessão encerrada. Você pode entrar novamente com a mesma conta.");
    } catch (e) {
      fail(explain(e));
    } finally {
      await reload().catch((e) => fail(explain(e)));
      wait(false);
    }
  }
  const active = state.accounts.find((a) => a.id === state.active);
  return (
    <div className="stack chat-account">
      {attempt ? (
        <div className="stack">
          <b role="status">Aguardando autorização no ChatGPT…</b>
          <p>Conclua o login na outra aba. Depois, volte aqui para escolher o modelo.</p>
          <div className="actions">
            <a data-oai-siwc-button="" className="btn" target="_blank" href={attempt.url} rel="noreferrer">
              Abrir login <ArrowUpRight />
            </a>
            <button className="btn" onClick={stop}>
              Cancelar login
            </button>
          </div>
        </div>
      ) : (
        <>
          {active?.plan && (
            <div className="stack">
              <div className="row">
                <b>Usando o plano ChatGPT</b>
                <Usage />
              </div>
              {state.models.length > 0 ? (
                <Field label="Modelo do ChatGPT" hint="O modelo escolhido vale para todas as obras.">
                  <select
                    disabled={busy}
                    value={state.model}
                    onChange={(e) => manage("model", { slug: e.target.value })}
                  >
                    {state.models.map((m) => (
                      <option key={m.slug} value={m.slug}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </Field>
              ) : (
                <p>Atualize a lista de modelos para começar.</p>
              )}
              <div>
                <button className="btn small" disabled={busy} onClick={() => manage("models")}>
                  <RefreshCw /> Atualizar modelos
                </button>
              </div>
              <small>Para analisar fotos e PDFs, escolha um modelo compatível. Use o ditado local para áudio.</small>
            </div>
          )}
          {state.accounts.map((a) => (
            <div className="row chat-identity" key={a.id}>
              <div>
                <b>{a.label}</b> {a.id === state.active && a.connected && <Badge tone="good">Em uso</Badge>}
                <small>
                  {a.connected
                    ? a.plan
                      ? "Plano autorizado"
                      : "Autorize o uso do plano para fazer consultas."
                    : "Sessão encerrada"}
                </small>
              </div>
              <div className="actions">
                {a.connected && a.id !== state.active && (
                  <button className="btn small" disabled={busy} onClick={() => manage("select", { id: a.id })}>
                    Usar conta
                  </button>
                )}
                {state.local && (
                  <button data-oai-siwc-button="" className="btn small" disabled={busy} onClick={() => start(a.id)}>
                    {a.connected ? (a.plan ? "Reconectar" : "Autorizar plano") : "Entrar novamente"}
                  </button>
                )}
                {a.connected && (
                  <button className="btn small danger" disabled={busy} onClick={() => confirm(a.id)}>
                    Sair do ChatGPT
                  </button>
                )}
              </div>
            </div>
          ))}
          {state.local ? (
            <div className="stack">
              {!active?.plan && (
                <p>
                  Use seu plano ChatGPT ou saldo de créditos para gerar planos, analisar mensagens e conferir movimentos
                  do Saldo. Cada envio exige sua autorização.
                </p>
              )}
              <div>
                <button
                  data-oai-siwc-button=""
                  className={active ? "btn small" : "btn chat-signin"}
                  disabled={busy}
                  onClick={() => start()}
                >
                  {active ? (
                    "Adicionar outra conta"
                  ) : (
                    <>
                      <img width="20" height="20" src="/chatgpt-logo-white.svg" alt="" />
                      Continuar com ChatGPT
                    </>
                  )}
                </button>
              </div>
              <small>
                Faça o login no computador que executa o Canteiro. Uma nova aba abrirá o site da OpenAI. Use uma conta
                autorizada para os dados da empresa.
              </small>
            </div>
          ) : (
            <p>
              Para conectar uma conta, inicie o Canteiro localmente sem CANTEIRO_ORIGIN e abra a página no computador do
              servidor.
            </p>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="inline-error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="positive">
          {notice}
        </p>
      )}
      {state.welcome && (
        <Modal title="Você está usando seu plano ChatGPT" close={() => manage("welcome")}>
          <div className="stack">
            <p>
              As consultas autorizadas no Canteiro usam seu plano ou créditos. Confira os limites nas configurações do
              ChatGPT.
            </p>
            <Usage />
            <div>
              <button className="btn primary" disabled={busy} onClick={() => manage("welcome")}>
                Entendi
              </button>
            </div>
          </div>
        </Modal>
      )}
      {logout && (
        <Modal title="Sair do ChatGPT?" close={() => confirm(undefined)}>
          <div className="stack">
            <p>
              O Canteiro encerrará a sessão de {state.accounts.find((a) => a.id === logout)?.label}. Os dados das obras
              e o vínculo para novo login serão mantidos.
            </p>
            <div className="actions">
              <button className="btn danger" onClick={() => manage("logout", { id: logout })}>
                Confirmar saída
              </button>
              <button className="btn" onClick={() => confirm(undefined)}>
                Cancelar
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
