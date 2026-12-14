import { type ReactNode, useState } from "react";
import { brl, money } from "../domain/common.ts";
import type { ModuleProps, Project, Send } from "../domain/types.ts";
import { phases } from "../planning/model.ts";
import { Field, Modal } from "../ui/common.tsx";
export type FormProps = ModuleProps & { close: () => void };
export type Reader = (key: string) => string;
export function Form({
  close,
  send,
  title,
  children,
  action,
  submit = "Salvar",
}: {
  close: () => void;
  send: Send;
  title: string;
  children: ReactNode;
  action: (read: Reader) => [string, unknown];
  submit?: string;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={title} close={close}>
      <form
        className="form-grid"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          setError("");
          try {
            const data = new FormData(e.currentTarget);
            const [command, input] = action((k) => String(data.get(k) ?? "").trim());
            if (await send(`finance.${command}`, input)) close();
          } catch {
            setError("Confira os valores informados. Use 1.250,50 para valores em reais.");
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
        <div className="actions full fin-submit">
          <button type="button" className="btn" onClick={close}>
            Cancelar
          </button>
          <button type="submit" disabled={busy} className="btn primary">
            {submit}
          </button>
        </div>
      </form>
    </Modal>
  );
}
export function Cash({
  label,
  name,
  value,
  required = true,
}: {
  label: string;
  name: string;
  value?: number;
  required?: boolean;
}) {
  return (
    <Field label={label}>
      <input
        name={name}
        inputMode="decimal"
        placeholder="0,00"
        required={required}
        defaultValue={value === undefined ? "" : (value / 100).toFixed(2).replace(".", ",")}
      />
    </Field>
  );
}
export function decimal(input: string) {
  return Number(input.replace(",", "."));
}
export function readMoney(text: string) {
  return money(text || "0");
}
export function Stat({
  label,
  value,
  hint,
  tone = "",
}: {
  label: string;
  value: number | string;
  hint?: string;
  tone?: string;
}) {
  return (
    <div className="card stat">
      <span>{label}</span>
      <strong className={tone}>{typeof value === "number" ? brl(value) : value}</strong>
      {hint && <small className="muted">{hint}</small>}
    </div>
  );
}
export function Phase({ p, id }: { p: Project; id?: string }) {
  return (
    <Field label="Etapa">
      <select name="phaseId" defaultValue={id}>
        <option value="">Geral</option>
        {phases(p).map((t) => (
          <option value={t.id} key={t.id}>
            {t.name}
          </option>
        ))}
      </select>
    </Field>
  );
}
export function Evidence({ p, id }: { p: Project; id?: string }) {
  return (
    <div className="full">
      <Field label="Comprovante interno" hint="Selecione um arquivo da obra.">
        <select name="fileId" defaultValue={id}>
          <option value="">Sem anexo</option>
          {p.files.map((t) => (
            <option value={t.id} key={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </Field>
    </div>
  );
}
export function Attachment({ p, id }: { p: Project; id: string }) {
  const file = p.files.find((t) => t.id === id);
  return file ? (
    <a className="fin-file" href={`/api/files/${p.id}/${file.id}`} target="_blank" rel="noreferrer">
      {file.name}
    </a>
  ) : null;
}
export function Proof() {
  return (
    <div className="full">
      <Field label="Comprovação da decisão" hint="Referência interna da mensagem, reunião ou assinatura.">
        <input name="evidence" maxLength={180} required />
      </Field>
    </div>
  );
}
export function pct(n: number) {
  return `${n.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
}
