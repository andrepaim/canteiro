import { ArrowRight, Landmark, MessageCircle, RefreshCw, ShieldCheck, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import type { ModuleProps } from "../domain/types.ts";
import { api, explain, type Options } from "../intelligence/fields.tsx";
import { Badge, Field } from "../ui/common.tsx";
import { Links, sampleAccount } from "./Directory.tsx";
import type { Account } from "./model.ts";
import { Pairing } from "./Pairing.tsx";
import { SaldoPanel } from "./SaldoPanel.tsx";
import "./connections.css";

type Config = Options & { demo: boolean; configured: boolean; saved: boolean; modelName: string; aiEnabled: boolean };
type Wa = { readOnly: boolean; connected: boolean; problem?: string; syncedAt?: string };
const cards = [
  { name: "WhatsApp", icon: MessageCircle, description: "Grupos e contatos" },
  { name: "Saldo", icon: Landmark, description: "Contas e extratos" },
  { name: "OpenAI", icon: Sparkles, description: "Planos e interpretação" },
] as const;
type Service = (typeof cards)[number]["name"];

function AccountPicker({ props, demo }: { props: ModuleProps; demo: boolean }) {
  const existing = props.project.connections?.account;
  const [accounts, set] = useState<Account[]>(),
    [error, fail] = useState(""),
    [id, choose] = useState(existing?.id ?? "");
  useEffect(() => {
    let active = true;
    if (demo) set([sampleAccount]);
    else
      api<Account[]>("saldo/accounts")
        .then((a) => {
          if (active) set(a);
        })
        .catch((e) => {
          if (active) fail(explain(e));
        });
    return () => {
      active = false;
    };
  }, [demo]);
  const selected = accounts?.find((t) => t.id === id);
  return (
    <div className="card stack">
      <h2>Conta da obra · {props.project.name}</h2>
      <p className="muted">
        A conta padrão aparece selecionada na importação. Confira os movimentos de cada obra antes de confirmar.
      </p>
      {error ? (
        <p role="alert" className="inline-error">
          {error}
        </p>
      ) : accounts ? (
        <Field label="Conta padrão">
          <select value={id} onChange={(e) => choose(e.target.value)}>
            <option value="">Selecionar ao importar</option>
            {existing && !accounts.some((a) => a.id === existing.id) && (
              <option disabled value={existing.id}>
                {existing.name} · indisponível
              </option>
            )}
            {accounts.map((a) => (
              <option value={a.id} key={a.id}>
                {a.name} · {a.id.slice(-6)}
              </option>
            ))}
          </select>
        </Field>
      ) : (
        <small>Lendo contas…</small>
      )}
      <div className="actions">
        <button
          className="btn primary"
          disabled={!selected || id === existing?.id}
          onClick={() => props.send("connection.account", selected)}
        >
          Usar nesta obra
        </button>
        {existing && (
          <button
            className="btn"
            onClick={async () => {
              if (await props.send("connection.account", null)) choose("");
            }}
          >
            Remover vínculo
          </button>
        )}
        {existing && (
          <button className="text-link" onClick={() => props.go("inbox")}>
            Abrir caixa de entrada <ArrowRight size={16} />
          </button>
        )}
      </div>
    </div>
  );
}
export function Connections(props: ModuleProps) {
  const [selected, select] = useState<Service>("WhatsApp");
  const [state, update] = useState<Config>(),
    [wa, whatsapp] = useState<Wa>(),
    [saldo, bank] = useState<{ connected: boolean }>();
  const [error, fail] = useState(""),
    [notice, notify] = useState(""),
    [busy, wait] = useState(false);
  const [revision, refresh] = useState(0),
    [remove, confirm] = useState(false);
  function reload() {
    refresh((t) => t + 1);
  }
  useEffect(() => {
    let active = true;
    api<Config>("settings")
      .then((c) => {
        if (active) update(c);
      })
      .catch((e) => {
        if (active) fail(explain(e));
      });
    return () => {
      active = false;
    };
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: revision explicitly refreshes the connection checks after a CLI operation
  useEffect(() => {
    let active = true;
    if (state?.WhatsApp)
      api<Wa>("whatsapp/status")
        .then((s) => {
          if (active) whatsapp(s);
        })
        .catch((e) => {
          if (active) fail(explain(e));
        });
    else whatsapp(undefined);
    if (state?.Saldo)
      api<{ connected: boolean }>("saldo/status")
        .then((s) => {
          if (active) bank(s);
        })
        .catch((e) => {
          if (active) fail(explain(e));
        });
    else bank(undefined);
    return () => {
      active = false;
    };
  }, [state, revision]);
  async function save(input: unknown, success = "") {
    wait(true);
    fail("");
    notify("");
    try {
      update(await api<Config>("settings", input));
      notify(success);
      confirm(false);
      return true;
    } catch (e) {
      fail(explain(e));
      return false;
    } finally {
      wait(false);
    }
  }
  async function test() {
    wait(true);
    fail("");
    notify("");
    try {
      await api("test", {});
      notify("A OpenAI reconheceu a chave e o modelo. Nenhum dado da obra foi enviado.");
    } catch (e) {
      fail(explain(e));
    } finally {
      wait(false);
    }
  }
  const demo = state?.demo;
  function enabled(service: Service) {
    return service === "OpenAI" ? state?.aiEnabled : state?.[service];
  }
  function status(service: Service) {
    if (demo) return service === "OpenAI" ? "Modo local" : "Exemplo";
    if (!enabled(service)) return "Desativado";
    if (service === "OpenAI") return state?.model ? "Configurado" : "Configurar";
    const data = service === "WhatsApp" ? wa : saldo;
    return data
      ? service === "WhatsApp" && wa?.problem === "archive-unavailable"
        ? "Sincronizar"
        : data.connected
          ? "Conectado"
          : "Configurar"
      : "Verificando…";
  }
  return (
    <div className="stack connect">
      <div className="page-head">
        <div>
          <h1>Integrações</h1>
          <p>Conecte os serviços da empresa e escolha as fontes de cada obra.</p>
        </div>
        {props.project && (
          <button className="btn" onClick={() => props.go("inbox")}>
            Caixa de entrada <ArrowRight />
          </button>
        )}
      </div>
      {!state && !error && <p>Carregando configurações…</p>}
      {state && (
        <>
          {demo && (
            <p className="conn-test">
              <ShieldCheck size={18} />
              Demonstração com dados fictícios. Experimente os vínculos. Para conectar contas reais, use a instalação
              privada.
            </p>
          )}
          <div className="grid3 conn-cards">
            {cards.map(({ icon: Icon, name, description }) => (
              <button
                key={name}
                className={"card conn-select " + name}
                aria-pressed={name === selected}
                onClick={() => {
                  select(name);
                  fail("");
                  notify("");
                  confirm(false);
                }}
              >
                <span className="conn-symbol">
                  <Icon size={22} />
                </span>
                <span>
                  <strong>{name}</strong>
                  <small>{description}</small>
                </span>
                <Badge
                  tone={
                    status(name) === "Conectado" || status(name) === "Configurado"
                      ? "good"
                      : status(name) === "Configurar"
                        ? "warn"
                        : "neutral"
                  }
                >
                  {status(name)}
                </Badge>
              </button>
            ))}
          </div>
          <section className="card stack" key={selected}>
            <div className="row">
              <div>
                <h2>
                  {selected === "WhatsApp"
                    ? "Conexão com o WhatsApp"
                    : selected === "Saldo"
                      ? "Saldo e Pluggy"
                      : "Assistente da OpenAI"}
                </h2>
                <p className="muted">
                  {selected === "WhatsApp"
                    ? "Use o arquivo local do wacli. O Canteiro não envia mensagens."
                    : selected === "Saldo"
                      ? "Leia o extrato do Saldo. Nenhuma ação movimenta dinheiro."
                      : "A chave fica no servidor. Cada análise externa depende de autorização."}
                </p>
              </div>
              {!demo && (
                <button
                  disabled={busy}
                  className={"btn " + (enabled(selected) ? "" : "primary")}
                  onClick={() => save({ action: "toggle", service: selected, enabled: !enabled(selected) })}
                >
                  {enabled(selected) ? "Desativar" : "Ativar"} {selected}
                </button>
              )}
            </div>
            {demo ? (
              <p>
                {selected === "WhatsApp"
                  ? "Busque os exemplos abaixo para associar contatos à equipe e grupos à obra."
                  : selected === "Saldo"
                    ? "Escolha uma conta fictícia para testar o fluxo de importação."
                    : "Na instalação privada, salve a chave, escolha o modelo e teste a conexão. Aqui o assistente usa apenas regras locais."}
              </p>
            ) : !enabled(selected) ? (
              <p className="muted">
                {selected === "WhatsApp"
                  ? "Ao ativar, o Canteiro verifica a sessão padrão do wacli no servidor. Se precisar, vincule o telefone com um QR Code ou código de pareamento."
                  : selected === "Saldo"
                    ? "Ative para verificar o perfil local do Saldo e configurar a sincronização com a Pluggy."
                    : "Ative para configurar uma chave de API. O modo local continua disponível."}
              </p>
            ) : (
              <>
                {selected === "WhatsApp" && (
                  <>
                    <div className="row conn-status">
                      <div>
                        <b>
                          {wa?.connected
                            ? "Sessão conectada"
                            : wa?.problem === "not-installed"
                              ? "wacli não encontrado"
                              : wa?.problem === "not-signed-in"
                                ? "Conecte seu telefone"
                                : wa
                                  ? "Verifique a sessão"
                                  : "Verificando sessão…"}
                        </b>
                        <p className="muted">
                          {wa?.syncedAt
                            ? "Última sincronização · " + new Date(wa.syncedAt).toLocaleString("pt-BR")
                            : wa?.problem === "not-installed"
                              ? "Instale o wacli no PATH do servidor e verifique novamente."
                              : wa?.problem === "archive-unavailable"
                                ? "Sincronize o histórico para liberar as conversas."
                                : wa?.connected
                                  ? "Ainda sem data de sincronização."
                                  : "Use a conta de trabalho da empresa."}
                        </p>
                      </div>
                      <button className="btn small" onClick={reload}>
                        <RefreshCw />
                        Verificar sessão
                      </button>
                    </div>
                    {wa?.readOnly ? (
                      <p>O wacli está em modo de somente leitura. O pareamento e a sincronização estão desativados.</p>
                    ) : (
                      wa && wa.problem !== "not-installed" && <Pairing connected={wa.connected} onChange={reload} />
                    )}
                    <small>
                      Desativar impede novas leituras pelo Canteiro. Para desvincular o aparelho, use o WhatsApp no
                      celular.
                    </small>
                  </>
                )}
                {selected === "Saldo" && <SaldoPanel onChange={reload} />}
                {selected === "OpenAI" && (
                  <form
                    className="form-grid"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const form = e.currentTarget,
                        data = new FormData(form);
                      if (
                        await save(
                          { action: "credentials", key: data.get("key") || undefined, model: data.get("model") },
                          "Configuração salva.",
                        )
                      )
                        form.reset();
                    }}
                  >
                    <Field
                      label="Chave de API"
                      hint={
                        state.saved
                          ? "Chave salva nesta instalação."
                          : state.configured
                            ? "Chave definida no servidor."
                            : "Nunca compartilhe a chave por mensagem."
                      }
                    >
                      <input
                        name="key"
                        type="password"
                        required={!state.configured}
                        autoComplete="new-password"
                        placeholder={state.configured ? "Deixe em branco para manter" : "Chave da OpenAI"}
                      />
                    </Field>
                    <Field label="Modelo" hint="Use um modelo com respostas estruturadas.">
                      <input
                        name="model"
                        required
                        key={state.modelName}
                        defaultValue={state.modelName}
                        placeholder="ID do modelo"
                      />
                    </Field>
                    <div className="actions full">
                      <button className="btn primary" disabled={busy}>
                        Salvar configuração
                      </button>
                      {state.model && (
                        <button type="button" disabled={busy} className="btn" onClick={test}>
                          Testar acesso salvo
                        </button>
                      )}
                      {state.saved && (
                        <button
                          type="button"
                          disabled={busy}
                          className="btn danger"
                          onClick={() =>
                            remove ? save({ action: "remove" }, "Credenciais locais removidas.") : confirm(true)
                          }
                        >
                          {remove ? "Confirmar remoção" : "Remover chave"}
                        </button>
                      )}
                    </div>
                    <small className="full">
                      O teste consulta o acesso ao modelo salvo. A análise de mensagens, anexos e movimentos é opcional
                      e pode gerar cobrança.
                    </small>
                  </form>
                )}
              </>
            )}
            {notice && (
              <p role="status" className="positive">
                {notice}
              </p>
            )}
          </section>
          {props.project && selected === "WhatsApp" && (
            <Links props={props} enabled={!!demo || (!!wa?.connected && !wa.problem)} />
          )}
          {props.project &&
            selected === "Saldo" &&
            (demo || (state.Saldo && (saldo?.connected || props.project.connections?.account))) && (
              <AccountPicker key={revision} props={props} demo={!!demo} />
            )}
          {!props.project && <p className="muted">Crie uma obra para vincular grupos, contatos e contas.</p>}
        </>
      )}
      {error && (
        <p role="alert" className="inline-error">
          {error}
        </p>
      )}
    </div>
  );
}
