import { FileText, Pencil, Plus, Printer, Trash2 } from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";
import { brl, day } from "../domain/common.ts";
import type { ModuleProps } from "../domain/types.ts";
import { CostReview } from "../intelligence/CostReview.tsx";
import { costs, phases } from "../planning/model.ts";
import { Badge, Empty, Field, Modal } from "../ui/common.tsx";
import { expenses, summary } from "./accounting.ts";
import {
  baseline,
  extension,
  type Line,
  modes,
  type Proposal,
  quoteHeader,
  quoteTotals,
  scope,
  total,
} from "./contracts.ts";
import { Cash, decimal, Form, type FormProps, Phase, Proof, pct, readMoney, Stat } from "./Shared.tsx";

type Edit =
  | { mode: "edit" | "remove"; line?: Line }
  | { mode: "import" | "propose" }
  | { mode: "approve" | "reject" | "preview"; proposal: Proposal };
function Editor({ project: p, close, send, line }: FormProps & { line?: Line }) {
  const [mode, setMode] = useState<string>(line?.mode ?? "fixed");
  return (
    <Form
      title={line ? "Editar item" : "Novo item"}
      close={close}
      send={send}
      action={(r) => [
        line ? "line.edit" : "line.add",
        {
          id: line?.id,
          name: r("name"),
          mode,
          phaseId: r("phaseId"),
          costId: line?.costId,
          unit: r("unit"),
          quantity: decimal(r("quantity")),
          unitCost: readMoney(r("cost")),
          costUnknown: line?.costUnknown && !r("cost").trim() ? true : undefined,
          unitPrice: readMoney(r("price")),
          rate: readMoney(r("rate")),
          source: r("source"),
        },
      ]}
    >
      <div className="full">
        <Field label="Descrição para a proposta">
          <input required maxLength={180} name="name" defaultValue={line?.name} />
        </Field>
      </div>
      <Field label="Forma de cobrança">
        <select value={mode} onChange={(e) => setMode(e.target.value)}>
          {Object.entries(modes).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </Field>
      <Phase p={p} id={line?.phaseId} />
      <Field label="Quantidade">
        <input inputMode="decimal" name="quantity" defaultValue={line?.quantity ?? 1} required />
      </Field>
      <Field label="Unidade">
        <input
          key={mode}
          name="unit"
          maxLength={50}
          defaultValue={line?.unit ?? (mode === "daily" ? "dia" : mode === "unit" ? "m²" : "serviço")}
          required
        />
      </Field>
      <Cash
        label="Custo unitário (R$)"
        name="cost"
        required={!line?.costUnknown || mode !== "fixed"}
        value={line?.costUnknown ? undefined : line?.unitCost}
      />
      {mode !== "pass" && (
        <Cash
          label={mode === "admin" ? "Base por unidade (R$)" : "Preço unitário (R$)"}
          name="price"
          value={line?.unitPrice}
        />
      )}
      {mode === "admin" && (
        <Field label="Taxa de administração (%)" hint="A taxa sobre a base determina o preço.">
          <input inputMode="decimal" name="rate" defaultValue={line?.rate ? line.rate / 100 : 15} required />
        </Field>
      )}
      {mode === "pass" && (
        <p className="muted">
          O reembolso fica fora do contrato. Registre a despesa reembolsável no financeiro para cobrar após o pagamento.
        </p>
      )}
      <div className="full">
        <Field label="Origem e premissas internas">
          <textarea
            name="source"
            maxLength={2000}
            defaultValue={line?.source}
            placeholder="Ex. Cotação do fornecedor, com frete"
          />
        </Field>
      </div>
    </Form>
  );
}

function Preview({ proposal: q, close }: FormProps & { proposal: Proposal }) {
  const p = q.header;
  const documentContent = (
    <article className="fin-document">
      <h3>{p.business}</h3>
      <p>
        Proposta comercial · {q.version ? `Versão ${q.version}` : "Rascunho"} · {day(q.created.slice(0, 10))}
      </p>
      <h2>{p.name}</h2>
      <p>
        {p.client} · {p.address}
      </p>
      <p>
        {day(p.start)} a {day(p.end)}
      </p>
      <table>
        <thead>
          <tr>
            <th>Serviço ou material</th>
            <th>Quantidade</th>
            <th>Preço total</th>
          </tr>
        </thead>
        <tbody>
          {q.lines
            .filter((l) => l.mode !== "pass")
            .map((l) => (
              <tr key={l.id}>
                <td>{l.name}</td>
                <td>
                  {l.quantity.toLocaleString("pt-BR")} {l.unit}
                </td>
                <td>{brl(extension(l).price)}</td>
              </tr>
            ))}
        </tbody>
        <tfoot>
          <tr>
            <th colSpan={2}>Total da proposta</th>
            <th>{brl(quoteTotals(q.lines).price)}</th>
          </tr>
        </tfoot>
      </table>
      {q.lines.some((l) => l.mode === "pass") && (
        <p>
          Reembolso à parte, mediante comprovante ·{" "}
          {q.lines
            .filter((l) => l.mode === "pass")
            .map((l) => l.name)
            .join(", ")}
          .
        </p>
      )}
      <p>Vencimento do saldo em {day(q.due)}.</p>
      {q.external && <p>Contrato externo assinado em {day(q.external.signed)}.</p>}
      <p className="fin-terms">{q.terms}</p>
      <div className="fin-sign">
        <span>{p.client}</span>
        <span>{p.business}</span>
      </div>
    </article>
  );
  return (
    <Modal title="Proposta do cliente" close={close}>
      {documentContent}
      <button className="btn primary" onClick={() => window.print()}>
        <Printer />
        Imprimir ou salvar PDF
      </button>
      {createPortal(<div className="fin-print">{documentContent}</div>, document.body)}
    </Modal>
  );
}

function Control({ project: p }: ModuleProps) {
  const s = summary(p);
  const current = scope(p);
  const costs = expenses(p).filter((c) => !c.reimbursable);
  const rows = [...phases(p), { id: "", name: "Geral" }]
    .map((t) => {
      const local = costs.filter((c) => c.phaseId === t.id);
      const {
        cost: estimate,
        price,
        margin,
        costUnknown,
      } = quoteTotals(current.lines.filter((l) => l.phaseId === t.id));
      return {
        id: t.id,
        name: t.name,
        ceiling: p.finance.costCeilings?.find((c) => c.phaseId === t.id)?.limit,
        estimate,
        price,
        margin,
        costUnknown,
        committed: total(local.map((c) => Math.max(c.committed, c.actual))),
        actual: total(local.map((c) => c.actual)),
      };
    })
    .filter((t) => t.price || t.estimate || t.committed || t.actual || t.ceiling !== undefined);
  return (
    <section className="card stack">
      <div>
        <h2>Controle de custos</h2>
        <p>Materiais e equipe entram uma vez pelo planejamento. Reembolsos ficam separados.</p>
      </div>
      <div className="fin-metrics">
        <div>
          <small>Orçado com adicionais</small>
          <strong>{s.costUnknown ? "Incompleto" : brl(s.estimated)}</strong>
        </div>
        <div>
          <small>Comprometido</small>
          <strong>{brl(s.committed)}</strong>
        </div>
        <div>
          <small>Realizado</small>
          <strong>{brl(s.actual)}</strong>
        </div>
        <div>
          <small>Previsão final</small>
          <strong className={s.forecastCost > s.estimated ? "negative" : ""}>
            {s.costUnknown ? "A conferir" : brl(s.forecastCost)}
          </strong>
        </div>
      </div>
      {!!rows.length && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Etapa</th>
                <th>Preço de venda</th>
                <th>Custo orçado</th>
                <th>Margem orçada</th>
                <th>Comprometido</th>
                <th>Realizado</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    {r.name}
                    {r.ceiling !== undefined && (
                      <div>
                        <small className={r.committed > r.ceiling ? "negative" : ""}>
                          Limite interno · {brl(r.ceiling)}
                          {r.committed > r.ceiling && ` · excedido em ${brl(r.committed - r.ceiling)}`}
                        </small>
                      </div>
                    )}
                  </td>
                  <td data-label="Preço de venda">{brl(r.price)}</td>
                  <td data-label="Custo orçado">{r.costUnknown ? "Incompleto" : brl(r.estimate)}</td>
                  <td data-label="Margem orçada" className={r.margin < 0 ? "negative" : ""}>
                    {r.price && !r.costUnknown ? pct(r.margin) : "—"}
                  </td>
                  <td data-label="Comprometido" className={r.committed > r.estimate ? "negative" : ""}>
                    {brl(r.committed)}
                  </td>
                  <td data-label="Realizado">{brl(r.actual)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <small className="muted">
        Adicionais aprovados entram no total da obra, sem distribuição por etapa. Previsão de desembolso próprio
        restante {s.costUnknown ? "indisponível enquanto houver custos em aberto" : "de " + brl(s.remaining)}.
      </small>
    </section>
  );
}

export function Budget(props: ModuleProps) {
  const { project: p, today, send, go } = props;
  const [edit, setEdit] = useState<Edit>();
  const close = () => setEdit(undefined);
  const base = baseline(p);
  const lines = base?.lines ?? p.finance.lines;
  const quote = quoteTotals(lines);
  const pending = p.finance.proposals.find((q) => q.status === "Aguardando");
  const current = scope(p);
  const s = summary(p);
  const preview = base ??
    pending ?? {
      header: quoteHeader(p, props.workspace.business),
      version: 0,
      terms: "",
      due: p.end,
      lines,
      created: today,
      status: "Rascunho" as const,
    };
  const missing = costs(p).filter((c) => !lines.some((l) => l.costId === c.id)).length;
  const phaseNames = new Map(phases(p).map((t) => [t.id, t.name]));
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Orçamento</h1>
          <p>
            {base
              ? "Proposta aprovada e desempenho da obra."
              : "Monte os preços e confira a proposta antes de publicar."}
          </p>
        </div>
        <div className="actions">
          {!!lines.length && (
            <button className="btn" onClick={() => setEdit({ mode: "preview", proposal: preview })}>
              <FileText />
              Ver proposta
            </button>
          )}
          {base ? (
            <button className="btn primary" onClick={() => go("changes")}>
              Alterações de escopo
            </button>
          ) : (
            <button className="btn primary" onClick={() => setEdit({ mode: "edit" })}>
              <Plus />
              Novo item
            </button>
          )}
        </div>
      </div>
      <div className="grid4">
        <Stat
          label={base ? "Contrato atual" : "Preço proposto"}
          value={base ? current.price : quote.price}
          hint={base ? `Original de ${brl(quote.price)}` : "Aguardando aprovação"}
        />
        <Stat label="Custo orçado" value={current.costUnknown ? "Incompleto" : current.cost} hint="Sem reembolsos" />
        <Stat
          label="Resultado previsto"
          value={current.costUnknown ? "—" : base ? current.price - s.forecastCost : quote.price - quote.cost}
          hint={base ? "Sobre o custo final previsto" : "Sobre o custo orçado"}
        />
        <Stat
          label="Margem prevista"
          value={current.costUnknown ? "—" : pct(base ? s.margin : quote.margin)}
          tone={(base ? s.margin : quote.margin) < 0 ? "negative" : "positive"}
          hint={`Reembolsos à parte · ${brl(quote.pass)}`}
        />
      </div>
      {current.costUnknown && (
        <p className="card">
          O contrato não informa todos os custos internos.{" "}
          {base
            ? "A margem permanece indisponível. Acompanhe os custos realizados por etapa."
            : "Preencha os valores em aberto para calcular a margem."}
        </p>
      )}
      <CostReview {...props} />
      {pending && (
        <div className="card row">
          <div>
            <Badge tone="warn">Versão {pending.version} em análise</Badge>
            <p>Editar itens retira esta proposta do portal.</p>
          </div>
          <div className="actions">
            <button className="btn" onClick={() => setEdit({ mode: "reject", proposal: pending })}>
              Registrar recusa
            </button>
            <button className="btn primary" onClick={() => setEdit({ mode: "approve", proposal: pending })}>
              Registrar aprovação
            </button>
          </div>
        </div>
      )}
      <section className="card stack">
        <div className="row">
          <div>
            <h2>{base ? "Orçamento original" : "Composição de preços"}</h2>
            <p>{base ? `Versão ${base.version} · ${base.decision?.proof}` : "Custos e premissas ficam privados."}</p>
          </div>
          {!base && (
            <div className="actions">
              {!!missing && (
                <button className="btn" onClick={() => setEdit({ mode: "import" })}>
                  Trazer do planejamento ({missing})
                </button>
              )}
              {!pending && !!lines.length && (
                <button className="btn primary" onClick={() => setEdit({ mode: "propose" })}>
                  Publicar proposta
                </button>
              )}
            </div>
          )}
        </div>
        {!lines.length ? (
          <Empty title="Nenhum item no orçamento" detail="Inclua um item ou use materiais e equipe do planejamento." />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Quantidade</th>
                  <th>Custo unit.</th>
                  <th>Custo total</th>
                  <th>Preço total</th>
                  <th>Margem</th>
                  {!base && <th>Ações</th>}
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => {
                  const v = extension(l);
                  const describe = [phaseNames.get(l.phaseId), modes[l.mode]].filter(Boolean).join(" · ");
                  return (
                    <tr key={l.id}>
                      <td>
                        <strong>{l.name}</strong>
                        <small>{describe}</small>
                        <details>
                          <summary>Premissas</summary>
                          <p>
                            {l.mode === "admin"
                              ? `Taxa de ${pct(l.rate / 100)} sobre ${brl(l.unitPrice)}`
                              : l.mode === "pass"
                                ? "Cobrança a custo"
                                : `Preço unitário de ${brl(l.unitPrice)}`}
                          </p>
                          <p>{l.source || "Informado manualmente"}</p>
                        </details>
                      </td>
                      <td data-label="Quantidade">
                        {l.quantity.toLocaleString("pt-BR")} {l.unit}
                      </td>
                      <td data-label="Custo unit.">{l.costUnknown ? "A informar" : brl(l.unitCost)}</td>
                      <td data-label="Custo total">{l.costUnknown ? "—" : brl(v.cost)}</td>
                      <td data-label="Preço total">{l.mode === "pass" ? "À parte" : brl(v.price)}</td>
                      <td data-label="Margem" className={v.price < v.cost && l.mode !== "pass" ? "negative" : ""}>
                        {v.price && !l.costUnknown ? pct(((v.price - v.cost) * 100) / v.price) : "—"}
                      </td>
                      {!base && (
                        <td>
                          <div className="actions">
                            <button
                              className="btn small"
                              aria-label={`Editar ${l.name}`}
                              onClick={() => setEdit({ mode: "edit", line: l })}
                            >
                              <Pencil />
                            </button>
                            <button
                              className="btn small"
                              aria-label={`Excluir ${l.name}`}
                              onClick={() => setEdit({ mode: "remove", line: l })}
                            >
                              <Trash2 />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <Control {...props} />
      {!!p.finance.proposals.length && (
        <section className="card">
          <h2>Versões da proposta</h2>
          {[...p.finance.proposals].reverse().map((q) => (
            <div className="list-row" key={q.version}>
              <div>
                Versão {q.version} · {q.status}
                <p>
                  {day(q.created.slice(0, 10))} · {brl(quoteTotals(q.lines).price)}{" "}
                  {q.decision && ` · ${q.decision.proof}`}
                </p>
              </div>
              <button className="btn small" onClick={() => setEdit({ mode: "preview", proposal: q })}>
                Visualizar
              </button>
            </div>
          ))}
        </section>
      )}
      {edit?.mode === "preview" && <Preview {...props} close={close} proposal={edit.proposal} />}
      {edit?.mode === "edit" && <Editor {...props} close={close} line={edit.line} />}
      {edit?.mode === "remove" && (
        <Form
          title="Excluir item"
          submit="Excluir"
          close={close}
          send={send}
          action={() => ["line.remove", { id: edit.line?.id }]}
        >
          <p className="full">Remover {edit.line?.name} do orçamento?</p>
        </Form>
      )}
      {edit?.mode === "import" && (
        <Form
          title="Trazer custos do planejamento"
          submit="Adicionar itens"
          close={close}
          send={send}
          action={(r) => [
            "import",
            { markup: Number(r("markup")), source: `Planejamento · acréscimo de ${r("markup")}%` },
          ]}
        >
          <p className="full">
            Inclua {missing} itens ainda sem vínculo. Revise os preços calculados antes de publicar.
          </p>
          <Field label="Acréscimo sobre o custo (%)">
            <input type="number" min="0" max="500" name="markup" defaultValue={30} required />
          </Field>
        </Form>
      )}
      {edit?.mode === "propose" && (
        <Form
          title="Publicar proposta"
          submit="Publicar"
          close={close}
          send={send}
          action={(r) => ["propose", { terms: r("terms"), due: r("due") }]}
        >
          <div className="full">
            <p>O cliente poderá decidir sobre o valor de {brl(quote.price)} no portal.</p>
          </div>
          <Field label="Vencimento do saldo">
            <input type="date" name="due" defaultValue={p.draftProposal?.due ?? p.end} required />
          </Field>
          <div className="full">
            <Field label="Condições para o cliente">
              <textarea
                name="terms"
                maxLength={2000}
                defaultValue={p.draftProposal?.terms ?? p.finance.proposals.at(-1)?.terms}
                placeholder="Prazo, medições e exclusões"
              />
            </Field>
          </div>
        </Form>
      )}
      {(edit?.mode === "approve" || edit?.mode === "reject") && (
        <Form
          title={edit.mode === "approve" ? "Registrar aprovação" : "Registrar recusa"}
          close={close}
          send={send}
          submit="Confirmar decisão"
          action={(r) => [edit.mode, { version: edit.proposal.version, evidence: r("evidence") }]}
        >
          <p className="full">
            Versão {edit.proposal.version} · {brl(quote.price)}. Após a aprovação, somente alterações de escopo poderão
            mudar o contrato.
          </p>
          <Proof />
        </Form>
      )}
    </>
  );
}
