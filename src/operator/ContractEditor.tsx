import { Plus } from "lucide-react";
import { useState } from "react";
import { brl, day, money } from "../domain/common.ts";
import type { Portal } from "../domain/portal.ts";
import type { Project } from "../domain/types.ts";
import { Badge, Field } from "../ui/common.tsx";
import type { ContractData, ContractDraft, ContractRow } from "./contractTypes.ts";

export function Amount({
  label,
  value,
  onChange,
  required = false,
}: {
  label: string;
  value: number | null;
  onChange: (n: number | null) => void;
  required?: boolean;
}) {
  const [text, setText] = useState(() => (value === null ? "" : (value / 100).toFixed(2).replace(".", ",")));
  return (
    <Field label={label}>
      <input
        placeholder="Não informado"
        required={required}
        value={text}
        inputMode="decimal"
        onChange={(e) => {
          const input = e.currentTarget;
          setText(input.value);
          input.setCustomValidity("");
          try {
            onChange(input.value.trim() ? money(input.value) : null);
          } catch {
            input.setCustomValidity("Confira o valor em reais.");
          }
        }}
      />
    </Field>
  );
}

export function Citation({ draft, page, excerpt }: { draft: ContractDraft; page: number; excerpt?: string }) {
  const annex = draft.annexes?.findLast((a) => a.offset < page);
  const number = page - (annex?.offset ?? 0);
  const url = annex ? `/api/files/${draft.projectId}/${annex.fileId}` : `/api/contracts/${draft.id}/pdf`;
  const record = draft.original.pages.find((r) => r.page === page);
  const text = record?.text ?? "";
  const start = excerpt ? text.indexOf(excerpt) : -1;
  return (
    <details className="ct-source">
      <summary>
        {annex ? `${annex.filename} · ` : ""}Página {number} ·{" "}
        {record?.method === "ocr" ? "OCR" : record?.method === "manual" ? "Manual" : "Texto"}
      </summary>
      {excerpt && start < 0 && (
        <p>
          <mark>{excerpt}</mark>
        </p>
      )}
      <pre>
        {start >= 0 && excerpt ? (
          <>
            {text.slice(0, start)}
            <mark>{excerpt}</mark>
            {text.slice(start + excerpt.length)}
          </>
        ) : (
          text
        )}
      </pre>
      <a href={`${url}#page=${number}`} rel="noreferrer" target="_blank">
        Abrir página no PDF ↗
      </a>
    </details>
  );
}

export function phasePrice(row: ContractRow) {
  const items = row.items ?? [];
  return row.price ?? (items.length ? items.reduce((sum, item) => sum + item.price, 0) : null);
}

function Breakdown({ row, patch }: { row: ContractRow; patch: (change: Partial<ContractRow>) => void }) {
  const items = row.items ?? [];
  const [ids, setIds] = useState(() => items.map(() => crypto.randomUUID()));
  const total = items.reduce((sum, i) => sum + i.price, 0);
  const costs = items.every((i) => i.cost !== null) ? items.reduce((sum, i) => sum + (i.cost ?? 0), 0) : null;
  return (
    <details>
      <summary>Composição do preço ({items.length})</summary>
      <div className="stack">
        <p className="muted">
          Os itens detalhados substituem a linha única da etapa no orçamento. Se o preço da etapa estiver em branco, o
          total será calculado pelos itens.
        </p>
        {items.map((item, i) => {
          const change = (part: Partial<typeof item>) =>
            patch({ items: items.map((v, j) => (j === i ? { ...v, ...part } : v)) });
          return (
            <fieldset className="ct-box stack" key={ids[i]}>
              <legend>Item {i + 1}</legend>
              <Field label="Nome do item">
                <input required maxLength={180} value={item.name} onChange={(e) => change({ name: e.target.value })} />
              </Field>
              <div className="grid2">
                <Amount
                  label="Preço do item (R$)"
                  required
                  value={item.price}
                  onChange={(price) => change({ price: price ?? 0 })}
                />
                <Amount label="Custo do item (R$)" value={item.cost} onChange={(cost) => change({ cost })} />
              </div>
              <div>
                <button
                  className="btn ghost"
                  type="button"
                  onClick={() => {
                    setIds(ids.filter((_, n) => n !== i));
                    patch({ items: items.filter((_, n) => n !== i) });
                  }}
                >
                  Remover item {i + 1}
                </button>
              </div>
            </fieldset>
          );
        })}
        <div className="actions">
          <button
            className="btn"
            type="button"
            disabled={items.length >= 100}
            onClick={() => {
              setIds([...ids, crypto.randomUUID()]);
              patch({ items: [...items, { name: "", price: 0, cost: null }] });
            }}
          >
            <Plus />
            Detalhar item
          </button>
          {!!items.length && (
            <p>
              Preço total dos itens · {brl(total)}
              <br />
              <small>Custo dos itens · {costs === null ? "A informar" : brl(costs)}</small>
            </p>
          )}
        </div>
        {!!items.length && row.price !== null && row.price !== total && (
          <p className="ct-notice">Diferença para o preço da etapa · {brl(Math.abs(row.price - total))}</p>
        )}
        {!!items.length && row.cost !== null && row.cost !== costs && (
          <p className="ct-notice">Confira os custos dos itens. O total precisa coincidir com o custo da etapa.</p>
        )}
      </div>
    </details>
  );
}

function Tasks({ row, patch }: { row: ContractRow; patch: (values: Partial<ContractRow>) => void }) {
  const tasks = row.tasks ?? [];
  const [ids, setIds] = useState(() => tasks.map(() => crypto.randomUUID()));
  return (
    <details>
      <summary>Tarefas explícitas ({tasks.length})</summary>
      <div className="stack">
        {tasks.map((t, i) => {
          const edit = (v: Partial<typeof t>) => patch({ tasks: tasks.map((o, n) => (i === n ? { ...o, ...v } : o)) });
          return (
            <div className="ct-box grid2" key={ids[i]}>
              <Field label="Serviço descrito">
                <input required value={t.name} maxLength={180} onChange={(e) => edit({ name: e.target.value })} />
              </Field>
              <Field label="Depende de" hint="Nomes das tarefas anteriores separados por ponto e vírgula.">
                <input
                  value={t.dependencies.join("; ")}
                  onChange={(e) =>
                    edit({
                      dependencies: e.target.value.split(";").map((s) => s.trimStart()),
                    })
                  }
                />
              </Field>
              <Field label="Início da tarefa">
                <input type="date" required value={t.start} onChange={(e) => edit({ start: e.target.value })} />
              </Field>
              <Field label="Fim da tarefa">
                <input type="date" required value={t.end} onChange={(e) => edit({ end: e.target.value })} />
              </Field>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setIds(ids.filter((_, n) => n !== i));
                  patch({ tasks: tasks.filter((_, n) => n !== i) });
                }}
              >
                Remover tarefa
              </button>
            </div>
          );
        })}
        <div>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setIds([...ids, crypto.randomUUID()]);
              patch({ tasks: [...tasks, { name: "", start: row.start, end: row.end, dependencies: [] }] });
            }}
          >
            Incluir tarefa
          </button>
        </div>
      </div>
    </details>
  );
}

export function ContractEditor({
  draft,
  project,
  busy,
  review,
  annex,
}: {
  draft: ContractDraft;
  project?: Project;
  busy: boolean;
  review: (data: ContractData) => void;
  annex: (fileId: string) => void;
}) {
  const [data, set] = useState(draft.data);
  const [ids, setIds] = useState(() => draft.data.phases.map(() => crypto.randomUUID()));
  const [extra, select] = useState("");
  const { original } = draft;
  const pdfs =
    project?.files.filter(
      (f) => f.mime === "application/pdf" && f.id !== draft.fileId && !draft.annexes?.some((a) => a.fileId === f.id),
    ) ?? [];
  const patch = (part: Partial<ContractData>) => set({ ...data, ...part });
  const job = (part: Partial<ContractData["project"]>) => patch({ project: { ...data.project, ...part } });
  const addendum = data.amendment;
  const approved = project?.finance.proposals.some((q) => q.status === "Aprovada");
  const origins = {
    start: "Início",
    end: "Término",
    client: "Cliente",
    address: "Endereço",
    total: "Preço total",
    price: "Preço de venda",
    task: "Tarefa",
    item: "Item do orçamento",
    ceiling: "Limite de custo",
  };
  const selected = data.phases.filter((row) => !row.skip);
  const sum = selected.reduce((sum, row) => sum + (phasePrice(row) ?? 0), 0);
  const delta = data.total === null ? null : data.total - sum;
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        review({
          ...data,
          phases: data.phases.map((row) => ({
            ...row,
            tasks: row.tasks?.map((t) => ({
              ...t,
              dependencies: t.dependencies.map((value) => value.trim()).filter(Boolean),
            })),
          })),
        });
      }}
    >
      <div className="row">
        <Badge tone="info">Rascunho privado · v{draft.version}</Badge>
        <small>
          Salve com “Conferir alterações” antes de sair. Disponível até{" "}
          {new Date(draft.expires).toLocaleDateString("pt-BR")}.
        </small>
      </div>
      {original.warnings.length > 0 && (
        <div className="ct-notice">
          {original.warnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
        </div>
      )}
      <details className="ct-box">
        <summary>
          Origem dos dados · {original.pages.length} de {original.pageCount} páginas
        </summary>
        <div className="stack">
          {original.fields?.map((f) => (
            <div key={f.field + f.page + f.excerpt}>
              <small>{origins[f.field]}</small>
              <Citation draft={draft} page={f.page} excerpt={f.excerpt} />
            </div>
          ))}
          {original.pages.map((p) => (
            <Citation key={p.page} draft={draft} page={p.page} />
          ))}
          {pdfs.length > 0 && (
            <>
              <Field label="Anexo deste contrato" hint="Inclua os anexos antes de editar o rascunho.">
                <select value={extra} onChange={(e) => select(e.target.value)}>
                  <option value="">Selecione outro PDF da obra</option>
                  {pdfs.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </Field>
              <button
                type="button"
                className="btn"
                disabled={!extra || busy || data !== draft.data}
                onClick={() => annex(extra)}
              >
                Ler anexo
              </button>
            </>
          )}
        </div>
      </details>
      <fieldset className="ct-box grid2">
        <legend>Destino e vigência</legend>
        <Field label="Nome da obra">
          <input
            required
            maxLength={180}
            readOnly={!!project}
            value={data.project.name}
            onChange={(e) => job({ name: e.target.value })}
          />
        </Field>
        <Field label="Cliente" hint={project ? `Na obra · ${project.client}` : undefined}>
          <input
            required
            maxLength={180}
            value={data.project.client}
            onChange={(e) => job({ client: e.target.value })}
          />
        </Field>
        <div className="full">
          <Field label="Endereço" hint={project ? `Na obra · ${project.address || "sem endereço"}` : undefined}>
            <input value={data.project.address} maxLength={350} onChange={(e) => job({ address: e.target.value })} />
          </Field>
        </div>
        <Field label="Início contratual" hint={project ? `Atual · ${day(project.start)}` : undefined}>
          <input type="date" required value={data.project.start} onChange={(e) => job({ start: e.target.value })} />
        </Field>
        <Field label="Término contratual" hint={project ? `Atual · ${day(project.end)}` : undefined}>
          <input type="date" required value={data.project.end} onChange={(e) => job({ end: e.target.value })} />
        </Field>
        {project && !addendum && (
          <label className="full">
            <input
              type="checkbox"
              checked={data.updateDates}
              onChange={(e) => patch({ updateDates: e.target.checked })}
            />
            Atualizar as datas da obra
          </label>
        )}
      </fieldset>
      {approved && (
        <label>
          <input
            type="checkbox"
            checked={!!addendum}
            onChange={(e) =>
              patch({
                amendment: e.target.checked ? { title: "", price: 0, cost: 0, days: 0 } : undefined,
                budget: false,
                updateDates: false,
              })
            }
          />
          Preparar aditivo em vez de alterar o plano
        </label>
      )}
      {addendum ? (
        <div className="ct-box grid2">
          <Field label="Descrição do aditivo">
            <input
              required
              maxLength={180}
              value={addendum.title}
              onChange={(e) => patch({ amendment: { ...addendum, title: e.target.value } })}
            />
          </Field>
          <Field label="Dias adicionais">
            <input
              type="number"
              value={addendum.days}
              min={0}
              max={3650}
              required
              onChange={(e) => patch({ amendment: { ...addendum, days: Number(e.target.value) } })}
            />
          </Field>
          <Amount
            required
            label="Preço adicional (R$)"
            value={addendum.price}
            onChange={(price) => patch({ amendment: { ...addendum, price: price ?? 0 } })}
          />
          <Amount
            required
            label="Custo adicional (R$)"
            value={addendum.cost}
            onChange={(cost) => patch({ amendment: { ...addendum, cost: cost ?? 0 } })}
          />
          <p className="full muted">Somente rascunho. O contrato e o prazo permanecem inalterados até a aprovação.</p>
        </div>
      ) : (
        <>
          <div>
            <h3>Etapas e valores</h3>
            {!approved && (
              <label>
                <input type="checkbox" checked={data.budget} onChange={(e) => patch({ budget: e.target.checked })} />
                Incluir orçamento em rascunho
              </label>
            )}
          </div>
          {data.phases.map((row, i) => {
            const src = original.phases[i];
            const update = (part: Partial<ContractRow>) =>
              patch({ phases: data.phases.map((p, n) => (n === i ? { ...p, ...part } : p)) });
            const changed =
              src &&
              (row.name !== src.name ||
                row.start !== src.start ||
                row.end !== src.end ||
                row.price !== src.price ||
                (row.ceiling ?? null) !== (src.ceiling ?? null) ||
                JSON.stringify(row.items ?? []) !== JSON.stringify(src.items ?? []) ||
                JSON.stringify(row.tasks ?? []) !== JSON.stringify(src.tasks ?? []) ||
                row.cost !== null);
            return (
              <section className="ct-box stack" key={ids[i]}>
                <div className="row">
                  <div className="actions">
                    <span className="ct-step">{i + 1}</span>
                    <Badge tone={changed ? "warn" : "neutral"}>
                      {!src ? "Manual" : changed ? "Com correções" : "Extraído"}
                    </Badge>
                  </div>
                  <label>
                    <input type="checkbox" checked={!row.skip} onChange={(e) => update({ skip: !e.target.checked })} />
                    Incluir etapa {i + 1}
                  </label>
                </div>
                {src && <Citation draft={draft} page={src.page} excerpt={src.excerpt} />}
                {row.skip ? (
                  <p className="muted">{row.name || "Etapa fora da importação"}</p>
                ) : (
                  <>
                    <Field label={`Etapa ${i + 1}`}>
                      <input
                        required
                        value={row.name}
                        maxLength={180}
                        onChange={(e) => update({ name: e.target.value })}
                      />
                    </Field>
                    {!!project?.planning.phases.length && (
                      <Field label="Vínculo com o plano atual">
                        <select value={row.phaseId} onChange={(e) => update({ phaseId: e.target.value })}>
                          <option value="">Criar etapa</option>
                          {project.planning.phases.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} · {day(p.start)} – {day(p.end)}
                            </option>
                          ))}
                        </select>
                      </Field>
                    )}
                    <div className="ct-amounts">
                      <Field label="Início da etapa">
                        <input
                          type="date"
                          required
                          value={row.start}
                          onChange={(e) => update({ start: e.target.value })}
                        />
                      </Field>
                      <Field label="Fim da etapa">
                        <input type="date" required value={row.end} onChange={(e) => update({ end: e.target.value })} />
                      </Field>
                      <Amount label="Preço de venda (R$)" value={row.price} onChange={(price) => update({ price })} />
                      <Amount label="Custo interno (R$)" value={row.cost} onChange={(cost) => update({ cost })} />
                    </div>
                    <div className="ct-amounts">
                      <Amount
                        label="Limite de custo (R$)"
                        value={row.ceiling ?? null}
                        onChange={(ceiling) => update({ ceiling })}
                      />
                      <p className="muted">
                        Referência privada para comparar os custos realizados. O limite não altera o preço de venda nem
                        gera despesas.
                      </p>
                    </div>
                    {(data.budget || !!row.items?.length) && <Breakdown row={row} patch={update} />}
                    <Tasks row={row} patch={update} />
                  </>
                )}
              </section>
            );
          })}
          <div>
            <button
              type="button"
              className="btn"
              disabled={ids.length >= 100}
              onClick={() => {
                setIds([...ids, crypto.randomUUID()]);
                patch({
                  phases: [
                    ...data.phases,
                    { name: "", phaseId: "", skip: false, start: "", end: "", price: null, cost: null },
                  ],
                });
              }}
            >
              <Plus />
              Incluir outra etapa
            </button>
          </div>
          <div className="ct-box ct-amounts">
            <Amount label="Total do contrato (R$)" value={data.total} onChange={(total) => patch({ total })} />
            <div>
              <small>Soma dos preços informados</small>
              <strong>{brl(sum)}</strong>
            </div>
            <div>
              <small>Diferença</small>
              <strong>{delta === null ? "A conferir" : brl(delta)}</strong>
            </div>
          </div>
          <small>Deixe em branco os custos ainda desconhecidos. Zero significa custo confirmado de R$ 0,00.</small>
        </>
      )}
      <Field label="Condições de pagamento e demais cláusulas">
        <textarea value={data.terms} maxLength={2000} onChange={(e) => patch({ terms: e.target.value })} />
      </Field>
      {!!original.terms.length && (
        <details>
          <summary>Condições extraídas</summary>
          {original.terms.map((term) => (
            <p key={term.page + term.text}>
              P. {term.page} · {term.text}
            </p>
          ))}
        </details>
      )}
      <div className="actions ct-footer">
        <button className="btn primary" disabled={busy}>
          Conferir alterações
        </button>
      </div>
    </form>
  );
}

function ClientView({ view }: { view: Portal | null }) {
  if (!view) return <p className="muted">Sem obra</p>;
  return (
    <div>
      <p>
        {view.name} · {view.status}
      </p>
      <p>
        {day(view.start)} – {day(view.end)} · {view.progress}%
      </p>
      {view.phases.map((phase) => (
        <p key={phase.name + phase.start + phase.end}>
          {phase.name} · {day(phase.start)} – {day(phase.end)} · {phase.progress}%
        </p>
      ))}
      <p>Proposta pendente · {view.finance.proposal ? `v${view.finance.proposal.version}` : "Nenhuma"}</p>
      <p>Arquivos · {view.files.map((f) => f.name).join(", ") || "Nenhum"}</p>
    </div>
  );
}

export function ContractPreviewPanel({
  draft,
  busy,
  edit,
  apply,
}: {
  draft: ContractDraft;
  busy: boolean;
  edit: () => void;
  apply: (ack: boolean) => void;
}) {
  const preview = draft.preview;
  const [ack, setAck] = useState(false);
  const [visible, allow] = useState(false);
  if (!preview) return null;
  return (
    <div className="stack">
      <div className="ct-summary">
        <h3>{draft.data.project.name}</h3>
        <p>
          {draft.data.project.client} · {day(draft.data.project.start)} – {day(draft.data.project.end)}
        </p>
        <strong>
          {draft.data.amendment
            ? `Aditivo · ${brl(draft.data.amendment.price)}`
            : draft.data.budget
              ? `Orçamento após a importação · ${brl(preview.price)}`
              : "Somente planejamento"}
        </strong>
      </div>
      {draft.installments?.map((item) => (
        <p key={item.term}>
          Previsão · {item.name} · {brl(item.amount)} · {item.due ? day(item.due) : "Data a definir"}
        </p>
      ))}
      {preview.effects.map((effect) => (
        <p key={effect}>{effect}</p>
      ))}
      {preview.errors.map((reason) => (
        <p className="inline-error" role="alert" key={reason}>
          {reason}
        </p>
      ))}
      {preview.warnings.map((warning) => (
        <p key={warning} className="ct-notice">
          {warning}
        </p>
      ))}
      <details className="ct-box" open={preview.visible}>
        <summary>Área do cliente · antes e depois</summary>
        <div className="grid2">
          <div>
            <h3>Atual</h3>
            <ClientView view={preview.before} />
          </div>
          <div>
            <h3>Após aplicar</h3>
            <ClientView view={preview.after} />
          </div>
        </div>
      </details>
      {preview.visible && (
        <label>
          <input type="checkbox" checked={visible} onChange={(e) => allow(e.target.checked)} />
          Autorizo a alteração das informações visíveis ao cliente pelo link ativo.
        </label>
      )}
      {!preview.errors.length && (
        <label>
          <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
          Conferi a obra, os avisos, as datas e os valores no documento original.
        </label>
      )}
      <div className="actions ct-footer">
        <button className="btn" disabled={busy} onClick={edit}>
          Corrigir rascunho
        </button>
        <button
          className="btn primary"
          disabled={busy || !ack || !!preview.errors.length || (preview.visible && !visible)}
          onClick={() => apply(ack)}
        >
          Aplicar alterações
        </button>
      </div>
    </div>
  );
}
