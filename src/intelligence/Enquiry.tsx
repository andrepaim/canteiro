import { MessageSquareText } from "lucide-react";
import { useEffect, useState } from "react";
import { Directory } from "../connections/Directory.tsx";
import { shift } from "../domain/common.ts";
import type { ModuleProps } from "../domain/types.ts";
import { Field, Modal } from "../ui/common.tsx";
import { api, explain, type Options } from "./fields.tsx";
import { localEnquiry, similarProjects } from "./insights.ts";

type Props = Pick<ModuleProps, "today" | "go" | "send" | "workspace">;
type Lead = ReturnType<typeof localEnquiry>;
export function Enquiry(props: Props) {
  const [visible, toggle] = useState(false);
  return (
    <>
      <button type="button" className="btn" onClick={() => toggle(true)}>
        <MessageSquareText />
        Criar a partir de conversa
      </button>
      {visible && <EnquiryEditor {...props} close={() => toggle(false)} />}
    </>
  );
}
export function EnquiryEditor({
  today,
  go,
  send,
  workspace,
  close,
  initial = "",
}: Props & { close: () => void; initial?: string }) {
  const [opts, setup] = useState<Options>();
  const [source, setSource] = useState(initial);
  const [readChat, setRead] = useState(false);
  const [chat, select] = useState("");
  const [from, start] = useState(shift(today, -6)),
    [to, end] = useState(today);
  const [voice, enable] = useState(false);
  const [lines, show] = useState<string[]>([]);
  const [missing, skip] = useState(0);
  const [busy, wait] = useState(false),
    [error, fail] = useState("");
  const [consent, allow] = useState(false);
  const [lead, preview] = useState<Lead | undefined>(() => (initial ? localEnquiry(initial) : undefined));
  useEffect(() => {
    api<Options>("settings")
      .then(setup)
      .catch(() => setup(undefined));
  }, []);
  const similar = lead ? similarProjects(workspace, lead.client, lead.address, lead.name) : [];
  function update(text: string) {
    allow(false);
    setSource(text);
    fail("");
  }
  async function read() {
    wait(true);
    fail("");
    show([]);
    skip(0);
    try {
      const data = await api<{ lines: string[]; missing: number }>("enquiry", { chat, from, to, audio: voice });
      show(data.lines);
      skip(data.missing);
      if (!data.lines.length) throw Error("Nenhuma mensagem legível neste período.");
    } catch (e) {
      fail(explain(e));
    } finally {
      wait(false);
    }
  }
  async function generate() {
    wait(true);
    fail("");
    try {
      preview(
        consent
          ? await api<Lead>("insights", { mode: "enquiry", text: source, consent: true })
          : localEnquiry(source.trim()),
      );
    } catch (e) {
      fail(explain(e));
    } finally {
      wait(false);
      allow(false);
    }
  }
  return (
    <Modal title="Novo orçamento a partir de conversa" close={close}>
      {!lead ? (
        <div className="stack">
          {opts?.WhatsApp && (
            <details onToggle={(e) => setRead(e.currentTarget.open)}>
              <summary>Selecionar no WhatsApp</summary>
              {readChat && (
                <div className="stack">
                  <Directory
                    demo={false}
                    selected={chat}
                    onSelect={(c) => {
                      if (busy) return;
                      select(c.kind === "contact" ? "" : c.id);
                      show([]);
                      skip(0);
                      fail(c.kind === "contact" ? "Selecione uma conversa sincronizada." : "");
                    }}
                  />
                  <div className="form-grid">
                    <Field label="Desde">
                      <input
                        type="date"
                        disabled={busy}
                        max={today}
                        value={from}
                        onChange={(e) => {
                          start(e.target.value);
                          show([]);
                          skip(0);
                        }}
                      />
                    </Field>
                    <Field label="Até">
                      <input
                        type="date"
                        disabled={busy}
                        max={today}
                        value={to}
                        onChange={(e) => {
                          end(e.target.value);
                          show([]);
                          skip(0);
                        }}
                      />
                    </Field>
                  </div>
                  {opts.voice && (
                    <label className="actions">
                      <input
                        type="checkbox"
                        disabled={busy}
                        checked={voice}
                        onChange={(e) => {
                          enable(e.target.checked);
                          show([]);
                          skip(0);
                        }}
                      />
                      Baixar temporariamente e transcrever áudios no servidor
                    </label>
                  )}
                  <button type="button" className="btn" disabled={!chat || busy || !from || !to} onClick={read}>
                    Ler mensagens
                  </button>
                  {missing > 0 && <small>{missing} sem texto ou transcrição disponível.</small>}
                  <div className="stack" style={{ maxHeight: "28vh", overflow: "auto" }}>
                    {lines.map((line, i) => (
                      <button
                        className="btn small"
                        style={{ height: "auto", whiteSpace: "normal", textAlign: "left", overflowWrap: "anywhere" }}
                        type="button"
                        key={line + String(i)}
                        disabled={source.length + line.length + (source ? 1 : 0) > 4000}
                        onClick={() => update([source, line].filter(Boolean).join("\n"))}
                      >
                        + {line}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </details>
          )}
          <Field
            label="Pedido do cliente"
            hint={`Cole o pedido ou escolha os trechos. ${source.length} de 4.000 caracteres.`}
          >
            <textarea
              rows={6}
              maxLength={4000}
              disabled={busy}
              placeholder={"Cliente · nome da pessoa\nEndereço · local da obra\nReforma do banheiro de 6 m²"}
              value={source}
              onChange={(e) => update(e.target.value)}
            />
          </Field>
          {opts?.model && (
            <label className="actions">
              <input type="checkbox" disabled={busy} checked={consent} onChange={(e) => allow(e.target.checked)} />
              Autorizo enviar o pedido acima à OpenAI, incluindo os dados pessoais nele.
            </label>
          )}
          {error && <p role="alert">{error}</p>}
          <button type="button" className="btn primary" disabled={busy || !source.trim()} onClick={generate}>
            {busy ? "Lendo…" : consent ? "Preparar com OpenAI" : "Preparar localmente"}
          </button>
        </div>
      ) : (
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            const values = Object.fromEntries(new FormData(e.currentTarget));
            if (await send("project.new", { ...values, status: "Orçamento" })) close();
          }}
        >
          <p>Confira os dados e ajuste as datas sugeridas antes de criar a obra em orçamento.</p>
          <Field label="Nome da obra">
            <input
              required
              name="name"
              maxLength={180}
              value={lead.name}
              onChange={(e) => preview({ ...lead, name: e.target.value })}
            />
          </Field>
          <Field label="Cliente">
            <input
              required
              name="client"
              maxLength={180}
              value={lead.client}
              onChange={(e) => preview({ ...lead, client: e.target.value })}
            />
          </Field>
          <Field label="Endereço">
            <input
              name="address"
              maxLength={350}
              value={lead.address}
              onChange={(e) => preview({ ...lead, address: e.target.value })}
            />
          </Field>
          <div className="form-grid">
            <Field label="Início">
              <input required type="date" name="start" defaultValue={today} />
            </Field>
            <Field label="Término previsto">
              <input required type="date" name="end" defaultValue={shift(today, 60)} />
            </Field>
          </div>
          <Field label="Escopo inicial">
            <textarea required name="description" rows={4} maxLength={4000} defaultValue={lead.description} />
          </Field>
          {lead.questions.length > 0 && (
            <div>
              <h3>A esclarecer</h3>
              {lead.questions.map((q) => (
                <p key={q}>{q}</p>
              ))}
            </div>
          )}
          {similar.length > 0 && (
            <div className="stack">
              <strong>Confira possíveis obras existentes</strong>
              {similar.map((p) => (
                <button
                  type="button"
                  className="btn"
                  key={p.id}
                  onClick={() => {
                    close();
                    go("summary", p.id);
                  }}
                >
                  Abrir {p.name}
                </button>
              ))}
            </div>
          )}
          <div className="actions">
            <button type="button" className="btn" onClick={() => preview(undefined)}>
              Editar pedido
            </button>
            <button type="submit" className="btn primary">
              Criar obra em orçamento
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
