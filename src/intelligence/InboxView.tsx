import { ArrowDownToLine, Check, FileText, Inbox, MessageSquare, Wallet } from "lucide-react";
import { useState } from "react";
import { brl, day } from "../domain/common.ts";
import type { Project, Suggestion } from "../domain/types.ts";
import { targets } from "../finance/model.ts";
import { deliveryReplies } from "../inbox/delivery.ts";
import { tasks } from "../planning/model.ts";
import { AgentInbox } from "../ui/Agent.tsx";
import { Badge, Empty, Field, Modal } from "../ui/common.tsx";
import { Currency, NumberInput, type Props, Text } from "./fields.tsx";
import { Import } from "./Import.tsx";
import { describeSuggestion, labels } from "./intake.ts";
import { type Entry, pending, relatedFiles } from "./model.ts";
import { DelayImpact, OperationalReview } from "./OperationalReview.tsx";
import { Followups } from "./Operations.tsx";
import { Message } from "./Triage.tsx";

function Evidence({ entry: e, p }: { entry: Entry; p: Project }) {
  const files = relatedFiles(p, e);
  const reconciliation = e.origin === "Saldo" ? p.finance.reviews?.find((r) => r.entryId === e.id) : undefined;
  return (
    <div className="ai-evidence">
      <div className="actions">
        <strong>{e.origin}</strong>{" "}
        <small>
          {e.author} · {day(e.day)}
        </small>
      </div>
      {e.source?.transcript && <Badge tone="info">Transcrição automática</Badge>}
      <p>{e.text}</p>
      {!!e.supporting?.length && (
        <details>
          <summary>Mensagens relacionadas ({e.supporting.length})</summary>
          {p.inbox.messages
            ?.filter((m) => e.supporting?.includes(m.ref))
            .map((m) => (
              <Message key={m.ref} message={m} />
            ))}
        </details>
      )}
      {!!e.relatedMessages?.length && (
        <details>
          <summary>Referências da investigação</summary>
          {e.relatedMessages.map((ref) => {
            const message =
              p.inbox.messages?.find((m) => m.ref === ref) ?? p.automation?.queue?.find((m) => m.ref === ref);
            return (
              <p key={ref}>
                {message
                  ? [day(message.day), message.author, message.text].join(" · ")
                  : "Mensagem indisponível na fila temporária."}
              </p>
            );
          })}
        </details>
      )}
      {e.context && <small>{e.context}</small>}
      {files.map((file) => (
        <a key={file.id} href={`/api/files/${p.id}/${file.id}`} target="_blank" rel="noreferrer">
          <FileText size={14} /> {file.name}
        </a>
      ))}
      {reconciliation && (
        <details>
          <summary>Conciliação · {reconciliation.paymentIds.length} baixas</summary>
          {reconciliation.messages.map((m) => (
            <p key={m.ref}>
              {m.author} · {day(m.day)} · {m.text}
            </p>
          ))}
          {p.files
            .filter((f) => reconciliation.fileIds.includes(f.id))
            .map((f) => (
              <a key={f.id} href={`/api/files/${p.id}/${f.id}`} target="_blank" rel="noreferrer">
                {f.name}
              </a>
            ))}
        </details>
      )}
      <small>Ref. {e.ref}</small>
    </div>
  );
}

function Edit({
  p,
  s,
  set,
  today,
  bank,
  investigation,
}: {
  bank: boolean;
  investigation: boolean;
  p: Project;
  s: Suggestion;
  set: (s: Suggestion) => void;
  today: string;
}) {
  switch (s.kind) {
    case "payment": {
      const list = targets(p).filter((t) => t.direction === s.direction && t.open >= s.amount);
      return (
        <>
          <p className="full">
            {describeSuggestion(p, s)} em {day(s.day)}. O extrato permanece intacto.
          </p>
          {bank ? (
            <p className="full">{s.memo}</p>
          ) : (
            <>
              <Text title="Contraparte" value={s.party} set={(party) => set({ ...s, party })} />
              <Text title="Descrição" value={s.memo} set={(memo) => set({ ...s, memo })} />
            </>
          )}
          <div className="full">
            <Field
              label="Vincular ao financeiro"
              hint="Se já houver uma baixa manual compatível, o sistema associa o extrato a ela. Confira valor e contraparte."
            >
              <select
                required={investigation}
                value={investigation && !list.some((t) => t.id === s.targetId) ? "" : s.targetId || ""}
                onChange={(e) => set({ ...s, targetId: e.target.value || undefined })}
              >
                <option value="">
                  {investigation
                    ? "Escolha uma conta para confirmar"
                    : s.direction === "in"
                      ? "Recebimento do cliente"
                      : "Despesa avulsa"}
                </option>
                {!investigation && s.targetId && !list.some((t) => t.id === s.targetId) && (
                  <option value={s.targetId}>Verificar vínculo anterior</option>
                )}
                {list.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} · {t.party} · {brl(t.open)}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </>
      );
    }
    case "progress":
    case "delay":
      return (
        <>
          <Field label="Tarefa">
            <select required value={s.taskId} onChange={(e) => set({ ...s, taskId: e.target.value })}>
              <option value="">Selecione</option>
              {tasks(p).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} · {t.progress}%
                </option>
              ))}
            </select>
          </Field>
          {s.kind === "progress" ? (
            <NumberInput
              title="Avanço (%)"
              value={s.progress}
              min={0}
              max={100}
              set={(progress) => set({ ...s, progress })}
            />
          ) : (
            <Field label="Novo término">
              <input type="date" required value={s.end} onChange={(e) => set({ ...s, end: e.target.value })} />
            </Field>
          )}
        </>
      );
    case "change":
      return (
        <>
          <p className="full">Cria um aditivo em rascunho para revisão antes de compartilhar.</p>
          <Text title="Título do aditivo" value={s.title} set={(title) => set({ ...s, title })} />
          <NumberInput title="Dias adicionais" min={0} value={s.days} set={(days) => set({ ...s, days })} />
          <Currency title="Custo (R$)" value={s.cost} set={(cost) => set({ ...s, cost })} />
          <Currency title="Preço (R$)" value={s.price} set={(price) => set({ ...s, price })} />
        </>
      );
    case "worker":
      return (
        <>
          <Text title="Nome do profissional" value={s.name} set={(name) => set({ ...s, name })} />
          <Currency title="Diária (R$)" value={s.dailyRate} set={(dailyRate) => set({ ...s, dailyRate })} />
        </>
      );
    case "material":
      return (
        <>
          <Text title="Material" value={s.name} set={(name) => set({ ...s, name })} />
          <Text title="Unidade" max={30} value={s.unit} set={(unit) => set({ ...s, unit })} />
          <NumberInput
            title="Quantidade"
            min={0.001}
            max={1000000}
            step={0.001}
            value={s.quantity}
            set={(quantity) => set({ ...s, quantity })}
          />
          <Currency title="Custo unitário (R$)" value={s.unitCost} set={(unitCost) => set({ ...s, unitCost })} />
        </>
      );
    default:
      return <OperationalReview p={p} s={s} set={set} today={today} />;
  }
}

function Review({ entry, close, project, send, today, workspace, go }: Props & { entry: Entry; close: () => void }) {
  const [s, set] = useState(entry.suggestion);
  const [linkedFiles, selectFiles] = useState(entry.fileId ? [entry.fileId] : []);
  const sources = ["issue", "diary", "warranty", "followup"].includes(s.kind) ? relatedFiles(project, entry) : [];
  const [busy, wait] = useState(false);
  async function decide(confirm: boolean) {
    wait(true);
    if (
      await send(confirm ? "ai.confirm" : "ai.reject", {
        id: entry.id,
        ...(confirm ? { suggestion: s, ...(sources.length ? { linkedFiles } : {}) } : {}),
      })
    )
      close();
    wait(false);
  }
  return (
    <Modal title={`Revisar • ${labels[s.kind]}`} close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void decide(true);
        }}
      >
        <Evidence p={project} entry={entry} />
        {!!sources.length && (
          <fieldset className="stack">
            <legend>Anexar ao registro privado</legend>
            {sources.map((f) => (
              <label key={f.id} className="ai-check">
                <input
                  type="checkbox"
                  checked={linkedFiles.includes(f.id)}
                  disabled={linkedFiles.length >= 20 && !linkedFiles.includes(f.id)}
                  onChange={(e) =>
                    selectFiles(e.target.checked ? [...linkedFiles, f.id] : linkedFiles.filter((id) => id !== f.id))
                  }
                />
                {f.name}
              </label>
            ))}
          </fieldset>
        )}
        <div className="form-grid">
          <Edit
            investigation={entry.preparedBy === "agent"}
            bank={entry.origin === "Saldo"}
            p={project}
            today={today}
            s={s}
            set={set}
          />
          {s.kind === "delay" && <DelayImpact p={project} workspace={workspace} s={s} />}
          {s.kind === "payment" && entry.origin === "Saldo" && (
            <button
              type="button"
              className="btn full"
              onClick={() => {
                close();
                go("finance");
              }}
            >
              Conferir documentos e dividir baixa
            </button>
          )}
        </div>
        <div className="row">
          <button className="btn danger" type="button" disabled={busy} onClick={() => decide(false)}>
            Recusar
          </button>
          <button className="btn primary" disabled={busy} type="submit">
            <Check /> Confirmar sugestão
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function InboxView(props: Props & { refresh: () => Promise<void> }) {
  const { project: p } = props;
  const [modal, open] = useState("");
  const [history, set] = useState(false);
  const selected = p.inbox.entries.find((e) => e.id === modal && e.status === "Pendente");
  const entries = p.inbox.entries.filter((e) => (e.status !== "Pendente") === history);
  function close() {
    open("");
  }
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Caixa de entrada</h1>
          <p>Confira mensagens, registros de campo e movimentos bancários antes de aplicá-los.</p>
        </div>
        <div className="actions">
          <button className="btn" type="button" onClick={() => props.go("connections")}>
            Configurar fontes
          </button>
          <button className="btn primary" type="button" onClick={() => open("import")}>
            <ArrowDownToLine /> Importar
          </button>
        </div>
      </div>
      {(p.connections?.chats.some((c) => c.kind !== "contact") || p.connections?.account) && (
        <section className="card row">
          <div>
            <h3>Fontes da obra</h3>
            <p className="muted">
              {[
                ...(p.connections?.chats ?? []).filter((c) => c.kind !== "contact").map((c) => c.name),
                p.connections?.account?.name,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
          <button className="btn" onClick={() => open("linked")}>
            Conferir período
          </button>
        </section>
      )}
      {props.options.demo === false && <AgentInbox {...props} imported={() => set(false)} />}
      {!!p.inbox.messages?.length && (
        <details className="card">
          <summary>Conversas do WhatsApp ({p.inbox.messages.length})</summary>
          <div className="ai-preview stack">
            {p.inbox.messages.map((m) => (
              <Message key={m.ref} message={m} />
            ))}
          </div>
        </details>
      )}
      {deliveryReplies(p).map(({ entry, item }) => (
        <details key={item.ref} className="card">
          <summary>Conferir resposta sobre uma entrega · {day(item.day)}</summary>
          <p>
            {entry.status} · {entry.text}
          </p>
          <p>
            {item.author} · {item.text}
          </p>
          <small>
            Confira a fila e o estoque antes de lançar outra quantidade. A resposta não altera a entrega anterior.
          </small>
        </details>
      ))}
      <Followups {...props} />
      <div className="tabs">
        <button type="button" className={history ? "" : "active"} onClick={() => set(false)}>
          Pendentes ({pending(p)})
        </button>
        <button type="button" className={history ? "active" : ""} onClick={() => set(true)}>
          Histórico
        </button>
      </div>
      <div className="card">
        {!entries.length && (
          <Empty
            title={history ? "Nenhuma decisão registrada" : "Tudo revisado"}
            detail={
              history ? "Suas decisões aparecerão aqui." : "Importe uma conversa, um extrato ou teste com exemplos."
            }
          />
        )}
        {entries.map((e) => {
          const Icon = e.suggestion.kind === "payment" ? Wallet : e.origin === "Campo" ? Inbox : MessageSquare;
          return (
            <article className="list-row ai-entry" key={e.id}>
              <span className="ai-icon">
                <Icon size={20} />
              </span>
              <div>
                <div className="actions">
                  <Badge tone={history ? (e.status === "Confirmada" ? "good" : "neutral") : "info"}>
                    {history ? e.status : labels[e.suggestion.kind]}
                  </Badge>
                  {e.preparedBy === "agent" && <Badge>Agente da obra</Badge>}
                  <small>
                    {e.origin} · {day(e.day)} · {e.author}
                  </small>
                </div>
                <h3>{describeSuggestion(p, e.suggestion)}</h3>
                {history ? (
                  <details>
                    <summary>Ver evidência e decisão</summary>
                    <Evidence entry={e} p={p} />
                    <small>
                      Sugestão original • {describeSuggestion(p, e.original)} ·{" "}
                      {e.decided && new Date(e.decided).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}
                    </small>
                  </details>
                ) : e.suggestion.kind === "issue" || e.suggestion.kind === "followup" ? (
                  e.suggestion.title !== e.suggestion.detail && <p className="muted">{e.suggestion.detail}</p>
                ) : (
                  <p className="muted">{e.text.slice(0, 160)}</p>
                )}
              </div>
              {!history && (
                <button type="button" className="btn small" onClick={() => open(e.id)}>
                  Revisar
                </button>
              )}
            </article>
          );
        })}
      </div>
      {(modal === "import" || modal === "linked") && (
        <Import
          linked={modal === "linked"}
          {...props}
          close={close}
          onDone={() => {
            set(false);
            close();
          }}
        />
      )}
      {selected && <Review {...props} entry={selected} close={close} />}
    </div>
  );
}
