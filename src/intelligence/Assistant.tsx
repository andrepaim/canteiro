import { ArrowRight, ArrowUpRight, Check, ClipboardList, MessageCircle, Plus, Sparkles, Trash2 } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { brl, day } from "../domain/common.ts";
import type { BriefPlan } from "../domain/types.ts";
import { type Composer, OperatorPanel, useOperator } from "../operator/Operator.tsx";
import type { ResultCard } from "../operator/types.ts";
import { AgentInbox } from "../ui/Agent.tsx";
import { Badge, Field } from "../ui/common.tsx";
import { PriceBenchmarks } from "./CostReview.tsx";
import { EvidenceQuestions } from "./EvidenceQuestions.tsx";
import { api, Currency, Dictation, explain, NumberInput, type Props, Text } from "./fields.tsx";
import { records } from "./insights.ts";
import { answer, estimate, type Intent, identify, localDraft, shortcuts } from "./local.ts";
import { PreviewEditor } from "./PreviewEditor.tsx";
import type { Draft } from "./schema.ts";

type AssistantProps = Props & {
  refresh: () => Promise<void>;
  demo: boolean;
  remember: (q: string) => void;
  questions: string[];
};
type Mode = "local" | "ai" | "plan";

export function Assistant(props: AssistantProps) {
  const { project, demo, options, questions, go } = props;
  const state = useOperator(props, !demo);
  const unified = !!(options.unified || state.view?.unified);
  const [question, setQuestion] = useState(unified ? (questions[0] ?? "") : "");
  const [mode, choose] = useState<Mode>(!question && !project.planning.phases.length ? "plan" : "local");
  // Card IDs are scoped to a single request. Recheck the current response
  // instead of keeping any card contents after expiry or a workspace change.
  const [selection, open] = useState<{ draftId: string; cardId: string }>();
  const selected =
    selection &&
    state.view?.drafts.find(
      (d) => d.id === selection.draftId && !d.staleCards && d.revision === props.workspace.revision,
    );
  const handoff = selected?.cards?.find((c) => c.id === selection?.cardId);
  const [turn, nextTurn] = useState(0);
  const canAsk = unified && state.view?.available && state.view.unified && state.view.configured;
  const ai = canAsk && mode === "ai";
  function remember(text: string) {
    if (unified) props.remember(text);
  }
  function showLocal(text: string) {
    setQuestion(text);
    choose("local");
    window.requestAnimationFrame(() => document.getElementById("assistant-question")?.focus());
  }
  function openAIComposer(text: string) {
    nextTurn((n) => n + 1);
    setQuestion(text);
    choose("ai");
    window.requestAnimationFrame(() => document.getElementById("operator-goal")?.focus());
  }
  const composer: Composer = {
    active: !!ai,
    turn,
    question,
    edit: setQuestion,
    resume: openAIComposer,
    submitted: (text) => {
      remember(text);
      setQuestion("");
      choose("local");
    },
    review: (draftId, card) => {
      open({ draftId, cardId: card.id });
      if (!card.plan) return;
      choose("plan");
      window.requestAnimationFrame(() => document.querySelector("main h1")?.scrollIntoView({ block: "center" }));
    },
  };
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Assistente</h1>
          <p>{unified ? project.name : "Consulte os registros ou transforme uma descrição em um plano de obra."}</p>
        </div>
        <Badge tone="good">{ai ? "Com IA" : "Modo local disponível"}</Badge>
      </div>
      <div className="tabs">
        <button
          type="button"
          aria-pressed={mode !== "plan"}
          className={mode !== "plan" ? "active" : ""}
          onClick={() => choose(ai ? "ai" : "local")}
        >
          <MessageCircle size={16} /> Perguntar
        </button>
        <button
          type="button"
          aria-pressed={mode === "plan"}
          className={mode === "plan" ? "active" : ""}
          onClick={() => {
            open(undefined);
            choose("plan");
          }}
        >
          <ClipboardList size={16} /> Criar plano
        </button>
      </div>
      {unified && (
        <div className="row">
          <div className="actions">
            <button
              type="button"
              aria-pressed={!ai && mode !== "plan"}
              className={"btn small " + (!ai && mode !== "plan" ? "primary" : "")}
              onClick={() => showLocal(question)}
            >
              Local
            </button>
            {canAsk && (
              <button
                type="button"
                className={"btn small " + (ai ? "primary" : "")}
                aria-pressed={!!ai}
                onClick={() => openAIComposer(question)}
              >
                <Sparkles /> Usar IA
              </button>
            )}
          </div>
          <small>
            {ai
              ? "Confira os dados antes de enviar."
              : demo
                ? "Demonstração · sem envios externos."
                : canAsk
                  ? "Perguntas locais não usam créditos."
                  : state.error
                    ? "Não foi possível verificar a IA. O modo local continua disponível."
                    : state.view?.available && !state.view.configured
                      ? "Conecte um modelo em Integrações para usar a IA."
                      : state.view
                        ? "Operador desativado. As perguntas locais continuam disponíveis."
                        : "Verificando disponibilidade da IA…"}
          </small>
        </div>
      )}
      {mode === "plan" ? (
        <Plan
          {...props}
          key={handoff?.plan ? selected?.id + ":" + handoff.id : "local"}
          handoff={handoff?.plan ? handoff : undefined}
        />
      ) : (
        !ai && (
          <Questions
            {...props}
            question={question}
            set={setQuestion}
            remember={remember}
            ask={canAsk ? openAIComposer : undefined}
          />
        )
      )}
      {handoff && selected && !handoff.plan && (
        <PreviewEditor {...props} card={handoff} goal={selected.goal} close={() => open(undefined)} />
      )}
      {unified && questions.length > 0 && mode !== "plan" && (
        <details className="assistant-recent card">
          <summary>Últimas perguntas nesta aba</summary>
          <div className="stack">
            <small>Escolha uma pergunta para editar. As respostas e fontes anteriores não são enviadas.</small>
            {questions.map((q) => (
              <button
                key={q}
                type="button"
                className="text-link"
                onClick={() => (ai ? openAIComposer(q) : showLocal(q))}
              >
                {q}
              </button>
            ))}
          </div>
        </details>
      )}
      {!demo && <OperatorPanel {...props} state={state} composer={unified ? composer : undefined} />}
      {unified && !demo && (
        <>
          <AgentInbox {...props} imported={() => go("inbox")} />
          <div className="actions">
            <button type="button" className="btn small" onClick={() => go("inbox")}>
              Abrir caixa de entrada
            </button>
            <button type="button" className="btn small" onClick={() => go("history")}>
              Ver histórico
            </button>
          </div>
        </>
      )}
    </div>
  );
}
function Questions(
  props: Props & {
    question: string;
    set: (text: string) => void;
    remember: (text: string) => void;
    ask?: (text: string) => void;
  },
) {
  const { project, workspace, today, go } = props;
  const { question, set, remember, ask } = props;
  const [local, setLocal] = useState<{ question: string; intent: Intent }>();
  const resultRef = useRef<HTMLElement>(null);
  function revealAnswer() {
    window.requestAnimationFrame(() => resultRef.current?.scrollIntoView({ block: "nearest" }));
  }
  const sources = useMemo(() => records(project, today), [project, today]);
  const result = local && local.question === question.trim() ? answer(local.intent, project, workspace, today) : null;
  function submit(q: string, intent = identify(q)) {
    set(q);
    setLocal({ question: q, intent });
    remember(q);
    revealAnswer();
  }
  return (
    <>
      <form
        className="card stack"
        onSubmit={(e) => {
          e.preventDefault();
          submit(question.trim());
        }}
      >
        <div>
          <span className="eyebrow">{project.name}</span>
          <h2>O que você quer saber?</h2>
        </div>
        <div className="ai-inline">
          <input
            required
            id="assistant-question"
            aria-label="Pergunta sobre a obra"
            placeholder="Quanto falta receber?"
            value={question}
            maxLength={1000}
            onChange={(e) => {
              setLocal(undefined);
              set(e.target.value);
            }}
          />
          <button className="btn primary" type="submit" disabled={!question.trim()}>
            Perguntar <ArrowRight />
          </button>
        </div>
        <div className="actions">
          {shortcuts.map(({ label, intent }) => (
            <button key={label} type="button" className="btn small" onClick={() => submit(label, intent)}>
              {label}
            </button>
          ))}
        </div>
        <small>
          O cálculo local usa os registros da obra. Abra as fontes para pesquisar conversas e consultar trechos
          selecionados.
        </small>
      </form>
      <EvidenceQuestions list={sources} key={workspace.revision + ":" + question} {...props} />
      {result && (
        <article ref={resultRef} className="card stack ai-result" aria-live="polite">
          <div>
            <span className="eyebrow">
              {props.options.unified && "Cálculo local · "}Registros de {day(today)}
            </span>
            <h2>{result.title}</h2>
          </div>
          <ul>
            {result.lines
              .map((text, position) => ({ text, id: position }))
              .map(({ text, id }) => (
                <li key={id}>{text}</li>
              ))}
          </ul>
          <div className="actions">
            {ask && (
              <button type="button" className="btn" onClick={() => ask(question)}>
                Continuar com IA
              </button>
            )}
            <button type="button" className="btn" onClick={() => go(result.page)}>
              Consultar registros <ArrowUpRight />
            </button>
            {props.options.unified && local?.intent.operation === "due" && (
              <button type="button" className="btn" onClick={() => go("finance")}>
                Abrir Financeiro
              </button>
            )}
          </div>
        </article>
      )}
    </>
  );
}

const example =
  "Reformar uma cozinha de 12 m². Retirar o piso, instalar porcelanato, trocar 4 tomadas e pintar as paredes.";
function Plan(props: Props & { handoff?: ResultCard }) {
  const { project: p, options, go } = props;
  const [description, set] = useState(props.handoff?.description ?? p.description);
  const [draft, show] = useState<Draft | undefined>(props.handoff?.plan);
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [remote, enable] = useState(false);
  const [fileId, select] = useState("");
  const audio = p.files.filter((f) => f.mime.startsWith("audio/"));
  async function generate(transcribe = false) {
    wait(true);
    fail("");
    try {
      if (transcribe) {
        const data = await api<{ transcript: string }>(
          options.voice ? "transcribe" : "model",
          options.voice
            ? { projectId: p.id, fileId }
            : {
                mode: "transcribe",
                text: "Transcrever",
                projectId: p.id,
                consent: true,
                fileId,
              },
        );
        const combined = `${description} ${data.transcript}`.trim();
        if (combined.length > 4000) throw Error("A descrição e a transcrição excedem 4.000 caracteres.");
        enable(false);
        set(combined);
        select("");
      } else
        show(
          remote
            ? await api<Draft>("model", { mode: "plan", text: description, projectId: p.id, consent: true })
            : localDraft(description),
        );
    } catch (e) {
      fail(explain(e));
    } finally {
      wait(false);
    }
  }
  const latest = p.inbox.briefs[0];
  if (draft)
    return (
      <DraftForm
        {...props}
        initial={draft}
        initialMarkup={draft === props.handoff?.plan ? props.handoff?.markup : undefined}
        description={description}
        remote={remote}
        back={() => show(undefined)}
      />
    );
  return (
    <>
      <form
        className="card stack"
        onSubmit={(e) => {
          e.preventDefault();
          void generate();
        }}
      >
        <Field label="Descrição da reforma" hint="Inclua ambientes, metragem, serviços e restrições.">
          <textarea
            required
            rows={5}
            maxLength={4000}
            placeholder={example}
            disabled={busy}
            value={description}
            onChange={(e) => set(e.target.value)}
          />
        </Field>
        <div className="row">
          <Dictation onText={(s) => set((v) => `${v} ${s}`.trim().slice(0, 4000))} />
          <button type="button" className="btn ghost small" disabled={busy} onClick={() => set(example)}>
            Usar exemplo
          </button>
        </div>
        {(options.voice || (options.model && !options.usingPlan)) && (
          <details>
            <summary>Transcrever áudio da obra</summary>
            {audio.length ? (
              <div className="stack">
                <Field label="Gravação">
                  <select value={fileId} onChange={(e) => select(e.target.value)}>
                    <option value="">Escolha um áudio</option>
                    {audio.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <button className="btn" type="button" disabled={busy || !fileId} onClick={() => generate(true)}>
                  {options.voice ? "Transcrever neste computador" : "Enviar áudio à OpenAI e transcrever"}
                </button>
              </div>
            ) : (
              <button type="button" className="btn" onClick={() => go("documents")}>
                Adicionar áudio em Arquivos
              </button>
            )}
          </details>
        )}
        {options.model && (
          <label className="ai-check">
            <input type="checkbox" checked={remote} disabled={busy} onChange={(e) => enable(e.target.checked)} />
            Enviar a descrição à OpenAI para gerar o plano.
          </label>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="row">
          <small>
            {remote
              ? options.usingPlan
                ? "Usa seu plano ChatGPT ou créditos."
                : "A consulta pode gerar cobrança."
              : "Cálculo local com preços ilustrativos."}
          </small>
          <button className="btn primary" disabled={busy || !description.trim()} type="submit">
            {busy ? "Processando…" : "Gerar plano"} <ArrowRight />
          </button>
        </div>
      </form>
      {latest && (
        <details className="card">
          <summary>Último plano aplicado • {latest.method}</summary>
          <p>{latest.description}</p>
          <ul>
            {Array.from(new Set(latest.assumptions)).map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
          <p>
            Custo previsto de {brl(estimate(latest.plan))} · acréscimo de {latest.markup}%
          </p>
        </details>
      )}
    </>
  );
}

function Remove({ name, click }: { name: string; click: () => void }) {
  return (
    <button type="button" className="btn small ghost" aria-label={`Remover ${name}`} onClick={click}>
      <Trash2 />
    </button>
  );
}
function DraftForm({
  initial,
  initialMarkup,
  description,
  remote,
  back,
  project: p,
  workspace,
  go,
  send,
}: Props & { initial: Draft; initialMarkup?: number; description: string; remote: boolean; back: () => void }) {
  const [keys, setKeys] = useState(() => ({
    phases: initial.plan.phases.map(() => crypto.randomUUID()),
    workers: initial.plan.workers.map(() => crypto.randomUUID()),
    materials: initial.plan.materials.map(() => crypto.randomUUID()),
  }));
  const [plan, update] = useState(initial.plan);
  const [markup, set] = useState(initialMarkup ?? 25);
  const [validated, check] = useState(false);
  const approved = p.finance.proposals.some((q) => q.status === "Aprovada");
  const method = remote ? "OpenAI" : "Regras locais";
  const change = (fn: (next: BriefPlan) => void) => {
    const next = structuredClone(plan);
    fn(next);
    update(next);
    check(false);
  };
  const total = (n: number) => (Number.isSafeInteger(n) ? brl(n) : "—");
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        const cleaned = {
          ...plan,
          phases: plan.phases.map((phase) => ({ ...phase, tasks: phase.tasks.filter((t) => t.trim()) })),
        };
        if (await send("ai.plan", { ...initial, plan: cleaned, description, markup, method, validated }))
          go(approved ? "changes" : "budget");
      }}
    >
      <div className="card stack">
        <div className="row">
          <div>
            <span className="eyebrow">{method}</span>
            <h2>Revise o plano sugerido</h2>
          </div>
          <button className="btn small" type="button" onClick={back}>
            Voltar à descrição
          </button>
        </div>
        <p>{description}</p>
        <div className="grid2">
          {[
            ["Premissas", initial.assumptions],
            ["A confirmar", initial.questions],
          ].map(([name, rows]) => (
            <div key={String(name)}>
              <h3>{name}</h3>
              <ul>{Array.isArray(rows) && Array.from(new Set(rows)).map((r) => <li key={r}>{r}</li>)}</ul>
            </div>
          ))}
        </div>
      </div>
      <section className="card stack">
        <h2>Etapas e tarefas</h2>
        {plan.phases.map((phase, i) => (
          <div className="ai-item stack" key={keys.phases[i]}>
            <div className="ai-inline">
              <Text
                title="Etapa"
                value={phase.name}
                set={(v) =>
                  change((n) => {
                    n.phases[i].name = v;
                  })
                }
              />
              <NumberInput
                title="Dias"
                value={phase.days}
                set={(v) =>
                  change((n) => {
                    n.phases[i].days = v;
                  })
                }
              />
              {plan.phases.length > 1 && (
                <Remove
                  name={phase.name}
                  click={() => {
                    setKeys({ ...keys, phases: keys.phases.filter((_, j) => j !== i) });
                    change((n) => n.phases.splice(i, 1));
                  }}
                />
              )}
            </div>
            <Field label="Tarefas, uma por linha">
              <textarea
                required
                rows={Math.max(2, phase.tasks.length)}
                value={phase.tasks.join("\n")}
                onChange={(e) =>
                  change((n) => {
                    n.phases[i].tasks = e.target.value.split("\n");
                  })
                }
              />
            </Field>
          </div>
        ))}
        <div>
          <button
            type="button"
            className="btn small"
            onClick={() =>
              change((n) => {
                setKeys({ ...keys, phases: [...keys.phases, crypto.randomUUID()] });
                return n.phases.push({ name: "", days: 1, tasks: [""] });
              })
            }
          >
            <Plus /> Etapa
          </button>
        </div>
      </section>
      <PriceBenchmarks
        workspace={workspace}
        project={p}
        plan={plan}
        adjust={(days) =>
          change((n) =>
            n.phases.forEach((phase, i) => {
              phase.days = days[i];
            }),
          )
        }
        apply={(i, price) => {
          setKeys({ ...keys, materials: keys.materials.map((k, j) => (i === j ? crypto.randomUUID() : k)) });
          change((n) => {
            n.materials[i].unitCost = price;
          });
        }}
      />
      <section className="card stack">
        <h2>Materiais</h2>
        {plan.materials.map((m, i) => (
          <div className="ai-line" key={keys.materials[i]}>
            <Text
              title="Material"
              value={m.name}
              set={(v) =>
                change((n) => {
                  n.materials[i].name = v;
                })
              }
            />
            <Text
              title="Unidade"
              value={m.unit}
              max={30}
              set={(v) =>
                change((n) => {
                  n.materials[i].unit = v;
                })
              }
            />
            <NumberInput
              title="Quantidade"
              min={0.001}
              max={1000000}
              step={0.001}
              value={m.quantity}
              set={(v) =>
                change((n) => {
                  n.materials[i].quantity = v;
                })
              }
            />
            <Currency
              title="Custo unitário (R$)"
              value={m.unitCost}
              set={(v) =>
                change((n) => {
                  n.materials[i].unitCost = v;
                })
              }
            />
            <Remove
              name={m.name}
              click={() => {
                setKeys({ ...keys, materials: keys.materials.filter((_, j) => j !== i) });
                change((n) => n.materials.splice(i, 1));
              }}
            />
          </div>
        ))}
        <div>
          <button
            type="button"
            className="btn small"
            onClick={() =>
              change((n) => {
                setKeys({ ...keys, materials: [...keys.materials, crypto.randomUUID()] });
                return n.materials.push({ name: "", unit: "un", unitCost: 0, quantity: 1 });
              })
            }
          >
            <Plus /> Material
          </button>
        </div>
      </section>
      <section className="card stack">
        <h2>Mão de obra</h2>
        {plan.workers.map((w, i) => (
          <div className="ai-line worker" key={keys.workers[i]}>
            <Text
              title="Profissional"
              value={w.name}
              set={(v) =>
                change((n) => {
                  n.workers[i].name = v;
                })
              }
            />
            <NumberInput
              title="Diárias"
              value={w.days}
              set={(v) =>
                change((n) => {
                  n.workers[i].days = v;
                })
              }
            />
            <Currency
              title="Diária (R$)"
              value={w.dailyRate}
              set={(v) =>
                change((n) => {
                  n.workers[i].dailyRate = v;
                })
              }
            />
            <Remove
              name={w.name}
              click={() => {
                setKeys({ ...keys, workers: keys.workers.filter((_, j) => j !== i) });
                change((n) => n.workers.splice(i, 1));
              }}
            />
          </div>
        ))}
        <div>
          <button
            type="button"
            className="btn small"
            onClick={() =>
              change((n) => {
                setKeys({ ...keys, workers: [...keys.workers, crypto.randomUUID()] });
                return n.workers.push({ name: "", days: 1, dailyRate: 0 });
              })
            }
          >
            <Plus /> Profissional
          </button>
        </div>
      </section>
      <section className="card stack ai-result">
        <div className="grid3">
          <div className="stat">
            <span>Custo estimado</span>
            <strong>{total(estimate(plan))}</strong>
          </div>
          <NumberInput
            title="Acréscimo (%)"
            min={0}
            max={500}
            value={markup}
            set={(n) => {
              set(n);
              check(false);
            }}
          />
          <div className="stat">
            <span>Preço sugerido</span>
            <strong>{total(estimate(plan, markup))}</strong>
          </div>
        </div>
        <p>
          O plano adiciona etapas a partir de {day(p.start)}, materiais e profissionais à obra.{" "}
          {approved
            ? "O valor vira um aditivo em rascunho. O contrato aprovado continua igual."
            : "Os itens entram no orçamento e substituem uma eventual proposta pendente."}
        </p>
        <label className="ai-check">
          <input type="checkbox" required checked={validated} onChange={(e) => check(e.target.checked)} />
          Revisei as quantidades, os prazos e os preços
        </label>
        <div>
          <button className="btn primary" disabled={!validated} type="submit">
            <Check />
            Aplicar plano
          </button>
        </div>
      </section>
    </form>
  );
}
