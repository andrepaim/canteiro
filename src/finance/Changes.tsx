import { Plus } from "lucide-react";
import { useState } from "react";
import { brl, day } from "../domain/common.ts";
import type { ModuleProps, Project } from "../domain/types.ts";
import { Badge, Empty, Field } from "../ui/common.tsx";
import { baseline, type Change, quoteTotals, scope } from "./contracts.ts";
import { changeImpact } from "./insights.ts";
import { Attachment, Cash, Evidence, Form, Proof, readMoney, Stat } from "./Shared.tsx";

function Impact({ project: p, change: c }: { project: Project; change: Change }) {
  const { currentPrice, proposedPrice, proposedEnd, lines, previous, questions } = changeImpact(p, c);
  return (
    <div className="fin-hint stack">
      <div>
        <h3>Se a versão {c.version} for aprovada</h3>
        <p>
          Contrato de {brl(currentPrice)} para {brl(proposedPrice)} · término de {day(p.end)} para {day(proposedEnd)}.
        </p>
        <small>O cronograma das tarefas continua sujeito à revisão da equipe.</small>
      </div>
      {previous && (
        <p>
          Diferença para a versão {previous.version} · {brl(c.price - previous.price)} no adicional,{" "}
          {brl(c.cost - previous.cost)} no custo e {c.days - previous.days} dias no prazo.
        </p>
      )}
      {lines.length > 0 && (
        <div>
          <strong>Itens com descrição semelhante na proposta original</strong>
          {lines.map((l) => (
            <p key={l.id}>
              {l.name} · {l.quantity} {l.unit}
            </p>
          ))}
        </div>
      )}
      {questions.length > 0 && (
        <div>
          <strong>Confirmar antes de prosseguir</strong>
          <ul>
            {questions.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
type Edit = { mode: "edit"; item?: Change } | { mode: "publish" | "yes" | "no"; item: Change };
export function Changes(props: ModuleProps) {
  const { project: p, send, go } = props;
  const [edit, setEdit] = useState<Edit>();
  const base = baseline(p);
  const current = scope(p);
  const original = quoteTotals(base?.lines ?? []).price;
  const close = () => setEdit(undefined);
  const list = p.finance.changes;
  const latest = [...list].reverse().filter((c) => !list.some((next) => next.id === c.id && next.version > c.version));
  const item = edit?.item;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Alterações de escopo</h1>
          <p>Registre pedidos e o impacto no contrato antes da execução.</p>
        </div>
        <div className="actions">
          <button className="btn primary" onClick={() => setEdit({ mode: "edit" })}>
            <Plus />
            Nova alteração
          </button>
        </div>
      </div>
      <div className="grid4">
        <Stat label="Contrato inicial" value={original} />
        <Stat label="Adicionais aprovados" value={current.price - original} />
        <Stat label="Contrato atual" value={current.price} />
        <Stat label="Prazo adicional" value={`${current.days} dias`} hint={`Término estimado em ${day(p.end)}`} />
      </div>
      {!base && (
        <div className="card row">
          <p>A publicação de alterações exige uma proposta aprovada.</p>
          <button className="btn" onClick={() => go("budget")}>
            Ver orçamento
          </button>
        </div>
      )}
      {!latest.length && (
        <Empty title="Nenhuma alteração registrada" detail="Novos pedidos começam como rascunhos internos." />
      )}
      {latest.map((c) => {
        const previous = list.filter((t) => t.id === c.id && t.version !== c.version);
        return (
          <section key={c.id} className="card stack">
            <div className="row">
              <div>
                <p className="eyebrow">
                  Versão {c.version} · {day(c.created.slice(0, 10))}
                </p>
                <h2>{c.title}</h2>
              </div>
              <Badge tone={c.status === "Aprovada" ? "good" : c.status === "Aguardando" ? "warn" : "neutral"}>
                {c.status}
              </Badge>
            </div>
            <div className="fin-metrics">
              <div>
                <small>Adicional</small>
                <strong>{brl(c.price)}</strong>
              </div>
              <div>
                <small>Custo interno</small>
                <strong>{brl(c.cost)}</strong>
              </div>
              <div>
                <small>Resultado previsto</small>
                <strong>{brl(c.price - c.cost)}</strong>
              </div>
              <div>
                <small>Prazo</small>
                <strong>+{c.days} dias</strong>
              </div>
            </div>
            {(c.status === "Rascunho" || c.status === "Aguardando") && <Impact project={p} change={c} />}
            {(c.evidence || c.fileId) && (
              <div>
                <p className="muted">Referência interna · {c.evidence}</p>
                <Attachment p={p} id={c.fileId} />
              </div>
            )}
            {c.decision && (
              <p>
                Decisão de {day(c.decision.when.slice(0, 10))} · {c.decision.proof}
              </p>
            )}
            {previous.length > 0 && (
              <details>
                <summary>Versões anteriores ({previous.length})</summary>
                {previous.map((t) => (
                  <div className="list-row" key={t.version}>
                    <div>
                      v{t.version} · {t.title} · {t.status}
                      <p>
                        {brl(t.price)} · custo de {brl(t.cost)} · +{t.days} dias
                      </p>
                      <small>
                        {t.evidence} {t.decision?.proof}
                      </small>
                      <Attachment p={p} id={t.fileId} />
                    </div>
                  </div>
                ))}
              </details>
            )}
            <div className="actions">
              {c.status === "Rascunho" && (
                <button
                  type="button"
                  className="btn primary"
                  disabled={!base}
                  onClick={() => setEdit({ mode: "publish", item: c })}
                >
                  Publicar para o cliente
                </button>
              )}
              {c.status === "Aguardando" && (
                <>
                  <button className="btn primary" onClick={() => setEdit({ mode: "yes", item: c })}>
                    Registrar aprovação
                  </button>
                  <button className="btn" onClick={() => setEdit({ mode: "no", item: c })}>
                    Registrar recusa
                  </button>
                </>
              )}
              {c.status !== "Aprovada" && (
                <button className="btn" onClick={() => setEdit({ mode: "edit", item: c })}>
                  Criar nova versão
                </button>
              )}
            </div>
          </section>
        );
      })}
      {edit?.mode === "edit" && (
        <Form
          send={send}
          close={close}
          title={item ? "Revisar alteração" : "Nova alteração"}
          submit="Salvar rascunho"
          action={(r) => [
            item ? "change.edit" : "change.add",
            {
              id: item?.id,
              version: item?.version,
              title: r("title"),
              price: readMoney(r("price")),
              cost: readMoney(r("cost")),
              days: Number(r("days")),
              evidence: r("evidence"),
              fileId: r("fileId"),
            },
          ]}
        >
          {item?.status === "Aguardando" && (
            <p className="full">A versão publicada sairá de análise ao salvar este rascunho.</p>
          )}
          <div className="full">
            <Field label="Descrição para o cliente">
              <input name="title" defaultValue={item?.title} maxLength={180} required />
            </Field>
          </div>
          <Cash label="Adicional ao cliente (R$)" name="price" value={item?.price} />
          <Cash label="Custo interno (R$)" name="cost" value={item?.cost} />
          <Field label="Dias adicionais">
            <input type="number" min="0" max="3650" name="days" defaultValue={item?.days ?? 0} required />
          </Field>
          <Field label="Referência interna">
            <textarea name="evidence" maxLength={2000} defaultValue={item?.evidence} />
          </Field>
          <Evidence p={p} id={item?.fileId} />
        </Form>
      )}
      {edit && item && edit.mode !== "edit" && (
        <Form
          send={send}
          close={close}
          title={
            edit.mode === "publish"
              ? "Publicar alteração"
              : edit.mode === "yes"
                ? "Registrar aprovação"
                : "Registrar recusa"
          }
          submit={edit.mode === "publish" ? "Publicar" : "Confirmar decisão"}
          action={(r) => [
            edit.mode === "publish" ? "change.publish" : "change.decide",
            { id: item.id, version: item.version, approved: edit.mode === "yes", evidence: r("evidence") },
          ]}
        >
          <div className="full">
            <p>
              Versão {item.version} · {item.title}
            </p>
            <h3>
              {brl(item.price)} · +{item.days} dias
            </h3>
          </div>
          {edit.mode !== "publish" ? (
            <Proof />
          ) : (
            <p className="full">
              O cliente poderá aprovar ou recusar esta versão no portal. O custo e os anexos internos ficam privados. A
              aprovação amplia o término previsto. Revise as tarefas no cronograma.
            </p>
          )}
        </Form>
      )}
    </>
  );
}
