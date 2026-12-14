import { CalendarClock, PackageCheck, Plus, RotateCcw, ShoppingCart, Store } from "lucide-react";
import { useState } from "react";
import { ContactPicker, PersonLink } from "../connections/Directory.tsx";
import { type Chat, contactDetails } from "../connections/model.ts";
import { brl, day } from "../domain/common.ts";
import type { ModuleProps } from "../domain/types.ts";
import { Badge, Empty, Field } from "../ui/common.tsx";
import { inventory, materialCost } from "./resources.ts";
import { amount, type Material, type Movement, type Quote, type Supplier } from "./rules.ts";
import { Edit, Form, field, Metric, PhaseSelect, Price, price, Quantity, qty, Reimbursable } from "./shared.tsx";

type Dialog =
  | { kind: "supplier"; supplier?: Supplier }
  | { kind: "material"; material?: Material }
  | { kind: "request" | "reschedule"; material: Material }
  | { kind: "answer" | "order"; material: Material; quote: Quote }
  | { kind: "movement"; material: Material; event: Movement["kind"] };

function MaterialsForm({ props, dialog, close }: { props: ModuleProps; dialog: Dialog; close: () => void }) {
  const { project: p, send, today } = props;
  const { suppliers, phases } = p.planning;
  const s = dialog.kind === "supplier" ? dialog.supplier : undefined;
  const [whatsapp, pick] = useState<Chat>();
  const [name, rename] = useState(s?.name);
  const [contact, changeContact] = useState(s?.contact);
  if (dialog.kind === "supplier") {
    const details = contactDetails(whatsapp);
    return (
      <Form
        title={s ? "Editar fornecedor" : "Novo fornecedor"}
        send={send}
        close={close}
        command="plan.supplier.save"
        payload={(d) => ({ id: s?.id, whatsapp, name: field(d, "name"), contact: field(d, "contact") })}
      >
        <Field label="Nome do fornecedor">
          <input
            name="name"
            maxLength={180}
            value={name ?? details.name}
            onChange={(e) => rename(e.target.value)}
            required
          />
        </Field>
        <Field label="Contato">
          <input
            name="contact"
            maxLength={180}
            value={contact ?? details.phone}
            onChange={(e) => changeContact(e.target.value)}
            placeholder="Telefone ou e-mail"
          />
        </Field>
        <ContactPicker p={p} person={s && `supplier:${s.id}`} selected={whatsapp} pick={pick} />
      </Form>
    );
  }
  if (dialog.kind === "material") {
    const m = dialog.material;
    return (
      <Form
        title={m ? "Editar material" : "Novo material"}
        send={send}
        close={close}
        command="plan.material.save"
        payload={(d) => ({
          id: m?.id,
          name: field(d, "name"),
          unit: field(d, "unit"),
          quantity: Number(field(d, "quantity")),
          unitCost: price(d, "unitCost"),
          phaseId: field(d, "phaseId"),
          reimbursable: d.has("reimbursable"),
        })}
      >
        <Field label="Material">
          <input name="name" maxLength={180} defaultValue={m?.name} required placeholder="Ex. Argamassa" />
        </Field>
        <PhaseSelect phases={phases} value={m?.phaseId} />
        <Quantity value={m?.quantity} locked={!!m?.quotes.length} />
        <Field label="Unidade">
          <input name="unit" readOnly={!!m?.quotes.length} required maxLength={30} defaultValue={m?.unit ?? "un"} />
        </Field>
        <Price label="Custo unitário estimado (R$)" value={m?.unitCost} locked={!!m?.order} />
        <Reimbursable value={m?.reimbursable} locked={!!m?.order} />
        {!!m?.quotes.length && (
          <small className="full muted">
            Quantidade e unidade estão vinculadas às cotações. Para novas compras, cadastre outro lote.
          </small>
        )}
      </Form>
    );
  }
  const m = dialog.material;
  const id = m.id;
  const details = (
    <p className="full">
      {m.name} · {qty(m.quantity)} {m.unit}
    </p>
  );
  const expected = (value: string) => (
    <Field label="Entrega prevista">
      <input type="date" name="expected" defaultValue={value >= today ? value : today} min={today} required />
    </Field>
  );
  if (dialog.kind === "request") {
    return (
      <Form
        title="Registrar solicitação"
        send={send}
        close={close}
        command="plan.quote.request"
        payload={(d) => ({ materialId: id, supplierId: field(d, "supplierId") })}
      >
        {details}
        <div className="full">
          <Field label="Fornecedor" hint="O registro é interno. Nenhuma mensagem será enviada.">
            <select name="supplierId" required>
              {suppliers
                .filter((s) => !m.quotes.some((q) => q.supplierId === s.id))
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </select>
          </Field>
        </div>
      </Form>
    );
  }
  if (dialog.kind === "answer") {
    const q = dialog.quote;
    return (
      <Form
        title="Valor cotado"
        send={send}
        close={close}
        command="plan.quote.answer"
        payload={(d) => ({
          materialId: id,
          quoteId: q.id,
          unitCost: price(d, "unitCost"),
          expected: field(d, "expected"),
        })}
      >
        {details}
        <Price label="Preço unitário (R$)" value={q.unitCost ?? m.unitCost} />
        {expected(q.expected)}
      </Form>
    );
  }
  if (dialog.kind === "order") {
    const q = dialog.quote;
    return (
      <Form
        title="Confirmar pedido"
        submit="Registrar pedido"
        send={send}
        close={close}
        command="plan.order.create"
        payload={(d) => ({ materialId: id, quoteId: q.id, expected: field(d, "expected"), due: field(d, "due") })}
      >
        {details}
        <p className="full">
          {suppliers.find((s) => s.id === q.supplierId)?.name} ·{" "}
          <strong>{brl(amount(m.quantity, q.unitCost ?? 0))}</strong>
        </p>
        {expected(q.expected)}
        <Field label="Vencimento do pagamento">
          <input
            name="due"
            type="date"
            required
            defaultValue={q.expected.localeCompare(today) >= 0 ? q.expected : today}
          />
        </Field>
        <small className="full muted">
          O valor será comprometido no financeiro. Confirme a compra diretamente com o fornecedor.
        </small>
      </Form>
    );
  }
  if (dialog.kind === "reschedule") {
    return (
      <Form
        title="Reagendar entrega"
        send={send}
        close={close}
        command="plan.order.reschedule"
        payload={(d) => ({ materialId: id, expected: field(d, "expected") })}
      >
        {details}
        {expected(m.order?.expected ?? today)}
      </Form>
    );
  }
  if (dialog.kind !== "movement") return null;
  const event = dialog.event;
  const stock = inventory(m);
  const max = event === "Recebimento" ? stock.remaining : stock.available;
  return (
    <Form
      title={event}
      send={send}
      close={close}
      command="plan.material.move"
      payload={(d) => ({
        materialId: id,
        kind: event,
        day: field(d, "day"),
        quantity: Number(field(d, "quantity")),
        note: field(d, "note"),
      })}
    >
      <p className="full">
        {m.name} · {event === "Recebimento" ? "Falta receber" : "Em estoque"} {qty(max)} {m.unit}
      </p>
      <Quantity value={max} label={`Quantidade (${m.unit})`} max={max} />
      <Field label="Data">
        <input name="day" type="date" required min={m.order?.day} max={today} defaultValue={today} />
      </Field>
      <div className="full">
        <Field
          label="Observação"
          hint={event === "Devolução" ? "Devolver ao fornecedor reduz o custo pelo preço do pedido." : undefined}
        >
          <input name="note" maxLength={300} />
        </Field>
      </div>
    </Form>
  );
}

type Open = (d: Dialog) => void;
function Quotes({ m, suppliers, open }: { m: Material; suppliers: Supplier[]; open: Open }) {
  const quotes = [...m.quotes].sort((a, b) => (a.unitCost ?? Infinity) - (b.unitCost ?? Infinity));
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Fornecedor</th>
            <th>Preço unitário</th>
            <th>Total</th>
            <th>Entrega</th>
            <th>Resposta</th>
          </tr>
        </thead>
        <tbody>
          {quotes.map((q) => (
            <tr key={q.id}>
              <td>
                {suppliers.find((s) => s.id === q.supplierId)?.name}
                <small className="pl-sub">Solicitada em {day(q.requested)}</small>
              </td>
              <td>{q.unitCost === null ? "—" : brl(q.unitCost)}</td>
              <td>{q.unitCost === null ? "—" : <strong>{brl(amount(m.quantity, q.unitCost))}</strong>}</td>
              <td>{day(q.expected)}</td>
              <td>
                {m.order ? (
                  m.order.quoteId === q.id ? (
                    <Badge tone="good">Escolhida</Badge>
                  ) : (
                    "—"
                  )
                ) : (
                  <div className="actions">
                    <button
                      type="button"
                      className="btn small"
                      onClick={() => open({ kind: "answer", material: m, quote: q })}
                    >
                      {q.unitCost === null ? "Informar preço" : "Alterar"}
                    </button>
                    {q.unitCost !== null && (
                      <button
                        type="button"
                        className="btn small"
                        onClick={() => open({ kind: "order", material: m, quote: q })}
                      >
                        <ShoppingCart />
                        Pedir
                      </button>
                    )}
                  </div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MaterialCard({ props, m, open }: { props: ModuleProps; m: Material; open: Open }) {
  const { project: p, today } = props;
  const { suppliers } = p.planning;
  const cost = materialCost(p, m);
  const { order } = m;
  const stock = inventory(m);
  const late = order && stock.remaining > 0 && today > order.expected;
  const move = (event: Movement["kind"]) => open({ kind: "movement", event, material: m });
  const phase = p.planning.phases.find((f) => f.id === m.phaseId);
  const canRequest = m.quotes.length < suppliers.length;
  return (
    <section className="card stack">
      <div className="row pl-wrap">
        <div className="pl-name">
          <div className="actions">
            <h2>{m.name}</h2>
            <Edit label={m.name} action={() => open({ kind: "material", material: m })} />
          </div>
          <small>
            {phase?.name ?? "Obra inteira"} · {qty(m.quantity)} {m.unit} × {brl(m.unitCost)} · Previsão de{" "}
            {brl(cost.estimated)}
          </small>
        </div>
        <div className="actions">
          {m.reimbursable && <Badge>Reembolsável</Badge>}
          <Badge tone={late ? "danger" : !stock.remaining ? "good" : order ? "info" : "neutral"}>
            {late
              ? "Entrega atrasada"
              : order
                ? stock.remaining
                  ? "A receber"
                  : "Recebido"
                : m.quotes.length
                  ? "Em cotação"
                  : "Planejado"}
          </Badge>
        </div>
      </div>
      {order ? (
        <>
          <div className="pl-values">
            <div>
              <small>
                {cost.party} · {day(order.day)}
              </small>
              <strong>{brl(cost.committed)}</strong>
            </div>
            <div>
              <small>Previsão · {day(order.expected)}</small>
              <strong>
                Faltam {qty(stock.remaining)} {m.unit}
              </strong>
            </div>
            <div>
              <small>Em estoque</small>
              <strong>
                {qty(stock.available)} {m.unit}
              </strong>
            </div>
            <div>
              <small>Consumido</small>
              <strong>
                {qty(stock.used)} {m.unit}
              </strong>
            </div>
            <div>
              <small>Devolvido</small>
              <strong>
                {qty(stock.returned)} {m.unit}
              </strong>
            </div>
          </div>
          {(stock.remaining > 0 || stock.available > 0) && (
            <div className="actions">
              {stock.remaining > 0 && (
                <>
                  <button type="button" className="btn small" onClick={() => move("Recebimento")}>
                    <PackageCheck />
                    Receber
                  </button>
                  <button type="button" className="btn small" onClick={() => open({ kind: "reschedule", material: m })}>
                    <CalendarClock />
                    Reagendar
                  </button>
                </>
              )}
              {stock.available > 0 && (
                <>
                  <button type="button" className="btn small" onClick={() => move("Consumo")}>
                    Registrar consumo
                  </button>
                  <button type="button" className="btn small ghost" onClick={() => move("Devolução")}>
                    <RotateCcw />
                    Devolver
                  </button>
                </>
              )}
            </div>
          )}
          <details className="pl-details">
            <summary>Pedido e movimentações · {brl(cost.actual)} realizado</summary>
            <p className="muted">
              Vencimento em {day(order.due)} · Preço de {brl(order.unitCost)} por {m.unit}
            </p>
            {m.movements.map((e) => (
              <div className="list-row" key={e.id}>
                <div>
                  {e.kind} · {day(e.day)}
                  <small className="pl-sub">{e.note}</small>
                </div>
                <strong>
                  {qty(e.quantity)} {m.unit}
                </strong>
              </div>
            ))}
            <Quotes m={m} suppliers={suppliers} open={open} />
          </details>
        </>
      ) : (
        <>
          <div className="actions">
            {canRequest ? (
              <button type="button" className="btn small" onClick={() => open({ kind: "request", material: m })}>
                <Plus />
                Solicitar cotação
              </button>
            ) : (
              <button type="button" className="btn small" onClick={() => open({ kind: "supplier" })}>
                <Store />
                Novo fornecedor
              </button>
            )}
            <small>
              {canRequest
                ? "Registre as consultas feitas aos fornecedores."
                : "Cadastre um fornecedor para solicitar cotação."}
            </small>
          </div>
          {m.quotes.length > 0 && <Quotes m={m} suppliers={suppliers} open={open} />}
        </>
      )}
    </section>
  );
}

export function Materials(props: ModuleProps) {
  const { project: p } = props;
  const { materials, suppliers } = p.planning;
  const [dialog, open] = useState<Dialog | null>(null);
  const [tab, setTab] = useState("Materiais");
  const list = materials.filter(
    (m) =>
      tab === "Materiais" ||
      (tab === "Cotações" && !m.order) ||
      (tab === "A receber" && m.order && inventory(m).remaining > 0) ||
      (tab === "Estoque" && inventory(m).available > 0),
  );
  const costs = materials.map((m) => materialCost(p, m));
  return (
    <div className="stack pl-page">
      <div className="page-head">
        <div>
          <h1>Materiais</h1>
          <p>Compare cotações e acompanhe a compra até o consumo na obra.</p>
        </div>
        <div className="actions">
          <button type="button" className="btn" onClick={() => open({ kind: "supplier" })}>
            <Store />
            Novo fornecedor
          </button>
          <button type="button" className="btn primary" onClick={() => open({ kind: "material" })}>
            <Plus />
            Novo material
          </button>
        </div>
      </div>
      {materials.length > 0 && (
        <div className="grid3">
          <Metric name="Custo previsto" value={brl(costs.reduce((sum, c) => sum + c.estimated, 0))} />
          <Metric name="Pedidos confirmados" value={brl(costs.reduce((sum, c) => sum + c.committed, 0))} />
          <Metric name="Recebido em obra" value={brl(costs.reduce((sum, c) => sum + c.actual, 0))} />
        </div>
      )}
      <div className="tabs">
        {["Materiais", "Cotações", "A receber", "Estoque", "Fornecedores"].map((t) => (
          <button type="button" key={t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      {tab === "Fornecedores" ? (
        <section className="card">
          {suppliers.length ? (
            suppliers.map((s) => (
              <div key={s.id} className="list-row">
                <div>
                  <strong>{s.name}</strong>
                  <small className="pl-sub">{s.contact || "Sem contato"}</small>
                  <PersonLink props={props} person={"supplier:" + s.id} />
                </div>
                <Edit label={s.name} action={() => open({ kind: "supplier", supplier: s })} />
              </div>
            ))
          ) : (
            <Empty title="Nenhum fornecedor cadastrado" detail="Inclua lojas e prestadores para comparar cotações." />
          )}
        </section>
      ) : list.length ? (
        list.map((m) => <MaterialCard key={m.id} m={m} props={props} open={open} />)
      ) : (
        <div className="card">
          <Empty
            title={materials.length ? "Sem materiais neste filtro" : "Nenhum material planejado"}
            detail={
              materials.length ? undefined : "Cadastre o primeiro item com a quantidade, unidade e custo previsto."
            }
          />
        </div>
      )}
      {dialog && <MaterialsForm props={props} dialog={dialog} close={() => open(null)} />}
    </div>
  );
}
