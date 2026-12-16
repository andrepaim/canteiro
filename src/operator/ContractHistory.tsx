import { FileCheck2 } from "lucide-react";
import { useState } from "react";
import { brl, day, money } from "../domain/common.ts";
import type { Page } from "../domain/types.ts";
import { expenses } from "../finance/accounting.ts";
import { extension } from "../finance/contracts.ts";
import { phases } from "../planning/calendar.ts";
import { Field } from "../ui/common.tsx";
import { Citation, phasePrice } from "./ContractEditor.tsx";
import type { ContractsProps } from "./Contracts.tsx";
import type { ContractDraft } from "./contractTypes.ts";

type Agreement = { ack: true; proof: string; signed: string; due: string };
type Props = ContractsProps & {
  draft: ContractDraft;
  accept: (a: Agreement) => void;
  busy: boolean;
  resume: () => void;
  navigate: (to: Page) => void;
};
function Installment({ send, draft, project }: Pick<ContractsProps, "send" | "project"> & { draft: ContractDraft }) {
  const [selected, choose] = useState<NonNullable<ContractDraft["installments"]>[number]>();
  const [saved, set] = useState(false);
  const [warning, fail] = useState("");
  const [busy, saving] = useState(false);
  return (
    <details className="ct-box">
      <summary>Programar parcela</summary>
      <div className="actions">
        {draft.installments
          ?.filter((t) => t.due && !project.finance.milestones.some((m) => m.amount === t.amount && m.due === t.due))
          .map((t) => (
            <button
              className="btn"
              key={t.term}
              disabled={busy}
              onClick={() => {
                set(false);
                choose(t);
              }}
            >
              Usar {t.name} · {brl(t.amount)}
            </button>
          ))}
      </div>
      <form
        key={selected?.term}
        className="grid2"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const data = new FormData(form);
          set(false);
          fail("");
          saving(true);
          try {
            const amount = money(String(data.get("amount")));
            if (await send("finance.milestone", { name: data.get("name"), amount, due: data.get("due") })) {
              set(true);
              form.reset();
              choose(undefined);
            }
          } catch {
            fail("Confira o valor informado.");
          } finally {
            saving(false);
          }
        }}
      >
        <p className="full muted">
          Use apenas valores e vencimentos já definidos. A parcela não registra um recebimento.
        </p>
        <Field label="Parcela">
          <input required maxLength={180} name="name" defaultValue={selected?.name} />
        </Field>
        <Field label="Valor da parcela (R$)">
          <input
            inputMode="decimal"
            required
            name="amount"
            defaultValue={selected ? (selected.amount / 100).toFixed(2).replace(".", ",") : ""}
          />
        </Field>
        <Field label="Vencimento da parcela">
          <input type="date" required name="due" defaultValue={selected?.due} />
        </Field>
        <div className="actions">
          <button className="btn primary" disabled={busy}>
            Confirmar parcela
          </button>
        </div>
        {saved && <p role="status">Parcela programada.</p>}
        {warning && (
          <p role="alert" className="inline-error">
            {warning}
          </p>
        )}
      </form>
    </details>
  );
}

export function ContractHistory({ draft, workspace, today, busy, accept, resume, navigate, send }: Props) {
  const r = draft.receipt;
  if (!r) return null;
  const p = workspace.projects.find((x) => x.id === r.projectId);
  const { data, original } = draft;
  const target = data.project;
  const bill = r.lineIds.length > 0;
  const current = p ? phases(p) : [];
  const costs = p ? expenses(p) : [];
  let n = 0;
  return (
    <>
      <div className="ct-summary">
        <h3>
          <FileCheck2 size={18} />{" "}
          {r.changeId ? "Aditivo em rascunho" : r.accepted ? "Contrato registrado" : "Importação aplicada"}
        </h3>
        <p>
          {target.name} · {target.client} · revisão {r.revision}
        </p>
        <p>
          {day(target.start)} – {day(target.end)} {data.total !== null && ` · ${brl(data.total)}`}
        </p>
        {r.accepted && (
          <p>
            Versão {r.accepted.version} · Assinado em {day(r.accepted.signed)} · {r.accepted.proof}
          </p>
        )}
      </div>
      <div className="actions">
        {r.changeId ? (
          <button className="btn" onClick={() => navigate("changes")}>
            Ver aditivo
          </button>
        ) : (
          <>
            <button className="btn" onClick={() => navigate("plan")}>
              Ver plano
            </button>
            <button className="btn" onClick={() => navigate("schedule")}>
              Ver cronograma
            </button>
            <button className="btn" onClick={() => navigate("budget")}>
              Ver orçamento
            </button>
          </>
        )}
        <a className="btn" href={`/api/files/${r.projectId}/${r.fileId}`} target="_blank" rel="noreferrer">
          PDF original ↗
        </a>
      </div>
      {!r.changeId &&
        data.phases.map((row, i) => {
          if (row.skip) return null;
          const phaseId = r.phaseIds[n++];
          const phase = current.find((x) => x.id === phaseId);
          const source = original.phases[i];
          const price = phasePrice(row);
          const actual = costs.filter((x) => x.phaseId === phaseId).reduce((sum, c) => sum + c.actual, 0);
          const budget =
            p?.finance.lines.filter((l) => l.phaseId === phaseId).reduce((sum, l) => sum + extension(l).price, 0) ?? 0;
          return (
            <div key={phaseId} className="ct-box stack">
              <h3>{row.name}</h3>
              <div className="ct-amounts">
                <div>
                  <small>{r.accepted ? "Preço contratado" : "Preço de venda importado"}</small>
                  <p>
                    {day(row.start)} – {day(row.end)}
                  </p>
                  <strong>{price === null ? "Sem preço" : brl(price)}</strong>
                </div>
                {phase && (
                  <div>
                    <small>Planejado · {phase.name}</small>
                    <p>
                      {day(phase.start)} – {day(phase.end)}
                    </p>
                    <strong>{brl(budget)}</strong>
                  </div>
                )}
                {phase && (
                  <div>
                    <small>Realizado</small>
                    <p>{phase.progress}% concluído</p>
                    <strong>{brl(actual)}</strong>
                    <small>Custo realizado</small>
                  </div>
                )}
              </div>
              {row.ceiling != null && (
                <div className={actual > row.ceiling ? "ct-notice" : "ct-source"}>
                  <strong>Limite de custo privado · {brl(row.ceiling)}</strong>
                  {phase && (
                    <p>
                      {actual > row.ceiling ? "Excesso sobre o limite" : "Saldo do limite"} ·{" "}
                      {brl(Math.abs(row.ceiling - actual))}
                    </p>
                  )}
                </div>
              )}
              {!!row.items?.length && (
                <details>
                  <summary>Composição importada ({row.items.length})</summary>
                  {row.items.map((item) => (
                    <p key={item.name}>
                      {item.name} · Preço {brl(item.price)} · Custo {item.cost === null ? "a informar" : brl(item.cost)}
                    </p>
                  ))}
                </details>
              )}
              {source && <Citation draft={draft} page={source.page} excerpt={source.excerpt} />}
            </div>
          );
        })}
      {data.terms && (
        <div className="ct-box">
          <h3>Condições da importação</h3>
          <p className="ct-terms">{data.terms}</p>
          {draft.installments?.map((item) => (
            <p key={item.term}>
              <strong>
                Previsão · {item.name} · {brl(item.amount)} · {item.due ? day(item.due) : "Data a definir"}
              </strong>
            </p>
          ))}
        </div>
      )}
      {!p ? (
        <p className="muted">Abra a obra para continuar.</p>
      ) : r.accepted ? (
        <Installment send={send} draft={draft} project={p} />
      ) : !bill && !r.changeId ? (
        <div>
          <button className="btn" disabled={busy} onClick={resume}>
            Continuar importação do orçamento
          </button>
        </div>
      ) : (
        bill &&
        !p.finance.proposals.some((q) => q.status === "Aprovada" || q.status === "Aguardando") && (
          <details className="ct-box">
            <summary>Registrar contrato já assinado</summary>
            <form
              className="grid2"
              onSubmit={(e) => {
                e.preventDefault();
                const fields = new FormData(e.currentTarget);
                accept({
                  ack: true,
                  signed: String(fields.get("signed")),
                  due: String(fields.get("due")),
                  proof: String(fields.get("proof")),
                });
              }}
            >
              <p className="full ct-notice">
                Registre somente um acordo assinado fora do Canteiro. O orçamento vira contrato aprovado, com saldo a
                receber. A obra em orçamento passa a “Em andamento”. O cliente com link ativo verá os itens e os valores
                aprovados. O PDF fica privado.
              </p>
              <div className="full">
                <strong>
                  {workspace.business} · {p.name} · {p.client} · {p.address}
                </strong>
                {p.finance.lines.map((line) => (
                  <p key={line.id}>
                    {line.name} · {brl(extension(line).price)}
                  </p>
                ))}
              </div>
              <Field label="Data da assinatura">
                <input name="signed" type="date" required max={today} />
              </Field>
              <Field label="Vencimento do saldo">
                <input name="due" type="date" required />
              </Field>
              <div className="full">
                <Field label="Evidência do aceite">
                  <input name="proof" required maxLength={180} placeholder="Ex. Assinaturas na página 3" />
                </Field>
              </div>
              <label className="full">
                <input required type="checkbox" />
                Conferi as partes, a versão, as assinaturas, os valores e as condições no PDF. Autorizo o registro e a
                atualização da área do cliente.
              </label>
              <div className="full">
                <button disabled={busy} className="btn primary">
                  Confirmar contrato assinado
                </button>
              </div>
            </form>
          </details>
        )
      )}
      <small>
        Aplicado em {new Date(r.now).toLocaleString("pt-BR")} · SHA-256 {draft.hash}
      </small>
    </>
  );
}
