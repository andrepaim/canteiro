import { ArrowRight, ArrowUpRight, Check, ClipboardList, MessageCircle, Plus, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { brl, day } from "../domain/common.ts";
import type { BriefPlan } from "../domain/types.ts";
import { Badge, Field } from "../ui/common.tsx";
import { api, Currency, Dictation, explain, NumberInput, type Props, Text } from "./fields.tsx";
import { type Answer, answer, estimate, localDraft } from "./local.ts";
import type { Draft } from "./schema.ts";

export function Assistant(props: Props) {
  const [drafting, set] = useState(props.project.planning.phases.length === 0);
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Assistente</h1>
          <p>Consulte os registros ou transforme uma descrição em um plano de obra.</p>
        </div>
        <Badge tone="good">Modo local disponível</Badge>
      </div>
      <div className="tabs">
        <button type="button" className={!drafting ? "active" : ""} onClick={() => set(false)}>
          <MessageCircle size={16} /> Perguntar
        </button>
        <button type="button" className={drafting ? "active" : ""} onClick={() => set(true)}>
          <ClipboardList size={16} /> Criar plano
        </button>
      </div>
      {drafting ? <Plan {...props} /> : <Questions {...props} />}
    </div>
  );
}

function Questions({ project, workspace, today, go, options }: Props) {
  const [question, set] = useState("");
  const [local, setLocal] = useState("");
  const [remote, show] = useState<Answer>();
  const [busy, wait] = useState(false);
  const [consent, allow] = useState(false);
  const [error, fail] = useState("");
  const resultRef = useRef<HTMLElement>(null);
  function revealAnswer() {
    window.requestAnimationFrame(() => resultRef.current?.scrollIntoView({ block: "nearest" }));
  }
  const result = remote || (local ? answer(local, project, workspace, today) : null);
  function submit(q: string) {
    set(q);
    setLocal(q);
    show(undefined);
    revealAnswer();
    fail("");
  }
  async function openAI() {
    wait(true);
    fail("");
    try {
      const data = await api<{ answer: string }>("model", {
        mode: "ask",
        projectId: project.id,
        text: question,
        consent,
      });
      show({ title: "Leitura da OpenAI • confira nos registros", lines: [data.answer], page: "summary" });
      revealAnswer();
    } catch (e) {
      fail(explain(e));
    } finally {
      wait(false);
      allow(false);
    }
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
            aria-label="Pergunta sobre a obra"
            placeholder="Quanto falta receber?"
            value={question}
            disabled={busy}
            maxLength={1000}
            onChange={(e) => set(e.target.value)}
          />
          <button className="btn primary" type="submit" disabled={busy || !question.trim()}>
            Perguntar <ArrowRight />
          </button>
        </div>
        <div className="actions">
          {[
            "O que vence até sexta?",
            "Quanto a empresa adiantou?",
            "Quanto falta gastar e receber?",
            "Como fica o caixa em 30 dias?",
            "O que merece atenção?",
            "Qual o avanço?",
          ].map((q) => (
            <button key={q} type="button" className="btn small" disabled={busy} onClick={() => submit(q)}>
              {q}
            </button>
          ))}
        </div>
        {options.model && (
          <details>
            <summary>Consultar com OpenAI</summary>
            <div className="stack">
              <label className="ai-check">
                <input type="checkbox" checked={consent} onChange={(e) => allow(e.target.checked)} />
                Autorizo enviar a pergunta, até 100 tarefas e materiais, totais e previsão financeira da obra à OpenAI.
              </label>
              <div>
                <button className="btn" type="button" disabled={!question.trim() || !consent || busy} onClick={openAI}>
                  {busy ? "Consultando…" : "Consultar com OpenAI"}
                </button>
              </div>
            </div>
          </details>
        )}
        {error && <p role="alert">{error}</p>}
      </form>
      {result && (
        <article ref={resultRef} className="card stack ai-result" aria-live="polite">
          <div>
            <span className="eyebrow">Registros de {day(today)}</span>
            <h2>{result.title}</h2>
          </div>
          <ul>
            {result.lines
              .map((text, position) => ({ text, id: position }))
              .map(({ text, id }) => (
                <li key={id}>{text}</li>
              ))}
          </ul>
          <div>
            <button type="button" className="btn" onClick={() => go(result.page)}>
              Consultar registros <ArrowUpRight />
            </button>
          </div>
        </article>
      )}
    </>
  );
}

const example =
  "Reformar uma cozinha de 12 m². Retirar o piso, instalar porcelanato, trocar 4 tomadas e pintar as paredes.";
function Plan(props: Props) {
  const { project: p, options, go } = props;
  const [description, set] = useState(p.description);
  const [draft, show] = useState<Draft>();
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
      <DraftForm {...props} initial={draft} description={description} remote={remote} back={() => show(undefined)} />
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
  description,
  remote,
  back,
  project: p,
  go,
  send,
}: Props & { initial: Draft; description: string; remote: boolean; back: () => void }) {
  const [keys, setKeys] = useState(() => ({
    phases: initial.plan.phases.map(() => crypto.randomUUID()),
    workers: initial.plan.workers.map(() => crypto.randomUUID()),
    materials: initial.plan.materials.map(() => crypto.randomUUID()),
  }));
  const [plan, update] = useState(initial.plan);
  const [markup, set] = useState(25);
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
