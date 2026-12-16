import { ListChecks, RefreshCw, Search } from "lucide-react";
import { useEffect, useState } from "react";
import type { AgentView, Preferences, Run, Task } from "../agent/contracts.ts";
import type { ModuleProps } from "../domain/types.ts";
import { explain } from "../intelligence/fields.tsx";
import { HttpError, request } from "./api.ts";
import { Field } from "./common.tsx";
import { Investigation, RunResult, stamp, taskLabels } from "./Investigation.tsx";
import "./agent.css";

function active(run: Run) {
  return run.status === "running" || run.status === "queued";
}

// Read only the selected project's grants and recent work. Poll during an
// investigation, including after a reload. Stop when the screen unmounts.
function useAgent(projectId: string, workspaceRevision?: number) {
  const [state, set] = useState<AgentView>();
  const [error, fail] = useState("");
  const [revision, change] = useState(0);
  const reload = () => change((v) => v + 1);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Actions and workspace updates invalidate in-flight polls.
  useEffect(() => {
    let disposed = false;
    let timer: number;
    async function load() {
      try {
        const view = await request<AgentView>(`agent?projectId=${encodeURIComponent(projectId)}`);
        if (disposed) return;
        fail("");
        set(view);
        if (workspaceRevision !== undefined && view.available && view.runs.some(active))
          timer = window.setTimeout(load, 1300);
      } catch (e) {
        if (!disposed) fail(explain(e));
      }
    }
    void load();
    return () => {
      disposed = true;
      window.clearTimeout(timer);
    };
  }, [projectId, revision, workspaceRevision]);
  const warning = error && (
    <div className="actions">
      <p role="alert" className="inline-error">
        {error}
      </p>
      <button className="btn small" type="button" onClick={reload}>
        Recarregar agente
      </button>
    </div>
  );
  return { state, set, reload, warning };
}

type ProjectProps = Pick<ModuleProps, "project" | "workspace" | "go">;

export function AgentSettings(props: ProjectProps) {
  const { state, set, warning } = useAgent(props.project.id);
  if (warning) return warning;
  if (!state?.available) return null;
  return (
    <details className="card auto-panel">
      <summary>
        Agente da obra ·{" "}
        {state.settings.enabled ? (state.settings.scheduled ? "Agendado" : "Sob demanda") : "Desativado"}
      </summary>
      <Permissions key={state.binding} {...props} view={state} saved={set} />
    </details>
  );
}

function Permissions({
  project,
  workspace,
  go,
  view,
  saved,
}: ProjectProps & { view: AgentView; saved: (view: AgentView) => void }) {
  const [draft, set] = useState(view.settings);
  const [consent, allow] = useState(false);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [notice, tell] = useState("");
  const rules = project.automation?.rules;
  const canSchedule = !!(view.scheduledAvailable && rules?.interval && rules.ai);
  const latest = view.runs[0];
  function edit(part: Partial<Preferences>) {
    set({ ...draft, ...part });
    allow(false);
    tell("");
    fail("");
  }
  async function save() {
    wait(true);
    fail("");
    tell("");
    try {
      const next = await request<AgentView>("agent/settings", {
        projectId: project.id,
        binding: view.binding,
        ...draft,
        scheduled: draft.enabled && canSchedule && draft.scheduled,
        consent: draft.enabled && consent,
      });
      saved(next);
      set(next.settings);
      tell(next.settings.enabled ? "Permissões do agente salvas." : "Agente desativado nesta obra.");
    } catch (e) {
      fail(explain(e));
    } finally {
      allow(false);
      wait(false);
    }
  }
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div>
        <h3>{project.name}</h3>
        <p>
          O agente investiga a fila temporária e prepara sugestões privadas. Você decide o que importar e confirmar.
        </p>
        {view.provider && <strong>{view.provider}</strong>}
      </div>
      {!view.configured && (
        <p className="muted">
          Ative a OpenAI, selecione um modelo e salve as fontes em Automação desta obra para começar.
        </p>
      )}
      <label className="auto-check">
        <input
          type="checkbox"
          checked={draft.enabled}
          disabled={busy || (!view.configured && !draft.enabled)}
          onChange={(e) => edit({ enabled: e.target.checked, scheduled: false })}
        />
        Ativar agente nesta obra
      </label>
      {draft.enabled && (
        <>
          <fieldset className="agent-tasks" disabled={busy}>
            <legend>Investigações permitidas</legend>
            {(Object.keys(taskLabels) as Task[]).map((task) => (
              <label key={task} className="auto-check">
                <input
                  type="checkbox"
                  checked={draft.tasks.includes(task)}
                  disabled={task === "payment" ? !rules?.account : !rules?.chats.length}
                  onChange={(e) =>
                    edit({ tasks: e.target.checked ? [...draft.tasks, task] : draft.tasks.filter((t) => t !== task) })
                  }
                />
                {taskLabels[task].name}
              </label>
            ))}
          </fieldset>
          <div className="agent-limit">
            <Field label="Limite diário de investigações" hint="De 1 a 50 por obra, incluindo pedidos manuais.">
              <input
                type="number"
                min={1}
                max={50}
                required
                disabled={busy}
                value={Number.isNaN(draft.dailyLimit) ? "" : draft.dailyLimit}
                onChange={(e) => edit({ dailyLimit: e.target.valueAsNumber })}
              />
            </Field>
          </div>
          <div>
            <label className="auto-check">
              <input
                type="checkbox"
                checked={canSchedule && draft.scheduled}
                disabled={busy || !canSchedule}
                onChange={(e) => edit({ scheduled: e.target.checked })}
              />
              Autorizar investigações automáticas da fila desta obra
            </label>
            {!view.scheduledAvailable ? (
              <small>Agendamento do agente indisponível neste servidor.</small>
            ) : !canSchedule ? (
              <small>Escolha uma frequência e autorize a análise da fila em Automação desta obra.</small>
            ) : (
              workspace.defaults?.paused && <small>As buscas agendadas estão pausadas em Configurações.</small>
            )}
          </div>
          {draft.scheduled && canSchedule && (
            <div className="agent-info">
              <strong>Leitura a cada {(rules?.interval ?? 0) / 60} h · análise automática pela OpenAI</strong>
              <p>
                {[
                  rules?.account && project.connections?.account?.name,
                  ...(project.connections?.chats.filter((c) => rules?.chats.includes(c.id)).map((c) => c.name) ?? []),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <small>
                A fila atual e os novos registros podem ser analisados após uma busca manual, a cada minuto ou ao
                reiniciar o servidor. Ao investigar um pagamento, o agente pode incluir mensagens do mesmo dia sobre
                pagamentos. Podem seguir dados pessoais em textos e transcrições, datas, tarefas, pedidos e códigos de
                valores e contrapartes. Cada investigação consome o plano ou créditos. Para pausar, desmarque a
                autorização e salve.
              </small>
            </div>
          )}
          <label className="auto-check">
            <input
              type="checkbox"
              checked={consent}
              required
              disabled={busy}
              onChange={(e) => allow(e.target.checked)}
            />
            Autorizo a verificação da conta e do modelo na OpenAI ao salvar. O teste faz duas consultas com dados
            fictícios, sem enviar dados da obra, e consome o plano ou créditos.
            {draft.scheduled && canSchedule && " Autorizo também o envio automático nas condições acima."}
          </label>
        </>
      )}
      <div className="actions">
        <button
          className="btn primary"
          type="submit"
          disabled={
            busy || (draft.enabled ? !view.configured || !consent || !draft.tasks.length : !view.settings.enabled)
          }
        >
          {busy ? "Salvando…" : "Salvar permissões do agente"}
        </button>
        {view.settings.enabled && (
          <button type="button" className="btn" onClick={() => go("inbox")}>
            Ver investigações
          </button>
        )}
      </div>
      {latest && (
        <small>
          Última investigação · {taskLabels[latest.task].name} · {stamp(latest.created)}
        </small>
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
    </form>
  );
}

type InboxProps = ProjectProps & { refresh: () => Promise<void>; imported: () => void };

export function AgentInbox(props: InboxProps) {
  const { project, workspace, go, refresh, imported } = props;
  const { state, reload, warning } = useAgent(project.id, workspace.revision);
  const [task, select] = useState<Task>();
  const [busy, wait] = useState(false);
  const [importedId, mark] = useState("");
  const [error, fail] = useState("");
  const revision = workspace.revision;
  if (warning) return warning;
  if (!state?.available || (!state.settings.enabled && !state.runs.length)) return null;
  const enabled = state.configured && state.settings.enabled;
  const running = state.runs.some(active);
  const queue = project.automation?.queue ?? [];
  const current = state.runs.filter((r) => active(r) || r.status === "ready" || r.status === "needs_review");
  const previous = state.runs.filter((r) => !current.includes(r));
  async function act(run: Run, action: "import" | "cancel", followup = false) {
    wait(true);
    fail("");
    mark("");
    try {
      const result = await request<{ entryId?: string }>(`agent/runs/${encodeURIComponent(run.id)}/${action}`, {
        projectId: project.id,
        ...(action === "import" ? { revision, followup } : {}),
      });
      if (action === "import") {
        await refresh();
        imported();
        mark(result.entryId ?? "");
      }
    } catch (e) {
      fail(explain(e));
      if (e instanceof HttpError && e.status === 409) await refresh().catch((e) => fail(explain(e)));
    } finally {
      reload();
      wait(false);
    }
  }
  return (
    <section className="card stack agent-inbox" aria-label="Agente da obra">
      <div className="row">
        <div>
          <h3>
            <ListChecks size={18} /> Agente da obra
          </h3>
          {enabled && (
            <p className="muted">
              {state.provider} · {state.settings.scheduled ? "Agendado" : "Sob demanda"}
            </p>
          )}
        </div>
        <div className="actions">
          <button className="btn small" type="button" onClick={() => go("connections")}>
            Permissões do agente
          </button>
          <button
            className="btn small"
            type="button"
            disabled={busy}
            onClick={() =>
              void refresh()
                .then(reload)
                .catch((e) => fail(explain(e)))
            }
          >
            <RefreshCw /> Atualizar investigações
          </button>
        </div>
      </div>
      {enabled && (
        <div className="actions">
          <small>
            Hoje · {state.usedToday} de {state.settings.dailyLimit} investigações
          </small>
          {state.settings.tasks.map((t) => (
            <button
              key={t}
              type="button"
              className="btn"
              disabled={
                busy ||
                running ||
                !queue.some((c) => c.origin === (t === "payment" ? "Saldo" : "WhatsApp") && !c.source?.missing)
              }
              onClick={() => {
                select(t);
                fail("");
                mark("");
              }}
            >
              <Search />
              {taskLabels[t].action}
            </button>
          ))}
          {!queue.length && <small>Use Buscar novidades para atualizar a fila temporária.</small>}
        </div>
      )}
      {current.map((run) => (
        <RunResult
          key={run.id}
          run={run}
          project={project}
          revision={revision}
          busy={busy}
          enabled={enabled}
          act={act}
        />
      ))}
      {project.inbox.entries.some((entry) => entry.id === importedId && entry.status === "Pendente") && (
        <p role="status" className="positive">
          Sugestão em Pendentes. Abra Revisar para corrigir, confirmar ou recusar.
        </p>
      )}
      {state.runs[0]?.status === "failed" && (
        <p role="alert">A última investigação falhou. Confira a conta ou revise a fila sem o agente.</p>
      )}
      {state.runs[0]?.status === "stale" && (
        <p role="status">Dados alterados. Atualize a obra e confira os registros antes de investigar novamente.</p>
      )}
      {error && (
        <p role="alert" className="inline-error">
          {error}
        </p>
      )}
      {!!previous.length && (
        <details>
          <summary>Investigações anteriores ({previous.length})</summary>
          {previous.map((run) => (
            <RunResult
              key={run.id}
              run={run}
              project={project}
              revision={revision}
              busy={busy}
              enabled={enabled}
              act={act}
            />
          ))}
        </details>
      )}
      {enabled && task && (
        <Investigation
          key={state.binding + revision}
          task={task}
          view={state}
          project={project}
          workspace={workspace}
          refresh={refresh}
          close={() => select(undefined)}
          done={() => {
            select(undefined);
            reload();
          }}
        />
      )}
    </section>
  );
}
