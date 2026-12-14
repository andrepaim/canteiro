import { ArrowDownLeft, ArrowUpRight, CalendarDays, Plus } from "lucide-react";
import { useState } from "react";
import { brl, day } from "../domain/common.ts";
import type { ModuleProps, Project } from "../domain/types.ts";
import { Badge, Empty, Field } from "../ui/common.tsx";
import { type Account, accounts, expenses, paidFor, summary } from "./accounting.ts";
import { baseline, type Payment, total } from "./contracts.ts";
import { cashflow, forecast, friday } from "./insights.ts";
import { Reconciliation, ReviewEvidence } from "./Reconciliation.tsx";
import { invoiceMatches, pendingBank, pendingInvoices } from "./reconcile.ts";
import { Attachment, Cash, Evidence, Form, type FormProps, Phase, readMoney, Stat } from "./Shared.tsx";

type Edit =
  | { mode: "payment"; account?: Account }
  | { mode: "bill"; invoice?: string }
  | { mode: "milestone" }
  | { mode: "reverse"; tx: Payment }
  | { mode: "cancel" | "unplan"; id: string };
function Posting({ project: p, today, send, close, account }: FormProps & { account?: Account }) {
  const [target, setTarget] = useState(account?.id ?? "");
  const due = accounts(p).filter((t) => t.open > 0);
  const current = due.find((t) => t.id === target);
  const cost = current?.kind === "labor" ? expenses(p).find((c) => `cost:${c.id}` === target) : undefined;
  const earned = current && cost ? Math.max(0, cost.actual - current.settled) : undefined;
  const direction = current?.direction ?? (target === "extra" ? "out" : "in");
  return (
    <Form
      send={send}
      close={close}
      title="Registrar baixa"
      submit="Confirmar baixa"
      action={(r) => [
        "payment",
        {
          targetId: current?.id,
          party: r("party"),
          direction,
          day: r("day"),
          amount: readMoney(r("amount")),
          memo: r("memo"),
          fileId: r("fileId"),
        },
      ]}
    >
      <div className="full">
        <Field label="Conta ou lançamento">
          <select required value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">Selecione uma conta</option>
            {due.map((t) => (
              <option key={t.id} value={t.id}>
                {t.direction === "in" ? "Receber" : "Pagar"} · {t.name} · {t.party} · {brl(t.open)}
              </option>
            ))}
            <option value="extra">Nova despesa já paga</option>
            {!baseline(p) && <option value="deposit">Sinal do cliente antes da proposta</option>}
          </select>
        </Field>
      </div>
      {current && (
        <div className="full fin-hint">
          <p>
            Saldo de {brl(current.open)} · vencimento em {day(current.due)}
          </p>
          {earned !== undefined && (
            <p>Trabalho já medido a pagar de {brl(earned)}. O excedente conta como adiantamento.</p>
          )}
        </div>
      )}
      {target === "extra" && (
        <p className="full">
          Isso cria uma nova despesa. Para pagar uma compra ou equipe já cadastrada, selecione a conta acima.
        </p>
      )}
      <Cash
        key={target}
        name="amount"
        label={direction === "out" ? "Valor pago (R$)" : "Valor recebido (R$)"}
        value={earned || current?.open}
      />
      <Field label="Dia da movimentação">
        <input type="date" name="day" max={today} defaultValue={today} required />
      </Field>
      <Field label={direction === "out" ? "Pago a" : "Recebido de"}>
        <input
          key={target}
          name="party"
          maxLength={180}
          defaultValue={current?.party ?? (direction === "in" ? p.client : "")}
          required
        />
      </Field>
      <Field label="Descrição interna">
        <input name="memo" maxLength={180} required={target === "extra"} placeholder="Ex. PIX da medição" />
      </Field>
      <Evidence p={p} />
      <p className="full muted">Confirme somente dinheiro já movimentado. Esta baixa não faz transferências.</p>
    </Form>
  );
}
function Dialog({ edit, ...props }: FormProps & { edit: Edit }) {
  const { project: p, today, send, close } = props;
  if (edit.mode === "payment") return <Posting {...props} account={edit.account} />;
  if (edit.mode === "bill") {
    const invoice = p.files.find((f) => f.id === edit.invoice);
    return (
      <Form
        title="Nova despesa"
        close={close}
        send={send}
        action={(r) => [
          "bill.add",
          {
            name: r("name"),
            party: r("party"),
            amount: readMoney(r("amount")),
            due: r("due"),
            phaseId: r("phaseId"),
            reimbursable: !!r("pass"),
            incurred: !!r("incurred"),
            fileId: r("fileId"),
          },
        ]}
      >
        <p className="full">
          Inclua apenas despesas fora de Materiais e Equipe. O pagamento será registrado em uma baixa separada.
        </p>
        {invoice && (
          <div className="full">
            <Attachment p={p} id={invoice.id} />
            <small>{invoice.intake?.description}</small>
          </div>
        )}
        <Field label="Descrição">
          <input name="name" maxLength={180} defaultValue={invoice?.name} required />
        </Field>
        <Field label="Fornecedor">
          <input name="party" maxLength={180} defaultValue={invoice?.intake?.party} required />
        </Field>
        <Cash name="amount" label="Valor (R$)" value={invoice?.intake?.amount ?? undefined} />
        <Field label="Vencimento">
          <input type="date" name="due" defaultValue={invoice ? "" : today} required />
        </Field>
        <Phase p={p} />
        <div className="stack">
          <label>
            <input type="checkbox" name="incurred" defaultChecked={!invoice} />
            Custo já realizado
          </label>
          <label>
            <input type="checkbox" name="pass" />
            Reembolsável pelo cliente
          </label>
        </div>
        <Evidence p={p} id={invoice?.id} />
      </Form>
    );
  }
  if (edit.mode === "milestone")
    return (
      <Form
        title="Agendar recebimento"
        close={close}
        send={send}
        action={(r) => ["milestone", { name: r("name"), amount: readMoney(r("amount")), due: r("due") }]}
      >
        <p className="full">
          Separe uma parcela do saldo livre de {brl(accounts(p).find((a) => a.id === "contract")?.open ?? 0)}.
        </p>
        <div className="full">
          <Field label="Descrição da parcela">
            <input name="name" maxLength={180} required placeholder="Ex. Medição da alvenaria" />
          </Field>
        </div>
        <Cash label="Valor (R$)" name="amount" />
        <Field label="Vencimento">
          <input name="due" type="date" required defaultValue={today} />
        </Field>
      </Form>
    );
  if (edit.mode === "unplan")
    return (
      <Form
        title="Desfazer parcela"
        close={close}
        send={send}
        action={() => ["milestone.cancel", { id: edit.id }]}
        submit="Desfazer"
      >
        <p className="full">O valor desta parcela voltará ao saldo livre do contrato.</p>
      </Form>
    );
  if (edit.mode !== "reverse" && edit.mode !== "cancel") return null;
  const parts =
    edit.mode === "reverse"
      ? p.finance.payments.filter((t) => edit.tx.sourceId && t.sourceId === edit.tx.sourceId)
      : [];
  return (
    <Form
      title={edit.mode === "reverse" ? "Estornar baixa" : "Cancelar despesa"}
      close={close}
      send={send}
      submit="Confirmar"
      action={(r) => [
        edit.mode === "reverse" ? "reverse" : "bill.cancel",
        { id: edit.mode === "reverse" ? edit.tx.id : edit.id, reason: r("reason") },
      ]}
    >
      {edit.mode === "reverse" && (
        <p className="full">
          Estornar{" "}
          {parts.length > 1
            ? `todas as ${parts.length} partes do movimento de ${brl(total(parts.map((t) => t.amount)))}`
            : brl(edit.tx.amount)}{" "}
          de {day(edit.tx.day)} · {edit.tx.party}. O lançamento original será preservado no histórico.
        </p>
      )}
      <div className="full">
        <Field label="Motivo">
          <input name="reason" maxLength={180} required />
        </Field>
      </div>
    </Form>
  );
}
export function Company({ workspace, today, go }: ModuleProps) {
  const flow = cashflow(workspace, today);
  const values = [flow.balance, ...flow.series.map((d) => d.closing)];
  const min = Math.min(...values),
    max = Math.max(...values);
  const y = (v: number) => (max === min ? 50 : 96 - ((v - min) / (max - min)) * 90);
  const points = flow.series.map((d, i) => `${i * 20},${y(d.closing)}`).join(" ");
  return (
    <section className="card stack">
      <div>
        <h2>Caixa da empresa · 30 dias</h2>
        <p>
          Inclui as {workspace.projects.length} obras, o saldo inicial de {brl(workspace.opening)} e as contas vencidas.
        </p>
      </div>
      <div className="fin-metrics">
        <div>
          <small>Em caixa hoje</small>
          <strong>{brl(flow.balance)}</strong>
        </div>
        <div>
          <small>Entradas previstas</small>
          <strong className="positive">+ {brl(flow.incoming)}</strong>
        </div>
        <div>
          <small>Saídas previstas</small>
          <strong>− {brl(flow.outgoing)}</strong>
        </div>
        <div>
          <small>Saldo projetado</small>
          <strong className={flow.closing < 0 ? "negative" : ""}>{brl(flow.closing)}</strong>
        </div>
      </div>
      <div className="fin-chart">
        <svg
          viewBox="0 0 600 110"
          preserveAspectRatio="none"
          role="img"
          aria-label={`Saldo mais baixo de ${brl(min)}, mais alto de ${brl(max)}`}
        >
          <title>Evolução dos saldos diários previstos</title>
          <polygon points={`0,110 ${points} 600,110`} fill="currentColor" fillOpacity=".08" />
          <polyline
            points={points}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            vectorEffect="non-scaling-stroke"
          />
          {min < 0 && max > 0 && <line x1="0" x2="600" y1={y(0)} y2={y(0)} stroke="var(--red)" strokeDasharray="4 4" />}
        </svg>
        <div className="row">
          <small>{day(today)}</small>
          <small>Mínimo de {brl(min)}</small>
          <small>{day(flow.series[30].date)}</small>
        </div>
      </div>
      <p className="muted">
        Antecipações reembolsáveis em aberto de {brl(flow.advanced)}. O gráfico considera os vencidos na data de hoje.
      </p>
      {flow.due.map((a) => (
        <div className="fin-due" key={a.projectId + a.id}>
          <div>
            <small>
              {day(a.due)} · {a.projectName}
            </small>
            <h3>{a.name}</h3>
            <p className="muted">{a.party}</p>
          </div>
          <strong className={a.direction === "in" ? "positive" : ""}>
            {a.direction === "in" ? "+" : "−"} {brl(a.open)}
          </strong>
          <button className="btn small" onClick={() => go("finance", a.projectId)}>
            Ver obra
          </button>
        </div>
      ))}
    </section>
  );
}

function Statement({ p, onEdit }: { p: Project; onEdit: (edit: Edit) => void }) {
  const entries = [...p.finance.payments].reverse().sort((a, b) => b.day.localeCompare(a.day));
  const directory = new Map(accounts(p).map((a) => [a.id, a.name]));
  return (
    <section className="card">
      <h2>Extrato da obra</h2>
      {!entries.length && <Empty title="Sem movimentações" />}
      {entries.map((t) => (
        <div className="list-row" key={t.id}>
          <div>
            <small>
              {day(t.day)} · {t.party} · {t.sourceId ? "Extrato bancário" : "Registro manual"}
            </small>
            <h3>{directory.get(t.targetId) || t.memo || "Despesa"}</h3>
            <p className="muted">
              {t.memo} {t.sourceId && ` · ${t.sourceId}`}
            </p>
            <Attachment p={p} id={t.fileId} />
            {t.sourceId && <ReviewEvidence p={p} sourceId={t.sourceId} />}
            {t.reversal && (
              <p className="negative">
                Estorno em {day(t.reversal.when.slice(0, 10))} · {t.reversal.reason}
              </p>
            )}
          </div>
          <div className="actions">
            <strong className={t.reversal ? "fin-cancelled" : t.direction === "in" ? "positive" : ""}>
              {t.direction === "in" ? "+" : "−"} {brl(t.amount)}
            </strong>
            {!t.reversal && (
              <button className="btn small" onClick={() => onEdit({ mode: "reverse", tx: t })}>
                Estornar
              </button>
            )}
          </div>
        </div>
      ))}
    </section>
  );
}
function Balances({ project: p, today, send, onEdit }: ModuleProps & { onEdit: (edit: Edit) => void }) {
  const all = accounts(p);
  const costs = expenses(p);
  const invoices = pendingInvoices(p);
  const [show, setShow] = useState("open");
  const list = all.filter(
    (a) => show === "all" || (show === "open" && (a.open || a.settled > a.amount)) || (show === a.direction && a.open),
  );
  const current = summary(p);
  const team = costs.filter((c) => c.kind === "labor");
  const advances = total(team.map((c) => Math.max(0, paidFor(p, c.id) - c.actual)));
  const fridayDue = all.filter((a) => a.due === friday(today) && a.direction === "out" && a.open);
  const fridayPayment = total(fridayDue.map((a) => a.open));
  const thirty = forecast(p, today, 30);
  return (
    <>
      {invoices.length > 0 && (
        <section className="card stack">
          <div>
            <h2>Notas fiscais sem vínculo</h2>
            <p>Confira contas existentes antes de criar uma despesa. Vincular uma nota mantém o saldo da conta.</p>
          </div>
          {invoices.map((file) => {
            const matches = invoiceMatches(p, file.id);
            return (
              <div className="list-row" key={file.id}>
                <div>
                  <Attachment p={p} id={file.id} />
                  <small>
                    {file.intake?.party} · {file.intake?.amount != null ? brl(file.intake.amount) : "Valor a conferir"}{" "}
                    · {day(file.day)}
                  </small>
                </div>
                <div className="actions">
                  {matches.map((a) => (
                    <button
                      type="button"
                      className="btn small"
                      key={a.id}
                      onClick={() => send("finance.invoice.link", { fileId: file.id, targetId: a.id })}
                    >
                      Vincular a {a.name} · {day(a.due)}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => onEdit({ mode: "bill", invoice: file.id })}
                  >
                    Preparar despesa
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      )}
      <section className="card stack">
        <div className="row">
          <div>
            <p className="eyebrow">Planejamento da obra</p>
            <h2>Acerto de sexta · {day(friday(today))}</h2>
          </div>
          <strong>{brl(fridayPayment)} em compromissos</strong>
        </div>
        {!fridayDue.length && <p className="muted">Nenhum pagamento com vencimento nesta sexta-feira.</p>}
        {fridayDue.map((a) => {
          const cost = costs.find((c) => `cost:${c.id}` === a.id);
          const earned = cost ? Math.max(0, cost.actual - a.settled) : a.open;
          return (
            <div className="fin-due" key={a.id}>
              <div>
                <h3>{a.party}</h3>
                <small>
                  {a.name} · {brl(a.settled)} já pagos
                </small>
              </div>
              <div>
                <strong>{brl(earned)} realizados a pagar</strong>
                <small>{brl(a.open)} de saldo contratado</small>
              </div>
              <button className="btn small" onClick={() => onEdit({ mode: "payment", account: a })}>
                Pagar
              </button>
            </div>
          );
        })}
        <div className="fin-metrics">
          <div>
            <small>Adiantado à equipe</small>
            <strong>{brl(advances)}</strong>
          </div>
          <div>
            <small>A gastar na obra</small>
            <strong>{brl(current.remaining)}</strong>
          </div>
          <div>
            <small>Entradas em 30 dias</small>
            <strong>{brl(thirty.incoming)}</strong>
          </div>
          <div>
            <small>Saídas em 30 dias</small>
            <strong>{brl(thirty.outgoing)}</strong>
          </div>
        </div>
        <small>
          Os próximos 30 dias incluem vencidos e compromissos integrais. A estimativa a gastar exclui reembolsos.
        </small>
      </section>
      <section className="card stack">
        <div className="row">
          <h2>Contas da obra</h2>
          <div className="actions">
            <label>
              Exibir{" "}
              <select value={show} onChange={(e) => setShow(e.target.value)}>
                <option value="open">Em aberto</option>
                <option value="in">A receber</option>
                <option value="out">A pagar</option>
                <option value="all">Todas</option>
              </select>
            </label>
          </div>
        </div>
        {current.credit > 0 && (
          <p className="negative">Confira créditos de {brl(current.credit)} por adiantamentos ou devoluções.</p>
        )}
        {!list.length && (
          <Empty
            title="Sem contas nesta seleção"
            detail="Crie uma despesa, aprove o orçamento ou confirme um pedido."
          />
        )}
        {list.map((a) => {
          const bill = p.finance.bills.find((b) => `cost:${b.id}` === a.id);
          const cost = costs.find((c) => `cost:${c.id}` === a.id);
          return (
            <div className="fin-account" key={a.id}>
              <div className="fin-due">
                <div>
                  <div className="actions">
                    <Badge tone={a.direction === "in" ? "good" : "neutral"}>
                      {a.direction === "in" ? <ArrowDownLeft size={14} /> : <ArrowUpRight size={14} />}
                      {a.direction === "in" ? "Entrada" : "Saída"}
                    </Badge>
                    <small className={a.open && a.due < today ? "negative" : ""}>
                      {day(a.due)} {a.open && a.due < today ? "· Vencida" : ""}
                    </small>
                  </div>
                  <h3>{a.name}</h3>
                  <p className="muted">
                    {a.party}
                    {cost?.reimbursable ? " · Reembolsável" : ""}
                  </p>
                  {bill && <Attachment p={p} id={bill.fileId} />}
                  {p.files
                    .filter(
                      (file) =>
                        file.intake?.linked === a.id || (file.intake?.linked && `cost:${file.intake.linked}` === a.id),
                    )
                    .map((file) => (
                      <Attachment key={file.id} p={p} id={file.id} />
                    ))}
                </div>
                <div>
                  <strong>
                    {a.open
                      ? brl(a.open)
                      : a.settled > a.amount
                        ? `Crédito de ${brl(a.settled - a.amount)}`
                        : "Liquidada"}
                  </strong>
                  <small>
                    {brl(a.settled)} de {brl(a.amount)}
                  </small>
                  {cost?.kind === "labor" && <small>Medição de {brl(cost.actual)}</small>}
                </div>
                <div className="actions">
                  {!!a.open && (
                    <button className="btn small" onClick={() => onEdit({ mode: "payment", account: a })}>
                      {a.direction === "in" ? "Receber" : "Pagar"}
                    </button>
                  )}
                  {bill && !bill.incurred && (
                    <button className="btn small" onClick={() => send("finance.bill.incurred", { id: bill.id })}>
                      Marcar realizado
                    </button>
                  )}
                  {bill && !a.settled && (
                    <button className="btn small" onClick={() => onEdit({ mode: "cancel", id: bill.id })}>
                      Cancelar
                    </button>
                  )}
                  {a.id.startsWith("part:") && !a.settled && (
                    <button className="btn small" onClick={() => onEdit({ mode: "unplan", id: a.id.slice(5) })}>
                      Desfazer parcela
                    </button>
                  )}
                </div>
              </div>
              <progress
                aria-label={`Quitação de ${a.name}`}
                value={Math.min(a.amount, a.settled)}
                max={a.amount || 1}
              />
            </div>
          );
        })}
      </section>
    </>
  );
}
export function Cashbook(props: ModuleProps) {
  const bankCount = pendingBank(props.project).length;
  const [tab, setTab] = useState(bankCount ? "Conciliação" : "Contas");
  const [edit, setEdit] = useState<Edit>();
  const { project: p } = props;
  const s = summary(p);
  const canSchedule = accounts(p).some((a) => a.id === "contract" && a.open);
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Financeiro</h1>
          <p>Pagamentos, recebimentos e previsão de caixa.</p>
        </div>
        <div className="actions">
          {canSchedule && (
            <button className="btn" onClick={() => setEdit({ mode: "milestone" })}>
              <CalendarDays />
              Agendar parcela
            </button>
          )}
          <button className="btn" onClick={() => setEdit({ mode: "bill" })}>
            Nova despesa
          </button>
          <button className="btn primary" onClick={() => setEdit({ mode: "payment" })}>
            <Plus />
            Registrar baixa
          </button>
        </div>
      </div>
      <div className="grid4">
        <Stat
          label="Saldo da obra"
          value={s.received - s.paid}
          hint="Recebido menos pago"
          tone={s.received >= s.paid ? "positive" : "negative"}
        />
        <Stat label="A receber" value={s.receivable} hint={`${brl(s.received)} recebidos`} />
        <Stat label="A pagar" value={s.payable} hint={`${brl(s.paid)} pagos`} />
        <Stat label="A reembolsar à empresa" value={s.advanced} hint="Incluído em a receber" />
      </div>
      <div className="tabs">
        {["Contas", "Conciliação", "Extrato", "Caixa da empresa"].map((t) => (
          <button className={tab === t ? "active" : ""} key={t} onClick={() => setTab(t)}>
            {t}
            {t === "Conciliação" && bankCount > 0 ? ` (${bankCount})` : ""}
          </button>
        ))}
      </div>
      {tab === "Contas" ? (
        <Balances {...props} onEdit={setEdit} />
      ) : tab === "Conciliação" ? (
        <Reconciliation {...props} />
      ) : tab === "Extrato" ? (
        <Statement p={p} onEdit={setEdit} />
      ) : (
        <Company
          {...props}
          go={(page, id) => {
            setTab("Contas");
            props.go(page, id);
          }}
        />
      )}
      {edit && <Dialog {...props} close={() => setEdit(undefined)} edit={edit} />}
    </>
  );
}
