import { ArrowRight, ArrowUpRight, MessageCircle, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { routeQuestion } from "../application/assistant/conversation.ts";
import { day } from "../domain/common.ts";
import { RequestSources, Result, type ReviewCard, type useOperator, useSubmission } from "../operator/Operator.tsx";
import { actionName } from "../operator/OperatorPermissions.tsx";
import { effectiveRules, permission } from "../operator/registry.ts";
import { EvidenceQuestions } from "./EvidenceQuestions.tsx";
import type { Props } from "./fields.tsx";
import { records } from "./insights.ts";
import { answer, type Intent, shortcuts } from "./local.ts";

const previousQuestion = "\n\nPergunta anterior: ";

type Turn = { id: string; question: string; intent: Intent; revision: number; date: string } | { id: string };
type ConversationProps = Props & {
  unified: boolean;
  state: ReturnType<typeof useOperator>;
  remember: (text: string) => void;
  questions: string[];
  refresh: () => Promise<void>;
  reviewCard: ReviewCard;
};

export function Conversation(props: ConversationProps) {
  const { state, unified, project, workspace, today, questions, go, reviewCard } = props;
  const { update, reload, now } = state;
  const view = unified && state.view?.unified && state.view.available ? state.view : undefined;
  const { submit, busy, error } = useSubmission({ project, workspace, view, reload });
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, write] = useState("");
  const [action, setAction] = useState(false);
  const [refs, select] = useState<string[]>([]);
  const [withoutContext, omit] = useState(false);
  const [confirmation, confirm] = useState("");
  const [notice, notify] = useState("");
  const confirmButton = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const sources = useMemo(() => records(project, today), [project, today]);
  const rules = effectiveRules(view?.rules ?? {}, now);
  const grants = Object.keys(rules).filter((key) => permission(key, rules, today) !== "off");
  const available = !!view?.configured;
  const reason = !available
    ? "Não encontrei uma resposta nos registros disponíveis."
    : workspace.defaults?.paused || view.paused
      ? "Os pedidos estão pausados para esta obra."
      : view.used >= view.dailyLimit
        ? "O limite de pedidos de hoje foi atingido."
        : !grants.length
          ? "Confira as permissões desta obra em Integrações."
          : view.drafts.some((d) => d.status === "running")
            ? "Estou terminando o pedido anterior."
            : "";
  const text = input.trim();
  const { intent, context } = routeQuestion(
    text,
    withoutContext || action || text.includes(previousQuestion) ? undefined : questions[0],
  );
  const goal = context ? text + previousQuestion + context : text;
  const signature = JSON.stringify([
    goal,
    action,
    refs,
    workspace.revision,
    view?.version,
    view?.provider,
    grants,
    reason,
  ]);
  const checking = confirmation === signature;
  useEffect(() => {
    if (checking) confirmButton.current?.scrollIntoView({ block: "nearest" });
  }, [checking]);
  const history: Turn[] = (view?.drafts ?? [])
    .filter((d) => !turns.some((t) => t.id === d.id))
    .reverse()
    .map(({ id }) => ({ id }));
  const messages = [...history, ...turns];
  const lastId = messages.at(-1)?.id;
  const lastStatus = view?.drafts.find((d) => d.id === lastId)?.status;
  useEffect(() => {
    if (!lastId) return;
    const feed = thread.current;
    if (feed && (lastStatus || turns.length)) {
      feed.scrollTop = feed.scrollHeight;
      if (turns.length) field.current?.scrollIntoView({ block: "nearest" });
    }
  }, [lastId, lastStatus, turns.length]);
  function reset(value = "") {
    confirm("");
    select([]);
    setAction(false);
    omit(false);
    write(value);
    notify("");
  }
  function edit(value: string) {
    reset(value);
    field.current?.focus();
  }
  function append(turn: Turn, question: string) {
    setTurns((current) => [...current, turn].slice(-10));
    if (unified) props.remember(question.split(previousQuestion)[0]);
    reset();
    window.requestAnimationFrame(() => {
      field.current?.focus({ preventScroll: true });
    });
  }
  function direct(question: string, selected: Intent) {
    if (busy) return;
    append(
      { id: crypto.randomUUID(), question, intent: selected, revision: workspace.revision, date: today },
      question,
    );
  }
  function send() {
    if (!text || busy) return;
    if (intent && !action && !refs.length) return direct(text, intent);
    if (reason || !view) {
      notify(reason);
      return;
    }
    if (goal.length > 4000) {
      notify("Encurte a pergunta ou remova a referência anterior.");
      return;
    }
    confirm(signature);
  }
  const latest = turns.at(-1);
  const search = input || (latest && "question" in latest ? latest.question : "");
  return (
    <div className="stack">
      <section className="card stack conversation" aria-label="Conversa com o assistente">
        {!messages.length && <h2>O que você quer saber sobre a obra?</h2>}
        <div className="conversation-feed" ref={thread} role="log" aria-label="Conversa" aria-live="polite">
          {messages.map((turn) => {
            const local = "intent" in turn ? turn : undefined;
            const draft = local ? undefined : view?.drafts.find((d) => d.id === turn.id);
            const question = local?.question ?? draft?.goal ?? "";
            if (!question && !draft) return null;
            const calculated =
              local && local.revision === workspace.revision && local.date === today
                ? answer(local.intent, project, workspace, today)
                : undefined;
            return (
              <div key={turn.id} className="conversation-turn">
                {draft?.scheduled ? null : (
                  <p className="conversation-question">
                    {draft?.purpose === "question" ? question.split(previousQuestion)[0] : question}
                  </p>
                )}
                <div className="conversation-reply">
                  <span className="eyebrow">
                    <MessageCircle size={15} /> Assistente
                  </span>
                  {local &&
                    (calculated ? (
                      <article className="ai-result stack">
                        <small>
                          {day(local.date)} · {project.name}
                        </small>
                        <h2>{calculated.title}</h2>
                        <ul>
                          {calculated.lines.map((line, i) => (
                            <li key={String(i) + line}>{line}</li>
                          ))}
                        </ul>
                        <div className="actions">
                          <button type="button" className="btn small" onClick={() => go(calculated.page)}>
                            Consultar registros <ArrowUpRight />
                          </button>
                          {local.intent.operation === "due" && (
                            <button type="button" className="btn small" onClick={() => go("finance")}>
                              Abrir Financeiro
                            </button>
                          )}
                        </div>
                      </article>
                    ) : (
                      <button className="btn small" type="button" onClick={() => edit(local.question)}>
                        Recalcular
                      </button>
                    ))}
                  {draft && view && (
                    <Result
                      {...props}
                      draft={draft}
                      view={view}
                      activeRules={rules}
                      reload={reload}
                      update={update}
                      reviewCard={reviewCard}
                      continueWith={(d) => edit(d.goal)}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <div className="actions conversation-suggestions">
          {shortcuts.map(({ label, intent }) => (
            <button
              key={label}
              type="button"
              className="btn small"
              disabled={busy}
              onClick={() => direct(label, intent)}
            >
              {label}
            </button>
          ))}
        </div>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <div className="conversation-input">
            <textarea
              ref={field}
              rows={1}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  send();
                }
              }}
              aria-label="Pergunta sobre a obra"
              required
              maxLength={4000}
              placeholder={messages.length ? "Faça outra pergunta…" : "Pergunte sobre a obra…"}
              value={input}
              disabled={busy}
              onChange={(e) => {
                write(e.target.value);
                confirm("");
                notify("");
              }}
            />
            <button type="submit" aria-label="Enviar" className="btn primary" disabled={busy || !text || checking}>
              <ArrowRight />
            </button>
          </div>
          {context && (
            <div className="row">
              <small>Sobre “{context}”</small>
              <button
                className="btn small"
                type="button"
                aria-label="Remover pergunta anterior"
                onClick={() => {
                  omit(true);
                  confirm("");
                }}
              >
                <X />
              </button>
            </div>
          )}
          {available && (
            <div className="actions">
              <label className="op-option">
                <input
                  type="checkbox"
                  checked={action}
                  disabled={busy}
                  onChange={(e) => {
                    setAction(e.target.checked);
                    confirm("");
                    notify("");
                  }}
                />{" "}
                Preparar alterações
              </label>
              <RequestSources
                {...props}
                activeRules={rules}
                refs={refs}
                busy={busy}
                change={(values) => {
                  select(values);
                  confirm("");
                  notify("");
                }}
              />
            </div>
          )}
          {checking && view && !reason && (
            <fieldset className="op-inset stack" aria-label="Confirmar envio">
              <strong>Posso consultar {view.provider} para responder?</strong>
              <small>
                Vou enviar a pergunta{context ? " e a referência anterior" : ""}, as fontes selecionadas e os dados
                autorizados da obra. Pode haver consumo de créditos. Hoje foram usados {view.used} de {view.dailyLimit}{" "}
                pedidos.
              </small>
              <details>
                <summary>Dados e permissões</summary>
                <p>{grants.map(actionName).join(" · ")}</p>
              </details>
              {action && (
                <strong>
                  {view.shadow
                    ? "Modo de teste ativo. Você revisa todas as alterações."
                    : "Alterações automáticas autorizadas podem ser aplicadas diretamente."}
                </strong>
              )}
              <div className="actions">
                <button
                  type="button"
                  ref={confirmButton}
                  className="btn primary"
                  disabled={busy}
                  onClick={() => {
                    confirm("");
                    void submit(goal, refs, (d) => append({ id: d.id }, text), action ? "action" : "question");
                  }}
                >
                  Autorizar envio
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() => {
                    confirm("");
                    field.current?.focus();
                  }}
                >
                  Cancelar
                </button>
              </div>
            </fieldset>
          )}
          {busy && <small role="status">Consultando…</small>}
          {notice && <div role="status">{notice} Tente perguntar sobre prazos, caixa, materiais ou avanço.</div>}
          {error && (
            <p className="inline-error" role="alert">
              {error}
            </p>
          )}
        </form>
      </section>
      <EvidenceQuestions {...props} list={sources} key={workspace.revision + ":" + search} question={search} />
      {unified && questions.length > 0 && (
        <details className="assistant-recent card">
          <summary>Últimas perguntas nesta aba</summary>
          <div className="stack">
            {questions.map((q) => (
              <button key={q} type="button" className="text-link" disabled={busy} onClick={() => edit(q)}>
                {q}
              </button>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
