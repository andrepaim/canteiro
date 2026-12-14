import { ArrowUpRight, CalendarPlus, Coins, Plus, UserPlus } from "lucide-react";
import { useState } from "react";
import { ContactPicker, PersonLink } from "../connections/Directory.tsx";
import { type Chat, contactDetails } from "../connections/model.ts";
import { brl, day } from "../domain/common.ts";
import type { ModuleProps } from "../domain/types.ts";
import { paidFor } from "../finance/model.ts";
import { Badge, Empty, Field } from "../ui/common.tsx";
import { type CalendarDialog, CalendarForm } from "./CalendarForm.tsx";
import { conflicts } from "./calendar.ts";
import { laborCost } from "./resources.ts";
import type { Worker } from "./rules.ts";
import { dates, Edit, Form, field, Metric, PhaseSelect, Price, price, Quantity, qty, Reimbursable } from "./shared.tsx";

type Dialog = { kind: "worker"; worker?: Worker } | { kind: "log" | "pay"; worker: Worker };
function TeamForm({ props, dialog, close }: { props: ModuleProps; dialog: Dialog; close: () => void }) {
  const { project: p, send, today } = props;
  const { worker: w } = dialog;
  const [whatsapp, pick] = useState<Chat>();
  const [name, rename] = useState(w?.name);
  const [basis, setBasis] = useState<string>(w?.basis ?? "Diária");
  const unit = basis === "Diária" ? "dia" : basis === "Hora" ? "h" : basis === "Empreitada" ? "empreitada" : "";
  const fixed = basis === "Empreitada";
  if (dialog.kind === "pay" && w) {
    const current = paidFor(p, w.id);
    const open = laborCost(w).committed - current;
    return (
      <Form
        title="Pagamento ou adiantamento"
        send={send}
        close={close}
        command="finance.payment"
        submit="Registrar pagamento"
        payload={(d) => ({
          direction: "out",
          amount: price(d, "amount"),
          targetId: `cost:${w.id}`,
          party: w.name,
          day: field(d, "day"),
          memo: field(d, "memo"),
        })}
      >
        <p className="full">
          {w.name} · saldo de {brl(open)}
        </p>
        <Price label="Valor pago (R$)" name="amount" value={open} />
        <Field label="Data">
          <input type="date" name="day" max={today} defaultValue={today} required />
        </Field>
        <div className="full">
          <Field label="Descrição">
            <input name="memo" required maxLength={180} defaultValue="Acerto de mão de obra" />
          </Field>
        </div>
        <small className="muted full">
          Registre apenas um pagamento já feito. O lançamento vai para o financeiro e o que exceder a medição será um
          adiantamento.
        </small>
      </Form>
    );
  }
  if (dialog.kind === "log" && w) {
    const remaining = 1 - w.logs.reduce((sum, log) => sum + log.quantity, 0);
    const limit = fixed
      ? Math.round(remaining * 1000) / 1000
      : basis === "Hora"
        ? 24
        : basis === "Diária"
          ? 1
          : 1000000;
    return (
      <Form
        title="Registrar trabalho"
        send={send}
        close={close}
        command="plan.worker.log"
        payload={(d) => ({
          workerId: w.id,
          day: field(d, "day"),
          quantity: Number(field(d, "quantity")),
          note: field(d, "note"),
        })}
      >
        <p className="full">
          {w.name} · {brl(w.rate)} por {w.unit}
        </p>
        <Field label="Data trabalhada">
          <input type="date" name="day" required max={today} defaultValue={today} />
        </Field>
        <Quantity
          label={fixed ? "Fração da empreitada" : `Quantidade (${w.unit})`}
          value={fixed ? limit : basis === "Hora" ? 8 : 1}
          max={limit}
        />
        <div className="full">
          <Field
            label="Observação"
            hint={fixed ? "Informe 0,5 para metade do contrato." : "Um registro por pessoa por dia."}
          >
            <input name="note" maxLength={300} placeholder="Serviço executado" />
          </Field>
        </div>
      </Form>
    );
  }
  return (
    <Form
      title={w ? "Editar profissional" : "Novo profissional"}
      send={send}
      close={close}
      command="plan.worker.save"
      payload={(d) => ({
        id: w?.id,
        whatsapp,
        name: field(d, "name"),
        role: field(d, "role"),
        kind: field(d, "kind"),
        basis,
        unit: unit || field(d, "unit"),
        quantity: fixed ? 1 : Number(field(d, "quantity")),
        rate: price(d, "rate"),
        phaseId: field(d, "phaseId"),
        due: field(d, "due"),
        hired: d.has("hired"),
        reimbursable: d.has("reimbursable"),
      })}
    >
      <Field label="Nome ou empresa">
        <input
          name="name"
          maxLength={180}
          required
          value={name ?? contactDetails(whatsapp).name}
          onChange={(e) => rename(e.target.value)}
        />
      </Field>
      <Field label="Função ou serviço">
        <input name="role" required maxLength={180} placeholder="Ex. Eletricista" defaultValue={w?.role} />
      </Field>
      <ContactPicker p={p} person={w && `worker:${w.id}`} selected={whatsapp} pick={pick} />
      <Field label="Vínculo">
        <select name="kind" defaultValue={w?.kind}>
          <option>Equipe</option>
          <option>Terceirizado</option>
        </select>
      </Field>
      <PhaseSelect phases={p.planning.phases} value={w?.phaseId} />
      <Field label="Regime">
        <select value={basis} onChange={(e) => setBasis(e.target.value)} disabled={!!w?.logs.length}>
          <option>Diária</option>
          <option>Hora</option>
          <option>Empreitada</option>
          <option>Produção</option>
        </select>
      </Field>
      <Price
        locked={fixed && !!w?.logs.length}
        name="rate"
        label={fixed ? "Valor do contrato (R$)" : "Valor por unidade (R$)"}
        value={w?.rate}
      />
      {!unit && (
        <Field label="Unidade">
          <input
            name="unit"
            placeholder="Ex. m²"
            defaultValue={w?.basis === "Produção" ? w.unit : ""}
            readOnly={!!w?.logs.length}
            maxLength={30}
            required
          />
        </Field>
      )}
      {!fixed && (
        <Quantity label={unit ? `Quantidade prevista (${unit})` : "Quantidade prevista"} value={w?.quantity} />
      )}
      <Field label="Vencimento">
        <input type="date" name="due" required defaultValue={w?.due ?? p.end} />
      </Field>
      <label className="pl-check full">
        <input type="checkbox" name="hired" defaultChecked={w?.hired} />
        Contratação confirmada
      </label>
      <Reimbursable value={w?.reimbursable} locked={!!w?.logs.length || !!w?.hired} />
      <small className="muted full">
        A contratação compromete o valor previsto e libera adiantamentos. Alterar o preço preserva o valor dos
        apontamentos anteriores.
      </small>
    </Form>
  );
}

export function Team(props: ModuleProps) {
  const { project: p, workspace, send, go } = props;
  const workers = p.planning.workers;
  const [dialog, open] = useState<Dialog | null>(null);
  const [task, edit] = useState<CalendarDialog | null>(null);
  const rows = workers.map((w) => ({
    w,
    cost: laborCost(w),
    paid: paidFor(p, w.id),
    assigned: p.planning.tasks.filter((t) => t.workerId === w.id),
  }));
  const clashes = conflicts(p, workspace);
  return (
    <div className="stack pl-page">
      <div className="page-head">
        <div>
          <h1>Equipe</h1>
          <p>Distribua tarefas, registre o trabalho e acompanhe os acertos.</p>
        </div>
        <div className="actions">
          <button type="button" className="btn" onClick={() => go("finance")}>
            Financeiro <ArrowUpRight />
          </button>
          <button type="button" className="btn primary" onClick={() => open({ kind: "worker" })}>
            <UserPlus />
            Novo profissional
          </button>
        </div>
      </div>
      {rows.length > 0 && (
        <div className="grid3">
          <Metric name="Contratado" value={brl(rows.reduce((sum, r) => sum + r.cost.committed, 0))} />
          <Metric name="Trabalho realizado" value={brl(rows.reduce((sum, r) => sum + r.cost.actual, 0))} />
          <Metric
            name="Adiantamentos em aberto"
            value={brl(rows.reduce((sum, r) => sum + Math.max(0, r.paid - r.cost.actual), 0))}
          />
        </div>
      )}
      {clashes.map((c) => (
        <div key={c.project.id + c.name} className="pl-notice row pl-wrap">
          <div>
            <strong>Conflito de agenda · {c.name}</strong>
            <p>
              Também em {c.project.name} de {dates(c.start, c.end)}.
            </p>
          </div>
          <button type="button" className="btn small" onClick={() => go("schedule", c.project.id)}>
            Ver outra obra <ArrowUpRight />
          </button>
        </div>
      ))}
      {!workers.length && (
        <section className="card">
          <Empty
            title="Cadastre a equipe da obra"
            detail="Inclua profissionais ou empresas por diária, hora, produção ou empreitada."
          />
        </section>
      )}
      {rows.map(({ w, cost, assigned, paid }) => (
        <section className="card stack" key={w.id}>
          <div className="row pl-wrap">
            <div className="pl-name">
              <div className="actions">
                <h2>{w.name}</h2>
                <PersonLink props={props} person={"worker:" + w.id} />
                <Edit label={w.name} action={() => open({ kind: "worker", worker: w })} />
              </div>
              <small>
                {w.role} · {w.kind} · {qty(w.quantity)} {w.basis === "Diária" && w.quantity > 1 ? "dias" : w.unit} ×{" "}
                {brl(w.rate)}
              </small>
            </div>
            <div className="actions">
              <Badge tone={w.hired ? "good" : "neutral"}>{w.hired ? "Contratado" : "Previsto"}</Badge>
              {w.reimbursable && <Badge>Reembolsável</Badge>}
            </div>
          </div>
          <div className="pl-values">
            <div>
              <small>Previsto</small>
              <strong>{brl(cost.estimated)}</strong>
            </div>
            <div>
              <small>Realizado</small>
              <strong>{brl(cost.actual)}</strong>
            </div>
            <div>
              <small>Pago</small>
              <strong>{brl(paid)}</strong>
            </div>
            <div>
              <small>{paid > cost.actual ? "Adiantado" : "Trabalho a pagar"}</small>
              <strong>{brl(Math.abs(cost.actual - paid))}</strong>
            </div>
            <div>
              <small>Saldo em {day(w.due)}</small>
              <strong>{brl(Math.max(0, cost.committed - paid))}</strong>
            </div>
          </div>
          <div className="actions">
            {(w.basis !== "Empreitada" || w.logs.reduce((sum, l) => sum + l.quantity, 0) < 0.999999) && (
              <button type="button" className="btn small" onClick={() => open({ kind: "log", worker: w })}>
                <CalendarPlus />
                Registrar trabalho
              </button>
            )}
            {paid < cost.committed && (
              <button type="button" className="btn small" onClick={() => open({ kind: "pay", worker: w })}>
                <Coins />
                Pagamento ou adiantamento
              </button>
            )}
            {p.status !== "Entregue" && (
              <button
                type="button"
                className="btn small ghost"
                onClick={() => (p.planning.phases.length ? edit({ kind: "task", workerId: w.id }) : go("plan"))}
              >
                <Plus />
                {p.planning.phases.length ? "Nova tarefa" : "Planejar etapa"}
              </button>
            )}
          </div>
          {(assigned.length > 0 || w.logs.length > 0) && (
            <details className="pl-details">
              <summary>
                {assigned.length} tarefas · {w.logs.length} apontamentos
              </summary>
              {assigned.map((t) => (
                <div key={t.id} className="list-row">
                  {p.status === "Entregue" ? (
                    <strong>{t.name}</strong>
                  ) : (
                    <button type="button" className="pl-link" onClick={() => edit({ kind: "task", item: t })}>
                      {t.name}
                    </button>
                  )}
                  <small>
                    {dates(t.start, t.end)} · {t.progress}%
                  </small>
                </div>
              ))}
              {w.logs.length > 0 && (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Data</th>
                        <th>Observação</th>
                        <th>Quantidade</th>
                        <th>Valor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...w.logs]
                        .sort((a, b) => b.day.localeCompare(a.day))
                        .map((l) => (
                          <tr key={l.id}>
                            <td>{day(l.day)}</td>
                            <td>{l.note || "—"}</td>
                            <td>
                              {qty(l.quantity)} {w.unit}
                            </td>
                            <td>{brl(l.value)}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </details>
          )}
        </section>
      ))}
      {dialog && <TeamForm props={props} dialog={dialog} close={() => open(null)} />}
      {task && <CalendarForm project={p} send={send} dialog={task} close={() => edit(null)} />}
    </div>
  );
}
