import { ClipboardList, X } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
export function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null),
    uid = useId();
  const [error, setError] = useState("");
  useEffect(() => {
    const alert = (e: Event) => {
      setError((e as CustomEvent<string>).detail);
      ref.current?.scrollTo(0, 0);
    };
    window.addEventListener("saveerror", alert);
    return () => window.removeEventListener("saveerror", alert);
  }, []);
  useEffect(() => {
    const modal = ref.current;
    modal?.showModal();
    return () => modal?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={uid}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="modal-head">
        <h2 id={uid}>{title}</h2>
        <button type="button" className="btn ghost icon-btn" aria-label="Fechar" onClick={close}>
          <X />
        </button>
      </div>
      <div className="modal-content">
        {error && (
          <p role="alert" className="inline-error">
            {error}
          </p>
        )}
        {children}
      </div>
    </dialog>
  );
}
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: each caller supplies its input as children
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}
export function Empty({ title, detail, children }: { title: string; detail?: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <ClipboardList size={30} />
      <h3>{title}</h3>
      {detail && <p>{detail}</p>}
      {children}
    </div>
  );
}
export function Badge({
  tone = "neutral",
  children,
}: {
  tone?: "good" | "warn" | "danger" | "info" | "neutral";
  children: ReactNode;
}) {
  return <span className={"badge " + tone}>{children}</span>;
}
