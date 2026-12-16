import { useEffect, useState } from "react";
import { day } from "../domain/common.ts";
import type { ModuleProps } from "../domain/types.ts";
import { normalized } from "../planning/rules.ts";
import { Field } from "../ui/common.tsx";
import { api, explain, type Options } from "./fields.tsx";
import type { Scope } from "./insightRoutes.ts";
import { localScope } from "./insights.ts";

export function ScopeReview(props: ModuleProps) {
  const [open, expand] = useState(false);
  return (
    <details className="card" onToggle={(e) => expand(e.currentTarget.open)}>
      <summary>Comparar pedido com o plano</summary>
      {open && <ScopeEditor {...props} />}
    </details>
  );
}

export function ScopeEditor({ project: p, workspace, today, send, initial = "" }: ModuleProps & { initial?: string }) {
  const [text, set] = useState(initial),
    [consent, allow] = useState(false),
    [model, enable] = useState(false);
  const [result, show] = useState<Scope | undefined>(() => (initial ? localScope(p, initial) : undefined)),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  const [selected, select] = useState<number>();
  const [applied, mark] = useState<number[]>([]);
  const [remote, remember] = useState(false);
  const [source, file] = useState<string>();
  const messages = (p.inbox.messages ?? []).filter((m) => !m.source?.missing).toReversed();
  const attachments = p.files.filter((f) => f.intake?.description);
  useEffect(() => {
    api<Options>("options")
      .then((o) => enable(o.model))
      .catch(() => enable(false));
  }, []);
  function update(value: string, id?: string) {
    allow(false);
    set(value);
    file(id);
    show(undefined);
    mark([]);
    select(undefined);
    fail("");
  }
  async function compare() {
    wait(true);
    fail("");
    show(undefined);
    select(undefined);
    mark([]);
    remember(consent);
    try {
      show(
        consent
          ? await api<Scope>("insights", {
              mode: "scope",
              text,
              consent: true,
              revision: workspace.revision,
              projectId: p.id,
            })
          : localScope(p, text),
      );
    } catch (e) {
      fail(explain(e));
    } finally {
      wait(false);
      allow(false);
    }
  }
  const action = selected === undefined ? undefined : result?.actions[selected];
  const task = action?.task ? p.planning.tasks[action.task - 1] : undefined;
  const [phaseId, choose] = useState("");
  const phase =
    p.planning.phases.find((f) => f.id === phaseId) ??
    p.planning.phases.find((f) => f.end >= today) ??
    p.planning.phases[0];
  return (
    <div className="stack">
      <p>
        Para comparar localmente, escreva uma tarefa por linha. Use “Pintar sala → Pintar sala e teto” para alterar e
        “Excluir · Pintar sala” para solicitar retirada.
      </p>
      {(messages.length > 0 || attachments.length > 0) && (
        <Field label="Usar uma fonte da obra">
          <select
            disabled={busy}
            value=""
            onChange={(e) => {
              const ref = e.target.value;
              if (ref.startsWith("m")) update(messages[Number(ref.slice(1))].text);
              if (ref.startsWith("f")) {
                const f = attachments[Number(ref.slice(1))];
                update(f.intake?.description ?? "", f.id);
              }
            }}
          >
            <option value="">Inserir trecho</option>
            {messages.map((m, i) => (
              <option key={m.ref} value={"m" + i}>
                {day(m.day)} · {m.text.slice(0, 60)}
              </option>
            ))}
            {attachments.map((f, i) => (
              <option key={f.id} value={"f" + i}>
                {f.name} · resumo
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label="Escopo solicitado">
        <textarea
          rows={3}
          disabled={busy}
          value={text}
          maxLength={4000}
          onChange={(e) => update(e.target.value, source)}
        />
      </Field>
      {model && (
        <label className="actions">
          <input type="checkbox" disabled={busy} checked={consent} onChange={(e) => allow(e.target.checked)} />
          Autorizo enviar este texto e nomes e progresso de até 150 tarefas à OpenAI para interpretar o pedido.
        </label>
      )}
      <div>
        <button type="button" className="btn" disabled={busy || !text.trim()} onClick={compare}>
          {busy ? "Comparando…" : consent ? "Comparar com OpenAI" : "Comparar localmente"}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {result && (
        <>
          {result.questions.map((q) => (
            <p key={q}>{q}</p>
          ))}
          {!result.actions.length && <p>Nenhuma diferença identificada.</p>}
          {result.actions.map((a, i) => (
            <div key={a.name + String(i)} className="stack">
              <strong>
                {a.kind} · {a.name}
              </strong>
              <small>{a.reason}</small>
              {applied.includes(i) ? (
                <p>Registrado</p>
              ) : (
                <div>
                  <button type="button" className="btn small" onClick={() => select(i)}>
                    Revisar mudança
                  </button>
                </div>
              )}
            </div>
          ))}
        </>
      )}
      {action && (
        <form
          key={selected}
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            const data = Object.fromEntries(new FormData(e.currentTarget));
            const name = String(data.name).trim();
            if (
              action.kind !== "Retirar" &&
              p.planning.tasks.some((t) => t.id !== task?.id && normalized(t.name) === normalized(name))
            ) {
              fail("Essa tarefa já consta do plano.");
              return;
            }
            if (action.kind !== "Adicionar" && !task) {
              fail("Atualize a comparação.");
              return;
            }
            const review = action.kind === "Retirar";
            const ok = review
              ? await send("ai.import", {
                  items: [
                    {
                      origin: remote ? "OpenAI" : "Campo",
                      author: "Revisão de escopo",
                      day: today,
                      ref: crypto.randomUUID(),
                      fileId: source,
                      text,
                      suggestion: {
                        kind: "followup",
                        category: "Decisão",
                        title: name,
                        detail: action.reason.slice(0, 1000),
                        owner: "",
                        due: "",
                      },
                    },
                  ],
                })
              : await send("plan.task.save", { ...task, ...data, name });
            if (ok && selected !== undefined) {
              mark([...applied, selected]);
              select(undefined);
              fail("");
            }
          }}
        >
          {task && (
            <p>
              Atual · {task.name} · {task.progress}%
            </p>
          )}
          <Field label={action.kind === "Retirar" ? "Decisão para a caixa de entrada" : "Nome da tarefa"}>
            <input
              required
              name="name"
              maxLength={180}
              defaultValue={
                action.kind === "Retirar" ? ("Avaliar retirada de " + task?.name).slice(0, 180) : action.name
              }
            />
          </Field>
          {action.kind === "Adicionar" && (
            <>
              <Field label="Etapa de destino">
                <select name="phaseId" required value={phase.id} onChange={(e) => choose(e.target.value)}>
                  {p.planning.phases.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="form-grid" key={phase.id}>
                <Field label="Início previsto">
                  <input
                    type="date"
                    name="start"
                    required
                    defaultValue={phase.start < today && today <= phase.end ? today : phase.start}
                  />
                </Field>
                <Field label="Fim previsto">
                  <input type="date" name="end" required defaultValue={phase.end} />
                </Field>
              </div>
            </>
          )}
          <small>
            {action.kind === "Retirar"
              ? "A tarefa fica no plano enquanto você avalia a retirada."
              : "Atualiza apenas o planejamento. Registre a alteração comercial em Alterações."}
          </small>
          <button type="submit" className="btn primary">
            {action.kind === "Retirar" ? "Solicitar decisão" : "Confirmar no plano"}
          </button>
        </form>
      )}
    </div>
  );
}
