import { useState } from "react";
import { brl, day, money } from "../domain/common.ts";
import type { ModuleProps, Project } from "../domain/types.ts";
import { Badge, Empty, Field, Modal } from "../ui/common.tsx";
import { manualMatches } from "./accounting.ts";
import { total } from "./contracts.ts";
import { compareAccounts, matchEvidence, otherProjects, pendingBank } from "./reconcile.ts";
import { Attachment } from "./Shared.tsx";

type Pending = ReturnType<typeof pendingBank>[number];
type ReviewProps = ModuleProps & { entry: Pending; close: () => void };

function toggle(selected: string[], key: string) {
  return selected.includes(key) ? selected.filter((id) => id !== key) : [...selected, key];
}
const reais = (amount: number) => (amount ? (amount / 100).toFixed(2).replace(".", ",") : "");
function cents(text: string) {
  try {
    return money(text);
  } catch {
    return 0;
  }
}

function Sources({
  project: p,
  entry,
  fileIds,
  messageRefs,
  setFiles,
  setMessages,
}: {
  project: Project;
  entry: Pending;
  fileIds: string[];
  messageRefs: string[];
  setFiles: (a: string[]) => void;
  setMessages: (a: string[]) => void;
}) {
  const { files, messages } = matchEvidence(p, entry.original);
  const rest = p.files.filter((f) => !files.some((t) => t.file.id === f.id));
  return (
    <div className="stack">
      <div>
        <h3>Documentos e conversas</h3>
        <small>Marque as evidências que deseja guardar com a baixa. Os vínculos ficam privados.</small>
      </div>
      {!files.length && !messages.length && (
        <p className="muted">Nenhuma evidência encontrada por valor, pessoa ou conta.</p>
      )}
      {files.map(({ file, reason, conflict }) => (
        <div key={file.id}>
          <label>
            <input
              type="checkbox"
              checked={fileIds.includes(file.id)}
              onChange={() => setFiles(toggle(fileIds, file.id))}
            />
            {file.intake?.category} · v{file.intake?.version} · {day(file.day)}
          </label>
          <Attachment p={p} id={file.id} />
          <p>
            {file.intake?.party} {file.intake?.amount != null && brl(file.intake.amount)}
          </p>
          <small>{file.intake?.description}</small>
          <div>
            <Badge tone={conflict ? "warn" : "info"}>{reason}</Badge>
          </div>
        </div>
      ))}
      {messages.map(({ message, reason }) => (
        <label key={message.ref}>
          <input
            type="checkbox"
            checked={messageRefs.includes(message.ref)}
            onChange={() => setMessages(toggle(messageRefs, message.ref))}
          />
          WhatsApp · {message.author} · {day(message.day)} · {reason}
          <small>
            {message.source?.transcript ? "Áudio transcrito · " : ""}
            {message.text}
          </small>
        </label>
      ))}
      {rest.length > 0 && (
        <details>
          <summary>Outros arquivos desta obra ({rest.length})</summary>
          {rest.map((f) => (
            <div className="actions" key={f.id}>
              <label>
                <input
                  type="checkbox"
                  checked={fileIds.includes(f.id)}
                  onChange={() => setFiles(toggle(fileIds, f.id))}
                />
                Vincular
              </label>
              <Attachment p={p} id={f.id} />
            </div>
          ))}
        </details>
      )}
    </div>
  );
}

function Review({ project: p, entry, workspace, send, close }: ReviewProps) {
  const bank = entry.original;
  const { parts, eligible, manual, reason, partialManual } = compareAccounts(p, bank);
  const alternatives = otherProjects(workspace, p, bank);
  const [allocations, edit] = useState(() =>
    (parts.length ? parts : [{ targetId: "", amount: bank.amount }]).map((t) => ({
      key: crypto.randomUUID(),
      target: t.targetId,
      text: reais(t.amount),
    })),
  );
  const [fileIds, setFiles] = useState<string[]>([]);
  const [messageRefs, setMessages] = useState<string[]>([]);
  const [to, choose] = useState("");
  const [busy, wait] = useState(false);
  const totalParts = total(allocations.map((a) => cents(a.text)));
  const remaining = bank.amount - totalParts;
  const invalid =
    !!remaining ||
    allocations.some((a) => !a.target || !cents(a.text) || (a.target === "extra" && allocations.length !== 1)) ||
    new Set(allocations.map((a) => a.target)).size !== allocations.length;
  const change = (key: string, next: { target?: string; text?: string }) =>
    edit(allocations.map((a) => (a.key === key ? { ...a, ...next } : a)));
  async function save() {
    if (busy || (!to && invalid)) return;
    wait(true);
    try {
      const id = entry.id;
      if (
        await send(
          to ? "finance.transfer" : "finance.reconcile",
          to
            ? { id, to }
            : {
                id,
                fileIds,
                messageRefs,
                parts: allocations.map((a) => ({
                  targetId: a.target === "extra" ? "" : a.target,
                  amount: cents(a.text),
                })),
              },
        )
      )
        close();
    } finally {
      wait(false);
    }
  }
  return (
    <Modal close={close} title="Conciliar movimento do Saldo">
      <form
        className="stack fin-review"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="fin-hint">
          <strong>
            {bank.direction === "in" ? "Entrada" : "Saída"} de {brl(bank.amount)} · {bank.party}
          </strong>
          <p>
            {day(bank.day)} · {bank.memo}
          </p>
          <small>{bank.sourceId}</small>
          {entry.context && <small>{entry.context}</small>}
        </div>
        {alternatives.length > 0 && (
          <p className="negative">
            Também há registros dessa contraparte em {alternatives.map((job) => job.name).join(", ")}. Confira a obra.
          </p>
        )}
        {workspace.projects.length > 1 && (
          <Field label="Obra do movimento">
            <select value={to} onChange={(e) => choose(e.target.value)}>
              {workspace.projects.map((job) => (
                <option value={job.id === p.id ? "" : job.id} key={job.id}>
                  {job.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        {to ? (
          <p>
            O movimento continuará pendente na outra obra. Documentos e conversas permanecem aqui. Nenhuma baixa será
            registrada.
          </p>
        ) : (
          <>
            <div>
              <h3>{reason}</h3>
              <small>
                {manual.length
                  ? "O vínculo reutiliza o registro existente sem somar o valor novamente."
                  : "Revise as contas e os valores antes de registrar a baixa."}
              </small>
            </div>
            {partialManual.map((item) => (
              <small key={item.id}>
                Baixa manual · {eligible.find((a) => a.id === item.targetId)?.name} · {brl(item.amount)} em{" "}
                {day(item.day)}
              </small>
            ))}
            {allocations.map((a, i) => {
              const target = eligible.find((t) => t.id === a.target);
              const amount = cents(a.text);
              const existing = target && manualMatches(p, { ...bank, amount }, target.id).length;
              return (
                <div key={a.key} className="fin-allocation">
                  <Field label={`Conta ${i + 1}`}>
                    <select required value={a.target} onChange={(e) => change(a.key, { target: e.target.value })}>
                      <option value="">Escolha a conta</option>
                      {eligible.map((t) => (
                        <option
                          value={t.id}
                          key={t.id}
                          disabled={allocations.some((b) => b.key !== a.key && b.target === t.id)}
                        >
                          {t.name} · {t.party} · {brl(t.open)} em aberto
                        </option>
                      ))}
                      {!manual.length && allocations.length === 1 && (
                        <option value="extra">
                          {bank.direction === "out" ? "Nova despesa já paga" : "Recebimento do cliente"}
                        </option>
                      )}
                    </select>
                  </Field>
                  <Field label={`Valor ${i + 1} (R$)`}>
                    <input
                      required
                      inputMode="decimal"
                      value={a.text}
                      onChange={(e) => change(a.key, { text: e.target.value })}
                    />
                  </Field>
                  {target && (
                    <small className="full">
                      {existing
                        ? "Baixa manual compatível"
                        : amount > target.open
                          ? "Valor acima do saldo em aberto"
                          : `Saldo após a baixa · ${brl(target.open - amount)}`}
                    </small>
                  )}
                  {allocations.length > 1 && (
                    <button
                      className="btn small"
                      type="button"
                      onClick={() => edit(allocations.filter((b) => b.key !== a.key))}
                    >
                      Remover parte
                    </button>
                  )}
                </div>
              );
            })}
            <div className="row">
              <strong aria-live="polite" className={remaining ? "negative" : "positive"}>
                {remaining > 0
                  ? `Faltam ${brl(remaining)}`
                  : remaining < 0
                    ? `Excedente de ${brl(-remaining)}`
                    : `Total distribuído · ${brl(totalParts)}`}
              </strong>
              {!manual.length &&
                allocations.length < Math.min(20, eligible.length) &&
                !allocations.some((a) => a.target === "extra") && (
                  <button
                    className="btn small"
                    type="button"
                    onClick={() =>
                      edit([
                        ...allocations,
                        { target: "", key: crypto.randomUUID(), text: reais(Math.max(0, remaining)) },
                      ])
                    }
                  >
                    Dividir entre contas
                  </button>
                )}
            </div>
            <Sources
              project={p}
              entry={entry}
              fileIds={fileIds}
              messageRefs={messageRefs}
              setFiles={setFiles}
              setMessages={setMessages}
            />
            <small>O valor, a data e a contraparte vêm do extrato. Esta operação não movimenta dinheiro.</small>
          </>
        )}
        <div className="actions fin-submit">
          <button type="button" className="btn" disabled={busy} onClick={close}>
            Voltar
          </button>
          <button type="submit" className="btn primary" disabled={busy || (!to && invalid)}>
            {to ? "Mover para revisão" : "Confirmar conciliação"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function Reconciliation(props: ModuleProps) {
  const { project: p, workspace, go } = props;
  const list = pendingBank(p);
  const [id, select] = useState("");
  const entry = list.find((e) => e.id === id);
  const rows = list
    .map((e) => {
      const { parts, reason } = compareAccounts(p, e.original);
      const { files, messages } = matchEvidence(p, e.original);
      const other = otherProjects(workspace, p, e.original).length;
      const warning = other > 0 || parts.length !== 1 || files.some((f) => f.conflict);
      return { e, reason, files, messages, other, warning };
    })
    .sort((a, b) => Number(b.warning) - Number(a.warning) || b.e.day.localeCompare(a.e.day));
  return (
    <section className="card stack fin-review">
      <div className="row">
        <div>
          <h2>Conciliação do Saldo</h2>
          <p className="muted">Movimentos pendentes desta obra. Confira primeiro as divergências.</p>
        </div>
        <button type="button" className="btn small" onClick={() => go("inbox")}>
          Abrir caixa de entrada
        </button>
      </div>
      {!rows.length && (
        <Empty
          title="Nenhum movimento pendente"
          detail="Importe o extrato pela caixa de entrada para comparar com contas, arquivos e mensagens."
        />
      )}
      {rows.map(({ e, reason, files, messages, other, warning }) => (
        <div className="list-row" key={e.id}>
          <div>
            <Badge tone={warning ? "warn" : "info"}>{other ? "Conferir obra" : reason}</Badge>
            <h3>
              {e.original.party} · {brl(e.original.amount)}
            </h3>
            <p>
              {day(e.day)} · {e.original.direction === "in" ? "Entrada" : "Saída"} · {e.original.memo}
            </p>
            <small>
              {files.length} arquivos · {messages.length} mensagens{" "}
              {files.some((f) => f.conflict) && "· Verifique divergências"}
            </small>
          </div>
          <button className="btn small" type="button" onClick={() => select(e.id)}>
            Conferir movimento
          </button>
        </div>
      ))}
      {entry && <Review {...props} key={entry.id} entry={entry} close={() => select("")} />}
    </section>
  );
}

export function ReviewEvidence({ p, sourceId }: { p: Project; sourceId: string }) {
  const review = p.finance.reviews?.find((r) => r.sourceId === sourceId);
  if (!review) return null;
  const messages = review.messages;
  return (
    <details>
      <summary>
        Conciliação · {review.paymentIds.length} {review.paymentIds.length === 1 ? "conta" : "contas"}
      </summary>
      <small>Conferido em {day(review.when.slice(0, 10))}</small>
      {review.fileIds.map((id) => (
        <Attachment key={id} p={p} id={id} />
      ))}
      {messages.map((m) => (
        <p key={m.ref}>
          {day(m.day)} · {m.author} · {m.text}
        </p>
      ))}
    </details>
  );
}
