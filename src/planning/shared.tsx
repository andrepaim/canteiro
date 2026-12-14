import { Pencil } from "lucide-react";
import { type ReactNode, useState } from "react";
import { day, money } from "../domain/common.ts";
import type { Send } from "../domain/types.ts";
import { Field, Modal } from "../ui/common.tsx";
import type { Phase } from "./rules.ts";

export const qty = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
export const short = (s: string) => day(s).slice(0, 5);
export const dates = (s: string, e: string) =>
  s === e ? day(s) : `${s.slice(0, 4) === e.slice(0, 4) ? short(s) : day(s)} a ${day(e)}`;
export const field = (data: FormData, key: string) => String(data.get(key) ?? "");
export function price(data: FormData, key: string): number {
  try {
    return money(field(data, key));
  } catch {
    throw new Error("Confira o preço em reais. Use até duas casas decimais.");
  }
}
export function Edit({ label, action }: { label: string; action: () => void }) {
  return (
    <button
      type="button"
      className="btn small ghost"
      onClick={action}
      aria-label={`Editar ${label}`}
      title={`Editar ${label}`}
    >
      <Pencil />
    </button>
  );
}
export function Form({
  send,
  close,
  title,
  command,
  payload,
  children,
  submit = "Salvar",
}: {
  send: Send;
  close: () => void;
  title: string;
  command: string;
  payload: (d: FormData) => unknown;
  children: ReactNode;
  submit?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Modal title={title} close={close}>
      <form
        className="form-grid pl-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          setError("");
          try {
            const input = payload(new FormData(e.currentTarget));
            if (await send(command, input)) close();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Confira os dados.");
          } finally {
            setBusy(false);
          }
        }}
      >
        {children}
        {error && (
          <p className="negative full" role="alert">
            {error}
          </p>
        )}
        <div className="actions full pl-actions">
          <button type="button" className="btn" onClick={close}>
            Cancelar
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            {submit}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function Price({
  label,
  value = 0,
  name = "unitCost",
  locked = false,
}: {
  label: string;
  value?: number;
  name?: string;
  locked?: boolean;
}) {
  return (
    <Field label={label}>
      <input
        name={name}
        readOnly={locked}
        inputMode="decimal"
        placeholder="0,00"
        defaultValue={(value / 100).toFixed(2).replace(".", ",")}
        required
      />
    </Field>
  );
}
export function Quantity({
  value = 1,
  label = "Quantidade",
  locked = false,
  max = 1000000,
}: {
  value?: number;
  label?: string;
  locked?: boolean;
  max?: number;
}) {
  return (
    <Field label={label}>
      <input
        type="number"
        name="quantity"
        step=".001"
        min=".001"
        max={max}
        readOnly={locked}
        required
        defaultValue={value}
      />
    </Field>
  );
}
export function PhaseSelect({ phases, value }: { phases: Phase[]; value?: string }) {
  return (
    <Field label="Etapa">
      <select name="phaseId" defaultValue={value ?? ""}>
        <option value="">Obra inteira</option>
        {phases.map((f) => (
          <option value={f.id} key={f.id}>
            {f.name}
          </option>
        ))}
      </select>
    </Field>
  );
}
export function Reimbursable({ value, locked = false }: { value?: boolean; locked?: boolean }) {
  return (
    <label className="pl-check full">
      {locked && value && <input type="hidden" name="reimbursable" value="yes" />}
      <input type="checkbox" name="reimbursable" defaultChecked={value} disabled={locked} />
      Reembolsável pelo cliente
    </label>
  );
}
export function Metric({ name, value, hint }: { name: string; value: ReactNode; hint?: string }) {
  return (
    <div className="card stat">
      <span>{name}</span>
      <strong>{value}</strong>
      {hint && <small className="muted">{hint}</small>}
    </div>
  );
}
export function Meter({ value }: { value: number }) {
  return (
    <div className="pl-meter">
      <div>
        <span style={{ width: `${value}%` }} />
      </div>
      <strong>{value}%</strong>
    </div>
  );
}
