import { RefreshCw, ShieldCheck, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { brl, day, money } from "../domain/common.ts";
import type { ModuleProps, Project } from "../domain/types.ts";
import { explain } from "../intelligence/fields.tsx";
import { HttpError, request } from "../ui/api.ts";
import { Badge, Field, Modal } from "../ui/common.tsx";
import { stamp } from "../ui/Investigation.tsx";
import { actionName, groups, lookup, type PanelProps, Permissions, reasons } from "./OperatorPermissions.tsx";
import { effectiveRules, type Operation, permission } from "./registry.ts";
import type { Draft, OperatorView, Purpose, ResultCard } from "./types.ts";
import "./operator.css";

export type Composer = {
  active: boolean;
  turn: number;
  question: string;
  edit: (text: string) => void;
  resume: (text: string) => void;
  submitted: (text: string) => void;
  review: (draftId: string, card: ResultCard) => void;
};
type Props = ModuleProps & { refresh: () => Promise<void> };
const status: Record<Draft["status"], string> = {
  running: "Analisando…",
  review: "Aguardando aprovação",
  applied: "Aplicado",
  discarded: "Descartado",
  answered: "Respondido",
  failed: "Falha",
  stale: "Desatualizado",
  cancelled: "Cancelado",
};
const editors: Record<string, string> = {
  draftPlan: "Revisar plano",
  estimatePlan: "Revisar plano",
  delayPreview: "Revisar atraso",
  diaryPreview: "Preparar diário privado",
  weeklyReport: "Revisar mensagem semanal",
  scopePreview: "Revisar escopo",
  enquiryPreview: "Revisar orçamento",
};
const labels: Record<string, string> = {
  name: "Nome",
  day: "Data",
  start: "Início",
  end: "Término",
  due: "Vencimento",
  detail: "Detalhes",
  amount: "Valor",
  taskId: "Tarefa",
  id: "Registro",
  phaseId: "Etapa",
  materialId: "Material",
  workerId: "Profissional",
  quantity: "Quantidade",
  progress: "Avanço (%)",
  text: "Texto",
  next: "Próximos passos",
  published: "Publicar",
  title: "Título",
  owner: "Responsável",
  cost: "Custo",
  party: "Contraparte",
  note: "Observação",
  reason: "Motivo",
  files: "Arquivos",
  fileId: "Arquivo",
  provider: "Fornecedor",
  until: "Validade",
  reminder: "Lembrete",
  price: "Preço",
  unitCost: "Custo unitário",
  unitPrice: "Preço unitário",
  unit: "Unidade",
  rate: "Taxa",
  direction: "Sentido",
  memo: "Descrição",
  incurred: "Realizado",
  reimbursable: "Reembolsável",
  targetId: "Conta",
  supplierId: "Fornecedor",
  role: "Função",
  hired: "Contratado",
  expected: "Previsão",
  days: "Dias",
  mode: "Modalidade",
  dependencies: "Dependências",
  contact: "Contato",
  category: "Categoria",
  kind: "Tipo",
  basis: "Regime",
};
const cash = new Set(["amount", "price", "cost", "unitCost", "unitPrice"]);
const dates = new Set(["day", "start", "end", "due", "expected", "until", "reminder"]);
function sourceList(p: Project) {
  const pending = p.inbox.entries.filter((e) => e.status === "Pendente");
  const map = new Map<string, { label: string; required: string }>();
  for (const m of [...pending, ...(p.automation?.queue ?? [])])
    if (!m.source?.missing)
      map.set(m.ref, {
        label: [m.origin, day(m.day), m.author, m.text.slice(0, 180)].filter(Boolean).join(" · "),
        required: m.origin === "Saldo" ? "saldo.read" : "messages.read",
      });
  for (const file of p.files) map.set(file.id, { label: `Arquivo · ${file.name}`, required: "documents.read" });
  return map;
}
function describe(project: Project, key: string, value: unknown): string {
  if (typeof value === "boolean") return value ? "Sim" : "Não";
  if (typeof value === "number")
    return cash.has(key) && Number.isSafeInteger(value) ? brl(value) : value.toLocaleString("pt-BR");
  if (typeof value === "string") {
    if (dates.has(key)) return day(value);
    const p = project.planning;
    const record = [
      ...p.phases,
      ...p.workers,
      ...p.materials,
      ...p.suppliers,
      ...p.tasks,
      ...p.rooms,
      ...p.services,
      ...project.files,
      ...project.finance.bills,
    ].find((row) => row.id === value);
    return record?.name ?? value;
  }
  if (Array.isArray(value)) return value.map((item) => describe(project, key, item)).join(", ");
  return value
    ? Object.entries(value)
        .map(([k, v]) => `${labels[k] ?? k} · ${describe(project, k, v)}`)
        .join(" / ")
    : "";
}
function EditDraft({
  draft,
  close,
  submit,
  busy,
  error,
}: {
  draft: Draft;
  close: () => void;
  submit: (ops: Operation[]) => void;
  busy: boolean;
  error: string;
}) {
  const [problem, fail] = useState("");
  function save(fields: FormData) {
    try {
      const operations = draft.operations.flatMap((op, i) => {
        if (!fields.has(`keep${i}`)) return [];
        const data = { ...op.data };
        for (const [key, value] of Object.entries(data)) {
          const raw = fields.get(`${i}-${key}`);
          if (typeof raw === "string") {
            data[key] = typeof value === "number" ? (cash.has(key) ? money(raw) : Number(raw.replace(",", "."))) : raw;
          }
        }
        return [{ ...op, data }];
      });
      if (!operations.length) throw Error("Mantenha ao menos uma ação.");
      fail("");
      submit(operations);
    } catch (e) {
      fail(explain(e));
    }
  }
  return (
    <Modal title="Ajustar proposta" close={close}>
      <form
        className="stack op"
        onSubmit={(e) => {
          e.preventDefault();
          save(new FormData(e.currentTarget));
        }}
      >
        <p>Desmarque ações para excluí-las. Antes da aprovação, confira os efeitos da nova prévia.</p>
        {draft.operations.map((op, i) => (
          <fieldset className="op-inset" key={JSON.stringify(op)}>
            <legend>
              <label>
                <input type="checkbox" name={`keep${i}`} defaultChecked /> {actionName(op.key)}
              </label>
            </legend>
            {Object.entries(op.data).map(([k, v]) => {
              if (
                !(typeof v === "number" || typeof v === "string") ||
                !labels[k] ||
                /id$/i.test(k) ||
                ["kind", "category", "direction", "mode", "basis"].includes(k)
              )
                return null;
              return (
                <Field label={labels[k] + (cash.has(k) ? " (R$)" : "")} key={k}>
                  <input
                    type={dates.has(k) ? "date" : "text"}
                    defaultValue={typeof v === "number" && cash.has(k) ? (v / 100).toFixed(2).replace(".", ",") : v}
                    name={`${i}-${k}`}
                  />
                </Field>
              );
            })}
          </fieldset>
        ))}
        {(problem || error) && (
          <p role="alert" className="inline-error">
            {problem || error}
          </p>
        )}
        <button className="btn primary" disabled={busy}>
          Recalcular prévia
        </button>
      </form>
    </Modal>
  );
}
function Result({
  draft,
  workspace,
  refresh,
  continueWith,
  composer,
  project,
  go,
  reload,
}: PanelProps & { draft: Draft; refresh: Props["refresh"]; continueWith?: (d: Draft) => void; composer?: Composer }) {
  const [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [editing, edit] = useState(false),
    [acknowledge, ack] = useState(false);
  const records = sourceList(project);
  async function act(action: string, extra?: object) {
    wait(true);
    fail("");
    try {
      await request<Draft>(`agent/drafts/${draft.id}/${action}`, {
        projectId: project.id,
        digest: draft.digest,
        ...extra,
      });
      edit(false);
      reload();
      if (action === "apply") await refresh();
    } catch (e) {
      fail(explain(e));
    } finally {
      wait(false);
    }
  }
  const staleCards = draft.staleCards || (!!draft.cards?.length && workspace.revision !== draft.revision);
  const active = draft.status === "review";
  const stale = active && workspace.revision !== draft.revision;
  return (
    <article className="op-inset">
      <div className="row">
        <Badge tone={active ? "warn" : draft.status === "applied" ? "good" : "neutral"}>{status[draft.status]}</Badge>
        <small>
          {stamp(draft.updated)} · {draft.scheduled ? "Agendado" : "Manual"} · Política {draft.version}
        </small>
      </div>
      <h4>{draft.goal || "Atividade do operador"}</h4>
      {stale && (
        <p className="inline-error">A obra mudou. Descarte a proposta e refaça o pedido com os dados atuais.</p>
      )}
      {staleCards ? (
        <p role="status">Cálculo desatualizado. Confira as permissões e refaça a consulta.</p>
      ) : (
        draft.cards?.map((card) => (
          <section className="op-effect stack" key={card.id}>
            <div className="row">
              <Badge tone="good">Cálculo conferido</Badge>
              <small>
                {day(card.asOf)} · {project.name}
              </small>
            </div>
            <h4>{card.title}</h4>
            {card.partial && <small>Escopo parcial · somente dados autorizados.</small>}
            <ul>
              {card.lines.map((line, i) => (
                <li key={card.id + "-" + String(i)}>{line}</li>
              ))}
            </ul>
            {card.more && <small>Resultado limitado. Abra os registros para conferir todos os itens.</small>}
            <div className="actions">
              {editors[card.operation] && composer && (
                <button type="button" className="btn primary" onClick={() => composer.review(draft.id, card)}>
                  {editors[card.operation]}
                </button>
              )}
              {Array.from(new Set(card.pages?.length ? card.pages : [card.page])).map((page) => (
                <button type="button" className="btn small" key={page} onClick={() => go(page)}>
                  Abrir {groups[page]}
                </button>
              ))}
            </div>
          </section>
        ))
      )}
      {draft.answer && !staleCards && <p className="op-text">{draft.answer}</p>}
      {draft.error && <p className="inline-error">{draft.error}</p>}
      {draft.operations.map((op, i) => {
        const cap = lookup(op.key),
          decision = draft.decisions[i];
        return (
          <section key={JSON.stringify(op)} className="op-effect">
            <h4>{actionName(op.key)}</h4>
            {decision && (
              <small>
                {reasons[decision.decision]} · {decision.reason}
              </small>
            )}
            <dl>
              {Object.entries(op.data).map(([key, value]) => {
                const text = describe(project, key, value);
                return (
                  text && (
                    <div key={key}>
                      <dt>{labels[key] ?? key}</dt>
                      <dd>{text}</dd>
                    </div>
                  )
                );
              })}
            </dl>
            {op.evidence.map((ref) => (
              <small key={ref}>Evidência · {records.get(ref)?.label ?? "Fonte indisponível"}</small>
            ))}
            {draft.status === "applied" && cap && !["plan.draft", "contract.draft"].includes(op.key) && (
              <button className="btn small" onClick={() => go(cap.page)}>
                Abrir {groups[cap.page]}
              </button>
            )}
          </section>
        );
      })}
      {draft.contractIds?.map((id) => (
        <a key={id} className="btn small" href={`#obra/${project.id}/documents/${id}`}>
          Conferir contrato em Arquivos
        </a>
      ))}
      {draft.changes.map((line) => (
        <p key={line}>{line}</p>
      ))}
      {draft.status === "applied" && (
        <small>
          {draft.automatic ? "Aplicação automática" : "Aprovação do responsável"} · {draft.results.join(" · ")}
        </small>
      )}
      {draft.visible && active && (
        <label className="op-option">
          <input type="checkbox" checked={acknowledge} onChange={(e) => ack(e.target.checked)} />
          Conferi o impacto na área do cliente e autorizo a alteração visível.
        </label>
      )}
      <div className="actions">
        {active && (
          <>
            <button
              className="btn primary"
              disabled={
                busy || stale || (draft.visible && !acknowledge) || draft.decisions.some((d) => d.decision === "deny")
              }
              onClick={() => void act("apply", { acknowledge })}
            >
              Aprovar e aplicar
            </button>
            <button
              className="btn"
              disabled={busy || stale}
              onClick={() => {
                fail("");
                edit(true);
              }}
            >
              Ajustar proposta
            </button>
            <button className="btn" disabled={busy} onClick={() => void act("discard")}>
              Descartar proposta
            </button>
          </>
        )}
        {draft.status === "running" && (
          <button className="btn" disabled={busy} onClick={() => void act("cancel")}>
            Cancelar pedido
          </button>
        )}
        {continueWith && draft.status !== "running" && draft.goal && (
          <button className="btn small" disabled={busy} onClick={() => continueWith(draft)}>
            {staleCards ? "Recalcular" : "Retomar no novo pedido"}
          </button>
        )}
      </div>
      {error && !editing && (
        <p role="alert" className="inline-error">
          {error}
        </p>
      )}
      {editing && (
        <EditDraft
          draft={draft}
          close={() => edit(false)}
          busy={busy}
          error={error}
          submit={(operations) => void act("edit", { operations })}
        />
      )}
    </article>
  );
}

function Requests(props: PanelProps & Pick<Props, "refresh" | "page"> & { composer?: Composer }) {
  const { project, view, go, reload, today, workspace, page, activeRules } = props;
  const { composer } = props;
  const [previous, setPrevious] = useState("");
  const [purpose, changePurpose] = useState<Purpose>("question");
  const input = composer?.question ?? previous;
  const set = composer?.edit ?? setPrevious;

  const [refs, select] = useState<string[]>([]),
    [consent, allow] = useState(false);
  const [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const source = sourceList(project);
  for (const other of workspace.projects) {
    if (other.id !== project.id)
      source.set(`project:${other.id}`, { label: `Obra de destino · ${other.name}`, required: "portfolio.read" });
  }
  const running = view.drafts.some((d) => d.status === "running");
  const grants = Object.keys(view.rules).filter((key) => permission(key, activeRules, today) !== "off");
  const paused =
    workspace.defaults?.paused || view.paused || !view.configured || view.used >= view.dailyLimit || !grants.length;
  // A transport error does not establish whether the server started a paid run.
  // Reconcile by key and only reuse that key on an explicit retry.
  const pending = useRef<{ signature: string; key: string } | undefined>(undefined);
  // A slow acknowledgement must not clear a newer question or a local
  // input entered while the request was in flight.
  const current = useRef(true);
  useEffect(() => {
    current.current = true;
    return () => {
      current.current = false;
    };
  }, []);
  const goal = input.trim();
  const signature = JSON.stringify([goal, refs, purpose, workspace.revision, view.version]);
  async function submit() {
    if (!goal || !consent || busy || paused || running) return;
    wait(true);
    fail("");
    const key = pending.current?.signature === signature ? pending.current.key : crypto.randomUUID();
    function done() {
      pending.current = undefined;
      if (current.current) {
        if (composer) composer.submitted(goal);
        else set("");
        select([]);
      }
      reload();
    }
    try {
      pending.current = { signature, key };
      await request<Draft>("agent/requests", {
        projectId: project.id,
        revision: workspace.revision,
        version: view.version,
        key,
        ...(composer ? { purpose } : {}),
        goal,
        refs,
        consent,
      });
      done();
    } catch (e) {
      if (composer && (!(e instanceof HttpError) || e.status >= 500)) {
        const latest = await request<OperatorView>(
          `agent/permissions?projectId=${encodeURIComponent(project.id)}`,
        ).catch(() => undefined);
        if (latest?.drafts.some((d) => d.requestKey === key)) return done();
        fail("Envio sem confirmação. Confira o histórico antes de tentar novamente. Nenhum reenvio automático.");
        reload();
      } else {
        pending.current = undefined;
        fail(explain(e));
        if (e instanceof HttpError && e.status === 409) reload();
      }
    } finally {
      wait(false);
      allow(false);
    }
  }
  const assistant = page === "assistant";
  const drafts = view.drafts.filter((d) => page !== "inbox" || d.status === "review" || d.status === "running");
  function resume(d: Draft) {
    if (composer) {
      select([]);
      allow(false);
      changePurpose("question");
      composer.resume(d.goal);
      return;
    }
    set([d.goal, d.answer, ""].join("\n\n").slice(0, 4000));
    select(d.refs.filter((ref) => source.has(ref)));
    allow(false);
    document.getElementById("operator-goal")?.focus();
  }
  return (
    <div className="stack">
      {assistant && (!composer || composer.active) && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="row">
            <small>
              {view.provider} · {view.used} de {view.dailyLimit} pedidos hoje
            </small>
            <button className="btn small" type="button" onClick={() => go("connections")}>
              Configurar permissões
            </button>
          </div>
          {workspace.defaults?.paused ? (
            <p>Automação pausada em Configurações.</p>
          ) : view.paused ? (
            <p>Operador pausado nesta obra.</p>
          ) : !view.configured ? (
            <p>Conecte a OpenAI em Integrações para fazer pedidos.</p>
          ) : view.used >= view.dailyLimit ? (
            <p>Limite de pedidos atingido.</p>
          ) : !grants.length ? (
            <p>Em Integrações, abra Permissões por ação e autorize as consultas e ações que deseja usar nesta obra.</p>
          ) : (
            <details>
              <summary>Ações autorizadas · {grants.length}</summary>
              <small>{grants.map(actionName).join(" · ")}</small>
            </details>
          )}
          {composer && (
            <fieldset className="op-fields stack">
              <legend>O que a IA pode fazer neste pedido?</legend>
              <div className="actions">
                {(["question", "action"] as const).map((value) => (
                  <label className="op-option" key={value}>
                    <input
                      type="radio"
                      name="purpose"
                      checked={purpose === value}
                      disabled={busy}
                      onChange={() => {
                        changePurpose(value);
                        allow(false);
                      }}
                    />
                    {value === "question" ? "Só consultar" : "Preparar alterações"}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {composer && purpose === "question" ? (
            <small>Somente consultas e prévias. Nenhum lançamento será feito.</small>
          ) : view.shadow ? (
            <small>Modo de teste ativo. Você revisa todas as alterações.</small>
          ) : (
            <small>Ações automáticas autorizadas podem ser aplicadas diretamente.</small>
          )}
          <Field label="O que deseja fazer nesta obra?">
            <textarea
              id="operator-goal"
              required
              maxLength={4000}
              disabled={busy || paused}
              placeholder={
                composer && purpose === "question"
                  ? "Ex. O que vence até sexta?"
                  : "Ex. Registre no diário de hoje que terminamos a pintura da sala."
              }
              value={input}
              onChange={(e) => {
                set(e.target.value);
                allow(false);
              }}
            />
          </Field>
          {!!source.size && (
            <details>
              <summary>Evidências deste pedido · {refs.length} de 10</summary>
              <div className="op-inset op-evidence">
                <small>
                  Selecione as mensagens, movimentações ou referências de arquivos. O operador recebe os dados dos
                  arquivos, sem o conteúdo. Para extrair o texto de um PDF, use a importação de contrato. Para consultar
                  outra obra, autorize a consulta da obra selecionada nos dois projetos.
                </small>
                {Array.from(source, ([ref, item]) => {
                  const available = permission(item.required, activeRules, today) === "read";
                  return (
                    <label key={ref} className="op-option">
                      <input
                        type="checkbox"
                        checked={refs.includes(ref)}
                        disabled={busy || !available || (!refs.includes(ref) && refs.length >= 10)}
                        onChange={(e) => {
                          select(e.target.checked ? [...refs, ref] : refs.filter((v) => v !== ref));
                          allow(false);
                        }}
                      />
                      <span>
                        {item.label}
                        {!available && <small>Ative · {actionName(item.required)}</small>}
                      </span>
                    </label>
                  );
                })}
              </div>
            </details>
          )}
          {composer && refs.length > 0 && (
            <ul>
              {refs.map((ref) => (
                <li key={ref}>{source.get(ref)?.label}</li>
              ))}
            </ul>
          )}
          <label className="op-option">
            <input
              type="checkbox"
              required
              checked={consent}
              disabled={busy || paused}
              onChange={(e) => allow(e.target.checked)}
            />
            Autorizo enviar este pedido, as evidências selecionadas e os dados permitidos da obra ao modelo. Pode haver
            consumo de créditos.
          </label>
          <div className="actions">
            <button className="btn primary" disabled={!goal.trim() || !consent || busy || running || paused}>
              <Sparkles />
              Enviar pedido
            </button>
          </div>
        </form>
      )}
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      {!drafts.length && <small>Nenhum pedido {page === "inbox" ? "aguardando revisão" : "registrado"}.</small>}
      <div className="stack" aria-live="polite">
        {drafts.map((d) => (
          <Result
            key={d.id + d.digest + d.status}
            {...props}
            draft={d}
            composer={composer}
            continueWith={assistant ? resume : undefined}
          />
        ))}
      </div>
      {page === "history" &&
        view.activity.map((a) => (
          <p key={a.created + a.key + a.reason}>
            <small>{stamp(a.created)}</small> · {actionName(a.key)} · {a.reason}
          </p>
        ))}
    </div>
  );
}

export function useOperator(props: Props, enabled = true) {
  const { project, workspace, refresh, today } = props;
  const [view, update] = useState<OperatorView>(),
    [revision, bump] = useState(0),
    [error, fail] = useState("");
  const reload = () => bump((v) => v + 1);
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    if (!view?.available) return;
    let timer: number;
    function sync() {
      const instant = Date.now();
      tick(instant);
      window.clearTimeout(timer);
      timer = window.setTimeout(sync, 60_000 - (instant % 60_000));
    }
    function resume() {
      sync();
      if (!document.hidden && view?.unified) bump((v) => v + 1);
    }
    sync();
    document.addEventListener("visibilitychange", resume);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [view?.available, view?.unified]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Re-fetch when the workspace or local actions change.
  useEffect(() => {
    if (!enabled) return;
    let closed = false,
      timer: number;
    async function load() {
      try {
        const next = await request<OperatorView>(`agent/permissions?projectId=${encodeURIComponent(project.id)}`);
        if (closed) return;
        fail("");
        update(next);
        if (next.available && next.drafts.some((d) => d.status === "running")) timer = window.setTimeout(load, 1200);
        if (next.available && next.drafts.some((d) => d.status === "applied" && d.revision > workspace.revision))
          await refresh();
      } catch (e) {
        if (!closed && !(e instanceof HttpError && e.status === 403)) fail(explain(e));
      }
    }
    void load();
    return () => {
      closed = true;
      window.clearTimeout(timer);
    };
  }, [project.id, workspace.revision, revision, enabled, today]);
  return { view, update, now, error, reload };
}
export function Operator(props: Props) {
  const state = useOperator(props);
  return <OperatorPanel {...props} state={state} />;
}
export function OperatorPanel({
  state,
  composer,
  ...props
}: Props & { state: ReturnType<typeof useOperator>; composer?: Composer }) {
  const { view, update, now, error, reload } = state;
  const { project, page } = props;
  if (!view?.available && !error) return null;
  if (composer && !composer.active && !view?.drafts.length && !error) return null;
  const activeRules = effectiveRules(view?.rules ?? {}, now);
  const settings = page === "connections";
  const count = view?.drafts.filter((d) => d.status === "review").length ?? 0;
  const title = settings
    ? "Permissões por ação"
    : page === "history"
      ? "Histórico do operador"
      : page === "inbox"
        ? "Pedidos para revisar"
        : composer
          ? composer.active
            ? "Com IA"
            : "Pedidos com IA"
          : "Operador da obra";
  return (
    <details key={composer?.turn} className="card op" open={page === "assistant" || (page === "inbox" && count > 0)}>
      <summary>
        {settings ? <ShieldCheck size={18} /> : <Sparkles size={18} />} {title} · {project.name}
        {count > 0 && <Badge tone="warn">{count} para revisar</Badge>}
      </summary>
      <div className="stack">
        <div className="actions">
          <button className="btn small" onClick={reload}>
            <RefreshCw />
            Atualizar operador
          </button>
          {view?.paused && <Badge tone="warn">Pausado</Badge>}
          {settings && (
            <small>
              Horário de São Paulo ·{" "}
              {new Date(now).toLocaleTimeString("pt-BR", {
                timeZone: "America/Sao_Paulo",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </small>
          )}
        </div>
        {error && (
          <p role="alert" className="inline-error">
            {error}
          </p>
        )}
        {view?.available &&
          (settings ? (
            <Permissions {...props} activeRules={activeRules} view={view} reload={reload} update={update} />
          ) : (
            <Requests
              key={
                composer
                  ? `${view.version}:${props.workspace.revision}:${composer.active}:${composer.turn}`
                  : view.version
              }
              composer={composer}
              {...props}
              activeRules={activeRules}
              view={view}
              reload={reload}
              update={update}
            />
          ))}
      </div>
    </details>
  );
}
