import { useEffect, useState } from "react";
import { brl, day } from "../domain/common.ts";
import type { FileRef, ModuleProps, Suggestion } from "../domain/types.ts";
import { targets } from "../finance/model.ts";
import { api, Currency, explain, type Options } from "../intelligence/fields.tsx";
import { describeSuggestion } from "../intelligence/intake.ts";
import { Badge, Field, Modal } from "../ui/common.tsx";
import type { Extraction } from "./attachments.ts";
import { categories, type Metadata, media, pendingFiles } from "./model.ts";

type Props = ModuleProps & { refresh: () => Promise<void> };
type Draft = {
  token: string;
  ref: string;
  hash: string;
  size: number;
  mime: string;
  duplicate?: string;
  version: number;
  meta: Metadata;
  extraction?: Extraction;
  selected: boolean;
};
export function useFileModel() {
  const [enabled, set] = useState(false);
  useEffect(() => {
    let active = true;
    api<Options>("settings")
      .then((o) => {
        if (active) set(o.model);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  return enabled;
}
function Details({ data: d }: { data: NonNullable<Metadata["details"]> }) {
  return (
    <div className="stack">
      {d.lines.map((l, i) => (
        <small key={l.name + String(i)}>
          {l.name} · {l.quantity ?? "?"} {l.unit} × {l.unitCost === null ? "Preço a conferir" : brl(l.unitCost)}
        </small>
      ))}
      {d.freight !== null && <small>Frete · {brl(d.freight)}</small>}
      {d.validUntil && <small>Validade · {day(d.validUntil)}</small>}
      {d.delivery && <small>Entrega prevista · {day(d.delivery)}</small>}
    </div>
  );
}
export function FileReview({ project: p, workspace: w, refresh, send, model }: Props & { model: boolean }) {
  const [drafts, set] = useState<Draft[]>([]);
  const [busy, wait] = useState("");
  const [error, fail] = useState("");
  const [note, show] = useState("");
  const [ignored, see] = useState(false);
  const [authorized, allow] = useState<string[]>([]);

  const pending = pendingFiles(p);
  const omitted = media(p).filter((m) => p.automation?.dismissedFiles?.includes(m.ref));
  if (!pending.length && !omitted.length) return null;
  const rows = ignored ? omitted : pending;
  const scope = { projectId: p.id, revision: w.revision };
  function patch(d: Draft, fields: Partial<Draft>) {
    set((all) => all.map((x) => (x.token === d.token ? { ...x, ...fields } : x)));
  }
  async function perform(key: string, fn: () => Promise<void>) {
    wait(key);
    fail("");
    show("");
    try {
      await fn();
    } catch (e) {
      fail(explain(e));
    } finally {
      wait("");
    }
  }
  const chosen = drafts.filter((d) => d.selected && pending.some((m) => m.ref === d.ref));
  return (
    <section className="card stack auto-panel">
      <div className="row">
        <h2>Do WhatsApp ({pending.length})</h2>
        {!!omitted.length && (
          <button type="button" className="btn small" onClick={() => see(!ignored)}>
            {ignored ? "Ver pendentes" : "Ignorados (" + omitted.length + ")"}
          </button>
        )}
      </div>
      <small>
        Abra os anexos das conversas selecionadas. A prévia é temporária e expira em dez minutos. Salvar mantém uma
        cópia privada e não altera estoque nem contas.
      </small>
      {rows.map((m) => {
        const d = drafts.find((x) => x.ref === m.ref);
        const url = d ? "/api/ai/attachment/" + p.id + "/" + d.token : "";
        const edit = (change: Partial<Metadata>) => {
          if (d) patch(d, { meta: { ...d.meta, ...change } });
        };
        const repeated = d && drafts.some((x) => x.hash === d.hash && x.ref !== d.ref);
        return (
          <div className="file-preview" key={m.ref}>
            <strong>
              {m.source?.fileName ||
                { audio: "Áudio", document: "Documento", image: "Foto", video: "Vídeo", other: "Anexo" }[
                  m.source?.media ?? "other"
                ]}{" "}
              · {day(m.day)}
            </strong>
            <small>
              {m.author} · {m.context}
            </small>
            {!m.source?.missing && <p>{m.text.slice(0, 350)}</p>}
            <div className="actions">
              {!ignored && (
                <button
                  className="btn small"
                  disabled={!!busy}
                  onClick={() =>
                    perform(m.ref, async () => {
                      const data = await api<Draft>("attachment", { ...scope, ref: m.ref });
                      set((list) => [...list.filter((x) => x.ref !== m.ref), { ...data, selected: true }]);
                    })
                  }
                >
                  {busy === m.ref ? "Baixando…" : d ? "Renovar prévia" : "Abrir prévia"}
                </button>
              )}
              <button
                className="btn small ghost"
                type="button"
                disabled={!!busy}
                onClick={async () => {
                  if (await send("automation.dismiss", { ref: m.ref, undo: ignored })) {
                    set((list) => list.filter((x) => x.ref !== m.ref));
                    see(false);
                  }
                }}
              >
                {ignored ? "Restaurar" : "Ignorar anexo"}
              </button>
            </div>
            {d && !ignored && (
              <>
                {d.mime.startsWith("image/") && (
                  <a target="_blank" rel="noreferrer" href={url}>
                    <img src={url} alt={d.meta.name} />
                  </a>
                )}
                {d.mime.startsWith("audio/") && (
                  <>
                    {
                      // biome-ignore lint/a11y/useMediaCaption: WhatsApp provides no timed captions. Show the full local transcript alongside the recording.
                      <audio aria-label="Gravação original" src={url} controls />
                    }
                    <p>{m.source?.transcript ? m.text : "Sem transcrição disponível."}</p>
                  </>
                )}
                <a target="_blank" rel="noreferrer" href={url}>
                  Abrir original · {Math.ceil(d.size / 1024)} KB
                </a>
                {d.duplicate ? (
                  <Badge tone="info">Já salvo · manter arquivo e associar nova origem a {d.duplicate}</Badge>
                ) : repeated ? (
                  <Badge tone="info">Conteúdo repetido · uma cópia para as origens selecionadas</Badge>
                ) : d.version > 1 ? (
                  <Badge tone="warn">Novo conteúdo · versão {d.version}</Badge>
                ) : null}
                {!d.duplicate && (
                  <>
                    {model && !d.mime.startsWith("audio/") && (
                      <>
                        <label className="auto-check">
                          <input
                            type="checkbox"
                            checked={authorized.includes(d.token)}
                            onChange={(e) =>
                              allow(
                                e.target.checked ? [...authorized, d.token] : authorized.filter((t) => t !== d.token),
                              )
                            }
                          />
                          Autorizo enviar este documento à OpenAI para classificação e leitura de valores.
                        </label>
                        <button
                          disabled={!!busy || !authorized.includes(d.token)}
                          className="btn small"
                          onClick={() =>
                            perform("model", async () => {
                              allow((tokens) => tokens.filter((t) => t !== d.token));
                              const result = await api<Extraction>("extract", {
                                ...scope,
                                token: d.token,
                                consent: true,
                              });
                              const { name, category, description, amount, party, ...details } = result;
                              patch(d, {
                                meta: {
                                  ...d.meta,
                                  name: name.slice(0, 150),
                                  category,
                                  description,
                                  party,
                                  amount,
                                  details,
                                },
                                extraction: result,
                              });
                            })
                          }
                        >
                          Ler com OpenAI
                        </button>
                      </>
                    )}
                    {d.extraction && <Details data={d.extraction} />}
                    <div className="form-grid">
                      <Field label="Nome para salvar">
                        <input maxLength={150} value={d.meta.name} onChange={(e) => edit({ name: e.target.value })} />
                      </Field>
                      <Field label="Categoria">
                        <select
                          value={d.meta.category}
                          onChange={(e) => edit({ category: e.target.value as Metadata["category"] })}
                        >
                          {categories.map((c) => (
                            <option key={c}>{c}</option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Fornecedor ou responsável">
                        <input value={d.meta.party} maxLength={180} onChange={(e) => edit({ party: e.target.value })} />
                      </Field>
                      <Field label="Vincular a">
                        <select value={d.meta.linked ?? ""} onChange={(e) => edit({ linked: e.target.value })}>
                          <option value="">Somente arquivar</option>
                          <optgroup label="Materiais">
                            {p.planning.materials.map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.name}
                              </option>
                            ))}
                          </optgroup>
                          <optgroup label="Tarefas">
                            {p.planning.tasks.map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.name}
                              </option>
                            ))}
                          </optgroup>
                          <optgroup label="Financeiro">
                            {targets(p).map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.name} · {o.party}
                              </option>
                            ))}
                          </optgroup>
                        </select>
                      </Field>
                      <Field label="Descrição">
                        <textarea
                          maxLength={600}
                          value={d.meta.description}
                          onChange={(e) => edit({ description: e.target.value })}
                        />
                      </Field>
                      {d.meta.amount === null ? (
                        <button className="btn small" onClick={() => edit({ amount: 0 })}>
                          Informar valor
                        </button>
                      ) : (
                        <div>
                          <Currency
                            key={d.extraction?.amount}
                            title="Total (R$)"
                            value={d.meta.amount}
                            set={(amount) => edit({ amount })}
                          />
                          <button className="text-link" onClick={() => edit({ amount: null })}>
                            Remover valor
                          </button>
                        </div>
                      )}
                    </div>
                  </>
                )}
                <label className="auto-check">
                  <input
                    type="checkbox"
                    checked={d.selected}
                    onChange={(e) => patch(d, { selected: e.target.checked })}
                  />
                  Incluir na seleção privada
                </label>
              </>
            )}
          </div>
        );
      })}
      {error && <p role="alert">{error}</p>}
      {note && <small role="status">{note}</small>}
      {!ignored && (
        <div>
          <button
            className="btn primary"
            disabled={!!busy || !chosen.length || chosen.some((c) => !c.meta.name.trim())}
            onClick={() =>
              perform("save", async () => {
                await api("file", {
                  ...scope,
                  key: crypto.randomUUID(),
                  items: chosen.map(({ token, meta }) => ({ token, meta })),
                });
                set((list) => list.filter((x) => !chosen.includes(x)));
                await refresh();
                show("Arquivos conferidos.");
              })
            }
          >
            Salvar seleção privada ({chosen.length})
          </button>
        </div>
      )}
    </section>
  );
}

export function FileInfo({ file: f, project: p, today, send, go, model }: Props & { file: FileRef; model: boolean }) {
  const [open, set] = useState(false),
    [busy, wait] = useState(false),
    [consent, allow] = useState(false);
  const [error, fail] = useState("");
  const [proposal, show] = useState<{ evidence: string; proposal: Suggestion }>();
  const a = f.intake;
  const link = [...p.planning.materials, ...p.planning.tasks, ...targets(p)].find((x) => x.id === a?.linked);
  return (
    <>
      {a && (
        <div className="stack auto-panel">
          <small>
            {a.category} · v{a.version} · {a.refs.length} origem(ns) · {a.authors.join(", ")}
          </small>
          {a.party && <strong>{a.party}</strong>}
          {a.amount !== null && <small>{brl(a.amount)}</small>}
          {a.description && <small>{a.description}</small>}
          {link && <small>Vinculado a {link.name}</small>}
          {a.details && (
            <details>
              <summary>Itens do documento ({a.details.lines.length})</summary>
              <Details data={a.details} />
              {a.category === "Cotação" &&
                a.details.lines.map((line, i) => (
                  <QuoteLine
                    key={line.name + String(i)}
                    index={i}
                    file={f}
                    line={line}
                    project={p}
                    send={send}
                    go={go}
                  />
                ))}
            </details>
          )}
        </div>
      )}
      {model && !f.mime.startsWith("audio/") && (
        <button className="btn small" onClick={() => set(true)}>
          Sugerir ação com IA
        </button>
      )}
      {open && (
        <Modal title="Análise de arquivo" close={() => set(false)}>
          <div className="stack">
            <strong>{f.name}</strong>
            {proposal ? (
              <>
                <p>{proposal.evidence}</p>
                <h3>{describeSuggestion(p, proposal.proposal)}</h3>
                <button
                  className="btn primary"
                  disabled={busy || p.inbox.entries.some((e) => e.ref === "file:" + f.id)}
                  onClick={async () => {
                    if (
                      await send("ai.import", {
                        items: [
                          {
                            ref: "file:" + f.id,
                            origin: "OpenAI",
                            fileId: f.id,
                            author: "Arquivo da obra",
                            day: f.day,
                            text: proposal.evidence,
                            suggestion: proposal.proposal,
                          },
                        ],
                      })
                    ) {
                      set(false);
                      go("inbox");
                    }
                  }}
                >
                  Levar para revisão
                </button>
              </>
            ) : (
              <>
                <label className="auto-check">
                  <input type="checkbox" checked={consent} onChange={(e) => allow(e.target.checked)} />
                  Autorizo enviar o arquivo e contexto de tarefas, materiais, cotações e equipe à OpenAI.
                </label>
                <button
                  className="btn"
                  disabled={busy || !consent}
                  onClick={async () => {
                    wait(true);
                    allow(false);
                    fail("");
                    try {
                      show(
                        await api("model", {
                          projectId: p.id,
                          mode: "field",
                          fileId: f.id,
                          text: "Identifique a providência mais relevante documentada. Não presuma recebimento ou pagamento.",
                          day: today,
                          consent: true,
                        }),
                      );
                    } catch (e) {
                      fail(explain(e));
                    } finally {
                      wait(false);
                    }
                  }}
                >
                  {busy ? "Analisando…" : "Analisar arquivo"}
                </button>
              </>
            )}
            {error && <p role="alert">{error}</p>}
          </div>
        </Modal>
      )}
    </>
  );
}

function QuoteLine({
  file: f,
  line,
  project: p,
  send,
  index,
  go,
}: Pick<ModuleProps, "project" | "send" | "go"> & { file: FileRef; index: number; line: Extraction["lines"][number] }) {
  const [id, choose] = useState("");
  const [expected, set] = useState(f.intake?.details?.delivery ?? "");
  const quotes = p.planning.materials
    .filter((m) => !m.order)
    .flatMap((m) =>
      m.quotes.map((q) => ({ m, q, supplier: p.planning.suppliers.find((s) => s.id === q.supplierId)?.name })),
    );
  const match = quotes.find((row) => row.q.id === id);
  const ref = "quote:" + f.id + ":" + index;
  if (!quotes.length || line.unitCost === null) return null;
  if (p.inbox.entries.some((e) => e.ref === ref)) return <small>{line.name} · já encaminhado</small>;
  return (
    <div className="stack">
      <Field label={"Relacionar " + line.name}>
        <select value={id} onChange={(e) => choose(e.target.value)}>
          <option value="">Escolha a cotação solicitada</option>
          {quotes.map(({ m, q, supplier }) => (
            <option value={q.id} key={q.id}>
              {m.name} · {supplier} · {m.unit}
            </option>
          ))}
        </select>
      </Field>
      {match && (
        <>
          <small>
            Preço anterior · {match.q.unitCost === null ? "Sem resposta" : brl(match.q.unitCost)}. Novo ·{" "}
            {brl(line.unitCost)} por {line.unit}. Confira quantidade e frete.
          </small>
          {line.unit.trim().toLowerCase() !== match.m.unit.trim().toLowerCase() ? (
            <p>Unidades diferentes. Confira a conversão manualmente em Materiais.</p>
          ) : (
            <>
              <Field label="Entrega prevista">
                <input type="date" min={match.q.requested} value={expected} onChange={(e) => set(e.target.value)} />
              </Field>
              <button
                className="btn small"
                disabled={!expected || expected < match.q.requested}
                onClick={async () => {
                  if (
                    await send("ai.import", {
                      items: [
                        {
                          ref,
                          origin: "OpenAI",
                          fileId: f.id,
                          author: "Arquivo da obra",
                          day: f.day,
                          text: f.name + " · " + line.name,
                          suggestion: {
                            kind: "quote",
                            materialId: match.m.id,
                            quoteId: match.q.id,
                            unitCost: line.unitCost,
                            expected,
                          },
                        },
                      ],
                    })
                  )
                    go("inbox");
                }}
              >
                Revisar preço na caixa
              </button>
            </>
          )}
        </>
      )}
    </div>
  );
}
