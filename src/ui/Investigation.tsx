import { useState } from "react";
import type { AgentView, Run, RunStatus, Task } from "../agent/contracts.ts";
import { brl, day } from "../domain/common.ts";
import type { ModuleProps, Project } from "../domain/types.ts";
import { accounts } from "../finance/model.ts";
import { pendingRemainder } from "../inbox/delivery.ts";
import { describeSuggestion, probableProject } from "../inbox/intake.ts";
import type { Candidate } from "../inbox/schema.ts";
import { explain } from "../intelligence/fields.tsx";
import { HttpError, request } from "./api.ts";
import { Badge, Modal } from "./common.tsx";

export const taskLabels: Record<Task, { name: string; action: string; hint: string }> = {
  payment: {
    name: "Vínculos de pagamentos",
    action: "Investigar vínculo",
    hint: "Escolha um movimento do Saldo. Você também pode incluir mensagens sobre o pagamento.",
  },
  delivery: {
    name: "Entregas de materiais",
    action: "Conferir entrega",
    hint: "Escolha a mensagem em que o fornecedor informa a quantidade entregue. Use a conversa direta ligada ao fornecedor do pedido.",
  },
  progress: {
    name: "Avanço de tarefas",
    action: "Conferir avanço",
    hint: "Escolha uma mensagem que informe o percentual executado de uma tarefa.",
  },
  followup: {
    name: "Acompanhamentos",
    action: "Identificar pendência",
    hint: "Escolha a solicitação ou o compromisso que deseja acompanhar.",
  },
};

const statuses: Record<RunStatus, string> = {
  queued: "Na fila",
  running: "Investigando",
  ready: "Verificar sugestão",
  needs_review: "Dados insuficientes",
  imported: "Importada",
  cancelled: "Cancelada",
  stale: "Dados alterados",
  failed: "Falha na investigação",
  expired: "Expirada",
};
export const stamp = (s: number | string) =>
  Number.isNaN(new Date(s).valueOf())
    ? "Data não confirmada"
    : new Date(s).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });

function Sync({ project }: { project: Project }) {
  const sources = project.automation?.sources ?? [];
  const stale =
    !sources.length ||
    sources.some((s) => {
      const age = Date.now() - Date.parse(s.syncedAt);
      return !Number.isFinite(age) || age > 48 * 60 * 60 * 1000 || age < 0;
    });
  return (
    <div>
      <small>
        Última sincronização · {sources.map((s) => `${s.name} ${stamp(s.syncedAt)}`).join(" · ") || "Sem registro"}
      </small>
      {stale && (
        <p className="negative">
          Há fontes sem sincronização confirmada nas últimas 48 horas. Confira se os dados estão completos.
        </p>
      )}
    </div>
  );
}

function RecordText({ item }: { item: Candidate }) {
  return (
    <span className="agent-record">
      <strong>
        {item.origin} · {day(item.day)} · {item.author}
      </strong>
      {item.context && <small>{item.context}</small>}
      {item.source?.transcript && <small>Transcrição automática · confira o texto</small>}
      <span>{item.text}</span>
    </span>
  );
}

type Investigate = Pick<ModuleProps, "project" | "workspace"> & {
  view: AgentView;
  task: Task;
  close: () => void;
  done: () => void;
  refresh: () => Promise<void>;
};

export function Investigation({ view, task, project, workspace, close, done, refresh }: Investigate) {
  const [main, select] = useState("");
  const [related, include] = useState<string[]>([]);
  const [consent, allow] = useState(false);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const queue = (project.automation?.queue ?? []).filter((m) => !m.source?.missing && !m.fileId);
  const bank = task === "payment";
  const primary = queue.filter((m) =>
    bank ? m.origin === "Saldo" : m.origin === "WhatsApp" && (task !== "delivery" || !m.source?.owner),
  );
  const limit = bank ? 10 : 9;
  const thread = queue.find((m) => m.ref === (bank ? related[0] : main))?.source?.thread;
  const other = queue.filter(
    (m) => m.origin === "WhatsApp" && m.ref !== main && (!thread || m.source?.thread === thread),
  );
  const selected = queue.filter((m) => main === m.ref || related.includes(m.ref));
  const possibleOther = selected.some((m) => (probableProject(workspace, m) ?? project).id !== project.id);
  const shared = workspace.projects.some(
    (p) =>
      p !== project &&
      ((bank && p.connections?.account?.id && p.connections.account.id === project.automation?.rules?.account) ||
        p.connections?.chats.some((c) => project.automation?.rules?.chats.includes(c.id))),
  );
  function reset() {
    allow(false);
    fail("");
  }
  async function submit() {
    if (!consent || !main || busy) return;
    wait(true);
    reset();
    try {
      await request<Run>("agent/runs", {
        key: crypto.randomUUID(),
        projectId: project.id,
        revision: workspace.revision,
        task,
        binding: view.binding,
        refs: [main, ...related],
        consent: true,
      });
      done();
    } catch (e) {
      fail(explain(e));
      if (e instanceof HttpError && e.status === 409) await refresh().catch((e) => fail(explain(e)));
    } finally {
      wait(false);
    }
  }
  return (
    <Modal
      title={taskLabels[task].action}
      close={() => {
        if (!busy) close();
      }}
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div>
          <strong>{project.name}</strong>
          <p>{taskLabels[task].hint}</p>
        </div>
        <Sync project={project} />
        <fieldset className="agent-options" disabled={busy}>
          <legend>{bank ? "Movimento bancário" : "Mensagem principal"}</legend>
          {!primary.length && <p>Não há registros disponíveis para esta investigação.</p>}
          <div className="ai-preview">
            {primary.map((item) => (
              <label key={item.ref} className="ai-check">
                <input
                  type="radio"
                  name="primary"
                  value={item.ref}
                  required
                  checked={main === item.ref}
                  onChange={() => {
                    reset();
                    select(item.ref);
                    include([]);
                  }}
                />
                <RecordText item={item} />
              </label>
            ))}
          </div>
        </fieldset>
        {main && !!other.length && (
          <fieldset className="agent-options" disabled={busy}>
            <legend>
              Contexto da mesma conversa · {related.length} de {limit}
            </legend>
            <small>Inclua respostas e correções relevantes. Somente as mensagens marcadas seguem para a análise.</small>
            <div className="ai-preview">
              {other.map((item) => (
                <label key={item.ref} className="ai-check">
                  <input
                    type="checkbox"
                    checked={related.includes(item.ref)}
                    disabled={related.length >= limit && !related.includes(item.ref)}
                    onChange={(e) => {
                      reset();
                      include(e.target.checked ? [...related, item.ref] : related.filter((id) => id !== item.ref));
                    }}
                  />
                  <RecordText item={item} />
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {(possibleOther || shared) && (
          <p className="negative">
            {possibleOther ? "Há indícios de outra obra." : "Há fontes compartilhadas."} Verifique a obra e a seleção
            antes de enviar.
          </p>
        )}
        <div className="agent-info">
          <strong>{view.provider}</strong>
          <small>
            A OpenAI pode receber os textos e as transcrições selecionados, inclusive dados pessoais, e as datas.
            {bank &&
              " Para conciliar, seguem nomes das contas a conferir e códigos que permitem comparar valores e contrapartes."}
            {task === "delivery" && " Também seguem materiais, unidades e quantidades dos pedidos."}
            {task === "progress" && " Também seguem tarefas em andamento e percentuais da obra."} Os arquivos ficam no
            servidor. Cada investigação pode consumir várias consultas do plano ou créditos.
          </small>
          <label className="ai-check">
            <input
              type="checkbox"
              required
              checked={consent}
              disabled={busy || !main}
              onChange={(e) => allow(e.target.checked)}
            />
            Autorizo o envio desta seleção à OpenAI e confirmo que os registros pertencem a {project.name}.
          </label>
        </div>
        {error && (
          <p role="alert" className="inline-error">
            {error}
          </p>
        )}
        <div className="row">
          <button type="button" className="btn ghost" disabled={busy} onClick={close}>
            Voltar
          </button>
          <button type="submit" className="btn primary" disabled={!main || !consent || busy}>
            {busy ? "Iniciando…" : "Iniciar investigação"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

type ResultProps = {
  run: Run;
  project: Project;
  revision: number;
  enabled: boolean;
  busy: boolean;
  act: (run: Run, action: "cancel" | "import", followup?: boolean) => Promise<void>;
};

export function RunResult({ run, project, revision, busy, enabled, act }: ResultProps) {
  const active = run.status === "running" || run.status === "queued";
  const pending = run.status === "ready" || run.status === "needs_review";
  const current = run.revision === revision;
  const finding = pending && current ? run.finding : undefined;
  const suggestion = finding?.candidate?.suggestion;
  const [followup, include] = useState(false);
  const reminder = finding?.candidate && pendingRemainder(project, finding.candidate);
  const bill = suggestion?.kind === "payment" ? accounts(project).find((a) => a.id === suggestion.targetId) : undefined;
  const evidence = project.automation?.queue?.filter((m) => finding?.evidence.includes(m.ref)) ?? [];
  const status = run.status === "ready" && run.task === "payment" ? "Verificar vínculo" : statuses[run.status];
  return (
    <article className="agent-run">
      <div className="row">
        <strong>{taskLabels[run.task].name}</strong>
        <span role="status">
          <Badge
            tone={
              active
                ? "info"
                : run.status === "ready" && current
                  ? "good"
                  : pending || run.status === "failed"
                    ? "warn"
                    : "neutral"
            }
          >
            {pending && !current ? "Dados alterados" : status}
          </Badge>
        </span>
      </div>
      <small>
        {stamp(run.created)} · {run.trigger === "manual" ? "Manual" : "Agendada"}
        {run.model && ` · ${run.model}`}
        {run.usage && ` · ${run.usage.calls} ${run.usage.calls === 1 ? "consulta" : "consultas"}`}
      </small>
      {pending && !current && <p>Atualize as investigações e confira a fila antes de tentar novamente.</p>}
      {run.status === "failed" && <p>Confira a conexão e os limites da conta ou revise a fila sem o agente.</p>}
      {finding && (
        <>
          {suggestion && <strong>{describeSuggestion(project, suggestion)}</strong>}
          {bill && (
            <p>
              Vincular a <strong>{bill.name}</strong> · {bill.party} · {brl(bill.open)} em aberto
            </p>
          )}
          <p>{finding.reason}</p>
          <div className="agent-info">
            {evidence.map((item) => (
              <RecordText key={item.ref} item={item} />
            ))}
            <Sync project={project} />
          </div>
          {reminder && (
            <label className="ai-check">
              <input type="checkbox" checked={followup} disabled={busy} onChange={(e) => include(e.target.checked)} />
              Preparar também uma pendência separada para revisão · {reminder}
            </label>
          )}
          {suggestion && <small>Importar cria uma pendência. A obra só muda depois da sua confirmação.</small>}
        </>
      )}
      {(pending || active) && (
        <div className="actions">
          <button className="btn small" type="button" disabled={busy} onClick={() => act(run, "cancel")}>
            {active ? "Cancelar investigação" : "Ignorar sugestão"}
          </button>
          {run.status === "ready" && suggestion && (
            <button
              className="btn primary"
              type="button"
              disabled={busy || !enabled || !evidence.length || evidence.length !== finding?.evidence.length}
              onClick={() => act(run, "import", !!reminder && followup)}
            >
              Importar para revisão
            </button>
          )}
        </div>
      )}
    </article>
  );
}
