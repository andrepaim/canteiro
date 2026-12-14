import { useState } from "react";
import { day } from "../domain/common.ts";
import { Badge } from "../ui/common.tsx";
import { api, explain, type Props } from "./fields.tsx";
import { describeSuggestion, labels } from "./intake.ts";
import { overlaps, replaceable } from "./model.ts";
import { type Candidate, evidence, type MessageEvidence } from "./schema.ts";

export function Message({ message: m }: { message: MessageEvidence }) {
  return (
    <div className="ai-evidence">
      <small>
        {day(m.day)} · {m.author} {m.context && " · " + m.context}
      </small>
      {m.source?.transcript && <Badge tone="info">Transcrição automática</Badge>}
      {m.source?.fileName && <small>{m.source.fileName}</small>}
      <p>{m.text}</p>
    </div>
  );
}

type Input = { candidate: Candidate; duplicate: boolean; notice: string; selected: boolean };
type Review = Pick<Props, "project" | "send" | "options"> & {
  prepared?: Candidate[];
  rows: Input[];
  back: () => void;
  done: () => void;
};

export function Triage({ project: p, options, send, rows, back, done, prepared }: Review) {
  const sources = rows.filter((r, i) => rows.findIndex((s) => s.candidate.ref === r.candidate.ref) === i);
  const [excluded, setExcluded] = useState(() =>
    sources.filter((r) => !r.selected && (!r.duplicate || r.candidate.origin === "Saldo")).map((r) => r.candidate.ref),
  );
  const [consent, allow] = useState(false);
  const [results, show] = useState<Candidate[] | undefined>(() => (excluded.length ? undefined : prepared));
  const [omit, skip] = useState<string[]>([]);
  const [replace, change] = useState(false);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const all = sources.map((r) => r.candidate).filter((c) => !excluded.includes(c.ref));
  const messages = all.filter((c) => c.origin === "WhatsApp").map(evidence);
  const inputs = all.filter((c) => !c.source?.missing);
  const pending = replaceable(p, messages);
  const remove = replace ? pending.map((e) => e.id) : [];
  const existing = p.inbox.entries.filter((e) => !remove.includes(e.id));
  const unavailable = messages.filter((m) => m.source?.missing).length;
  const selected = results?.filter((c) => !omit.includes(c.ref) && !overlaps(c, existing)) ?? [];
  async function review(remote: boolean) {
    wait(true);
    fail("");
    allow(false);
    change(false);
    skip([]);
    try {
      if (remote) {
        const response = await api<Candidate[]>("analyze", {
          projectId: p.id,
          mode: "triage",
          items: inputs,
          consent: true,
        });
        show(response);
      } else {
        skip(inputs.filter((c) => c.suggestion.kind === "issue").map((c) => c.ref));
        show(inputs);
      }
    } catch (e) {
      fail(explain(e));
    } finally {
      wait(false);
    }
  }
  async function save() {
    wait(true);
    if (
      await send(
        messages.length ? "ai.triage" : "ai.import",
        messages.length ? { items: selected, messages, replace: remove } : { items: selected },
      )
    )
      done();
    wait(false);
  }
  return (
    <div className="stack">
      <p>
        <strong>{messages.length} mensagens</strong> · {messages.filter((m) => m.source?.transcript).length} áudios
        transcritos · {all.length - messages.length} movimentos
      </p>
      {unavailable > 0 && <small>{unavailable} anexos sem texto ou transcrição. Fora da análise.</small>}
      <details>
        <summary>Conferir mensagens e movimentos</summary>
        <div className="ai-preview">
          {sources.map(({ candidate: c, duplicate, notice }) => (
            <label className="ai-check" key={c.ref}>
              <input
                type="checkbox"
                disabled={busy || !!results || (duplicate && c.origin === "Saldo")}
                checked={!excluded.includes(c.ref)}
                onChange={(e) => {
                  allow(false);
                  setExcluded(e.target.checked ? excluded.filter((id) => id !== c.ref) : [...excluded, c.ref]);
                }}
              />
              <span>
                <strong>{c.origin === "WhatsApp" ? c.author : describeSuggestion(p, c.suggestion)}</strong> ·{" "}
                {day(c.day)}
                <small>
                  {c.context} · {notice}
                </small>
                {c.source?.transcript && <Badge tone="info">Transcrição automática</Badge>}
                <span>{c.text}</span>
              </span>
            </label>
          ))}
        </div>
      </details>
      {!results ? (
        <>
          <p>
            As mensagens selecionadas ficam na obra como contexto ao salvar. Só as sugestões escolhidas entram na fila.
            Confira as transcrições, que podem conter erros.
          </p>
          {options.model && (
            <div className="ai-evidence">
              <strong>Analisar a conversa com OpenAI</strong>
              <small>
                A análise agrupa mensagens relacionadas e descarta assuntos sem ação. Envia textos e transcrições,
                datas, respostas, até 80 tarefas, 80 materiais, 80 cotações e códigos de até 80 profissionais, com
                unidades e formas de contratação. Nomes conhecidos são filtrados, mas o texto pode conter dados
                pessoais. Gravações ficam no computador.
              </small>
              {all.length > messages.length && (
                <small>
                  Para conciliar movimentos, seguem sentido, tipo de conta, datas relativas e códigos de valor e
                  contraparte. Os identificadores e descrições do extrato ficam de fora.
                </small>
              )}
              <label className="ai-check">
                <input type="checkbox" checked={consent} disabled={busy} onChange={(e) => allow(e.target.checked)} />
                Autorizo o envio dessa seleção à OpenAI usando a conta conectada.
              </label>
              <button
                type="button"
                className="btn primary"
                disabled={!consent || busy || !inputs.length}
                onClick={() => review(true)}
              >
                {busy ? "Analisando…" : "Analisar com OpenAI"}
              </button>
            </div>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="row">
            <button type="button" className="btn ghost" disabled={busy} onClick={back}>
              Voltar
            </button>
            <button type="button" className="btn" disabled={busy || !all.length} onClick={() => review(false)}>
              Revisar sem IA
            </button>
          </div>
        </>
      ) : (
        <>
          {pending.length > 0 && (
            <label className="ai-check">
              <input type="checkbox" checked={replace} onChange={(e) => change(e.target.checked)} />
              Substituir {pending.length} sugestões pendentes do WhatsApp deste período ao salvar. O histórico será
              preservado.
            </label>
          )}
          {!results.length && <p>Nenhuma ação identificada. Você pode salvar as mensagens apenas como contexto.</p>}
          <div className="ai-preview">
            {results.map((c) => {
              const duplicate = overlaps(c, existing);
              return (
                <div key={c.ref} className="stack">
                  <label className="ai-check">
                    <input
                      type="checkbox"
                      disabled={busy || duplicate}
                      checked={!duplicate && !omit.includes(c.ref)}
                      onChange={(e) => skip(e.target.checked ? omit.filter((id) => id !== c.ref) : [...omit, c.ref])}
                    />
                    <span>
                      <strong>
                        {labels[c.suggestion.kind]} · {describeSuggestion(p, c.suggestion)}
                      </strong>
                      {(c.suggestion.kind === "issue" || c.suggestion.kind === "followup") &&
                        c.suggestion.detail !== c.text && <small>{c.suggestion.detail}</small>}
                      <small>{c.context}</small>
                      {duplicate && <Badge tone="neutral">Já importado</Badge>}
                    </span>
                  </label>
                  {c.origin === "WhatsApp" && (
                    <details>
                      <summary>Ver evidência ({1 + (c.supporting?.length ?? 0)})</summary>
                      {messages
                        .filter((m) => m.ref === c.ref || c.supporting?.includes(m.ref))
                        .map((m) => (
                          <Message key={m.ref} message={m} />
                        ))}
                    </details>
                  )}
                </div>
              );
            })}
          </div>
          <small>
            Salvar mantém {messages.length} mensagens na obra e leva {selected.length} sugestões para revisão. Nenhuma
            ação será confirmada.
          </small>
          <div className="row">
            <button type="button" className="btn ghost" disabled={busy} onClick={() => show(undefined)}>
              Voltar
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={busy || (!selected.length && !messages.length)}
              onClick={save}
            >
              Salvar e revisar ({selected.length})
            </button>
          </div>
        </>
      )}
    </div>
  );
}
