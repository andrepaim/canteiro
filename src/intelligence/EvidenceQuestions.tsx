import { useMemo, useState } from "react";
import { day } from "../domain/common.ts";
import type { ModuleProps } from "../domain/types.ts";
import { Field } from "../ui/common.tsx";
import { api, explain, type Props } from "./fields.tsx";
import type { CitedAnswer } from "./insightRoutes.ts";
import { type RecordSource, relevant } from "./insights.ts";

function Sources({ list, go, pid }: { list: RecordSource[]; go: ModuleProps["go"]; pid: string }) {
  return (
    <div className="stack">
      {list.map((source, i) => (
        <div key={source.title + String(i)} className="ai-evidence">
          <strong>{source.title}</strong>
          <p>{source.text}</p>
          <div className="actions">
            <button type="button" className="text-link" onClick={() => go(source.page)}>
              Ver registros
            </button>
            {source.file && (
              <a
                href={`/api/files/${encodeURIComponent(pid)}/${encodeURIComponent(source.file)}`}
                target="_blank"
                rel="noreferrer"
              >
                Abrir arquivo
              </a>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function NextStep({
  question,
  claim,
  sources,
  today,
  send,
  go,
  model,
}: {
  question: string;
  claim: string;
  sources: RecordSource[];
  today: string;
  send: ModuleProps["send"];
  go: ModuleProps["go"];
  model: boolean;
}) {
  const [title, edit] = useState(("Verificar · " + claim).slice(0, 180));
  const [busy, wait] = useState(false);
  return (
    <details>
      <summary>Preparar providência</summary>
      <div className="stack">
        <Field label="Título para revisão">
          <input value={title} maxLength={180} onChange={(e) => edit(e.target.value)} />
        </Field>
        <button
          type="button"
          className="btn"
          disabled={busy || !title.trim()}
          onClick={async () => {
            wait(true);
            const text = [question, claim, ...sources.map((s) => s.title + " · " + s.text)]
              .filter(Boolean)
              .join("\n")
              .slice(0, 4000);
            const saved = await send("ai.import", {
              items: [
                {
                  origin: model ? "OpenAI" : "Campo",
                  day: today,
                  author: "Assistente",
                  ref: crypto.randomUUID(),
                  text,
                  fileId: sources.find((s) => s.file)?.file,
                  suggestion: {
                    kind: "followup",
                    category: "Providência",
                    title,
                    detail: claim.slice(0, 1000),
                    owner: "",
                    due: "",
                  },
                },
              ],
            });
            if (saved) go("inbox");
            wait(false);
          }}
        >
          Levar para revisão
        </button>
      </div>
    </details>
  );
}

export function EvidenceQuestions({
  question,
  project: p,
  workspace,
  today,
  go,
  send,
  options,
  list,
}: Props & { question: string; list: RecordSource[] }) {
  const hits = useMemo(() => relevant(list, question), [list, question]);
  const [chose, select] = useState<number[]>([]);
  const [consent, allow] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  const [reply, show] = useState<CitedAnswer>();
  const [filter, set] = useState("");
  const result = filter ? relevant(list, filter) : hits;
  const [limit, extend] = useState(12);
  const rows = Array.from(new Set([...chose, ...result, ...list.map((_, i) => i)])).slice(0, limit + chose.length);
  const sources = chose.map((i) => list[i]);
  async function ask() {
    wait(true);
    fail("");
    allow(false);
    try {
      show(
        await api<CitedAnswer>("insights", {
          mode: "ask",
          text: question,
          revision: workspace.revision,
          projectId: p.id,
          selection: chose,
          consent: true,
        }),
      );
    } catch (e) {
      fail(explain(e));
    } finally {
      wait(false);
    }
  }
  return (
    <details className="card">
      <summary>
        {options.model ? "Consultar com OpenAI e conferir fontes" : "Consultar fontes da obra"} · {hits.length}{" "}
        coincidências
      </summary>
      <div className="stack">
        <p>
          Pesquise trechos de conversas, decisões, diário, fichas de arquivos e registros financeiros. Confira as
          transcrições. Os resultados locais mostram registros que contêm termos da busca.
        </p>
        <Field label="Filtrar fontes">
          <input
            type="search"
            value={filter}
            onChange={(e) => {
              set(e.target.value);
              extend(12);
            }}
            placeholder="Fornecedor, tarefa ou material"
          />
        </Field>
        {filter && <small>{result.length} coincidências. As fontes selecionadas permanecem no início.</small>}
        <div className="ai-preview">
          {rows
            .filter((i) => !filter || result.includes(i) || chose.includes(i))
            .map((i) => {
              const r = list[i];
              return (
                <label className="ai-check" key={i}>
                  <input
                    type="checkbox"
                    disabled={busy || (!chose.includes(i) && chose.length >= 20)}
                    checked={chose.includes(i)}
                    onChange={(e) => {
                      show(undefined);
                      allow(false);
                      fail("");
                      select(e.target.checked ? [...chose, i] : chose.filter((n) => n !== i));
                    }}
                  />
                  <span>
                    <strong>{r.title}</strong>
                    <small>{r.text}</small>
                  </span>
                </label>
              );
            })}
          {limit < (filter ? result.length : list.length) && (
            <button type="button" className="text-link" onClick={() => extend(limit + 20)}>
              Mostrar mais fontes
            </button>
          )}
        </div>
        <div className="actions">
          <small>{chose.length} de 20 fontes selecionadas</small>
          <button
            type="button"
            className="text-link"
            disabled={busy}
            onClick={() => {
              select([]);
              show(undefined);
              allow(false);
            }}
          >
            Limpar
          </button>
        </div>
        {options.model && (
          <div className="stack">
            <label className="ai-check">
              <input
                type="checkbox"
                checked={consent}
                disabled={busy || !chose.length || !question.trim()}
                onChange={(e) => allow(e.target.checked)}
              />
              Autorizo enviar a pergunta e os trechos marcados à OpenAI. Podem incluir dados pessoais e financeiros.
              Arquivos e gravações ficam no servidor.
            </label>
            <button
              type="button"
              className="btn primary"
              disabled={!consent || busy || !question.trim() || !chose.length}
              onClick={ask}
            >
              {busy ? "Consultando…" : "Perguntar com fontes"}
            </button>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        {reply ? (
          <div className="stack" aria-live="polite">
            <h3>Leitura da OpenAI · {day(today)}</h3>
            {reply.claims.map((c, i) => {
              const basis = Array.from(new Set(c.refs)).map((n) => sources[n - 1]);
              return (
                <div className="stack" key={c.claim + String(i)}>
                  <p>{c.claim}</p>
                  <details>
                    <summary>Conferir evidências ({basis.length})</summary>
                    <Sources list={basis} go={go} pid={p.id} />
                  </details>
                  <NextStep
                    model={true}
                    claim={c.claim}
                    question={question}
                    sources={basis}
                    today={today}
                    send={send}
                    go={go}
                  />
                </div>
              );
            })}
            {reply.gap && <p>Faltam dados · {reply.gap}</p>}
          </div>
        ) : (
          !!chose.length && (
            <>
              <details>
                <summary>Ver seleção local</summary>
                <Sources list={sources} go={go} pid={p.id} />
              </details>
              <NextStep
                key={chose.join(",")}
                model={false}
                claim={question.trim() || sources[0].text}
                question=""
                sources={sources}
                today={today}
                send={send}
                go={go}
              />
            </>
          )
        )}
      </div>
    </details>
  );
}
