import { useState } from "react";
import { samplePhoto, similar } from "../automation/photos.ts";
import { day } from "../domain/common.ts";
import type { ModuleProps, Suggestion } from "../domain/types.ts";
import { Badge, Field, Modal } from "../ui/common.tsx";
import { openFollowups } from "./model.ts";
import { diaryDraft } from "./operations.ts";

type Followup = Extract<Suggestion, { kind: "followup" }>;
export function FollowupFields({ value: f, set }: { value: Followup; set: (f: Followup) => void }) {
  return (
    <>
      <Field label="Classificação">
        <select value={f.category} onChange={(e) => set({ ...f, category: e.target.value as Followup["category"] })}>
          <option>Providência</option>
          <option>Decisão</option>
          <option>Informação</option>
        </select>
      </Field>
      <Field label="Responsável">
        <input maxLength={180} value={f.owner} onChange={(e) => set({ ...f, owner: e.target.value })} />
      </Field>
      <Field label="Rever em">
        <input type="date" value={f.due} onChange={(e) => set({ ...f, due: e.target.value })} />
      </Field>
      <Field label="Assunto">
        <input required maxLength={180} value={f.title} onChange={(e) => set({ ...f, title: e.target.value })} />
      </Field>
      <div className="full">
        <Field label="Detalhes" hint="Acompanhamentos não impedem a entrega da obra.">
          <textarea
            rows={3}
            required
            maxLength={1000}
            value={f.detail}
            onChange={(e) => set({ ...f, detail: e.target.value })}
          />
        </Field>
      </div>
    </>
  );
}

export function Followups({ project: p, today, send }: ModuleProps) {
  const open = openFollowups(p);
  const closed = p.inbox.followups?.filter((f) => f.done) ?? [];
  const issues = p.site.issues.filter((i) => !i.resolved);
  const [edit, set] = useState<{ id: string; suggestion: Followup }>();
  const [busy, wait] = useState(false);
  if (!open.length && !issues.length && !closed.length) return null;
  return (
    <section className="card stack">
      <h3>Acompanhamentos ({open.length})</h3>
      {open.map((f) => {
        const entry = p.inbox.entries.find((e) => e.id === f.entryId);
        return (
          <div key={f.id} className="row">
            <div>
              <Badge tone={f.due && f.due <= today ? "warn" : "info"}>{f.category}</Badge>
              <strong> {f.title}</strong>
              <p>{f.detail}</p>
              <small>{[f.owner, f.due && "Rever em " + day(f.due)].filter(Boolean).join(" · ")}</small>
              {(entry || f.files.length > 0) && (
                <details>
                  <summary>Origem</summary>
                  {entry && (
                    <p>
                      {entry.author} · {day(entry.day)} · {entry.text}
                    </p>
                  )}
                  {p.files
                    .filter((file) => f.files.includes(file.id))
                    .map((file) => (
                      <a key={file.id} href={`/api/files/${p.id}/${file.id}`} target="_blank" rel="noreferrer">
                        {file.name}
                      </a>
                    ))}
                </details>
              )}
            </div>
            <button type="button" className="btn small" onClick={() => send("ai.finish", { id: f.id })}>
              Encerrar acompanhamento
            </button>
          </div>
        );
      })}
      {!!closed.length && (
        <details>
          <summary>Encerrados ({closed.length})</summary>
          {closed.map((f) => (
            <p key={f.id}>
              {f.title} · {f.detail}
            </p>
          ))}
        </details>
      )}
      {!!issues.length && (
        <details>
          <summary>Reclassificar pendência da entrega</summary>
          <p>Use para cotações, decisões e outros assuntos que não são defeitos da obra.</p>
          {issues.map((i) => (
            <div className="row" key={i.id}>
              <span>{i.title}</span>
              <button
                type="button"
                className="btn small"
                onClick={() =>
                  set({
                    id: i.id,
                    suggestion: {
                      kind: "followup",
                      title: i.title,
                      detail: i.detail.slice(0, 1000),
                      owner: i.owner,
                      due: i.due,
                      category: "Providência",
                    },
                  })
                }
              >
                Reclassificar
              </button>
            </div>
          ))}
        </details>
      )}
      {edit && (
        <Modal title="Mover para acompanhamento" close={() => set(undefined)}>
          <form
            className="form-grid"
            onSubmit={async (e) => {
              e.preventDefault();
              wait(true);
              if (await send("ai.reclassify", edit)) set(undefined);
              wait(false);
            }}
          >
            <p className="full">A pendência original ficará resolvida no histórico e deixará de bloquear a entrega.</p>
            <FollowupFields value={edit.suggestion} set={(suggestion) => set({ ...edit, suggestion })} />
            <button type="submit" disabled={busy} className="btn primary full">
              Confirmar reclassificação
            </button>
          </form>
        </Modal>
      )}
    </section>
  );
}

export function DiaryDraft(props: ModuleProps) {
  const [open, show] = useState(false);
  return (
    <>
      <div className="card row">
        <div>
          <h3>Resumo do dia</h3>
          <small>Reúna apontamentos, entregas, fotos e relatos em um registro privado.</small>
        </div>
        <button type="button" className="btn" onClick={() => show(true)}>
          Preparar diário
        </button>
      </div>
      {open && <DiaryEditor {...props} initialDate={props.today} close={() => show(false)} />}
    </>
  );
}
export function DiaryEditor(props: ModuleProps & { initialDate: string; close: () => void }) {
  const [date, choose] = useState(props.initialDate);
  return (
    <Modal title="Preparar diário privado" close={props.close}>
      <Field label="Dia da obra">
        <input type="date" required max={props.today} value={date} onChange={(e) => choose(e.target.value)} />
      </Field>
      {date && date <= props.today && <Draft key={date} {...props} date={date} />}
    </Modal>
  );
}

function Draft({ project: p, send, date, close }: ModuleProps & { date: string; close: () => void }) {
  const [draft] = useState(() => diaryDraft(p, date));
  const [photos, sample] = useState<Record<string, number[]>>({});
  const [text, edit] = useState(draft.text);
  const [next, plan] = useState(draft.next);
  const [files, attach] = useState<string[]>([]);
  const [busy, wait] = useState(false);
  const [added, mark] = useState<string[]>([]);
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        wait(true);
        if (await send("site.note", { day: date, text, next, files, published: false })) close();
        wait(false);
      }}
    >
      {p.site.notes.some((n) => n.day === date) && (
        <small>Já há um registro neste dia. Confira se há repetições.</small>
      )}
      {text.length > 4000 && <p role="alert">Reduza o registro para 4.000 caracteres.</p>}
      <Field label="Atividades">
        <textarea rows={6} required maxLength={4000} value={text} onChange={(e) => edit(e.target.value)} />
      </Field>
      {!!draft.messages.length && (
        <details>
          <summary>Relatos do WhatsApp ({draft.messages.length})</summary>
          {draft.messages.map((m) => {
            const line = `Relato de ${m.author} · ${m.text}`;
            const merged = [text, line].filter(Boolean).join("\n");
            return (
              <div className="row" key={m.ref}>
                <p>{line}</p>
                <button
                  className="btn small"
                  type="button"
                  disabled={merged.length > 4000 || added.includes(m.ref)}
                  onClick={() => {
                    edit(merged);
                    mark([...added, m.ref]);
                  }}
                >
                  Incluir relato
                </button>
              </div>
            );
          })}
        </details>
      )}
      {!!draft.photos.length && (
        <details>
          <summary>
            Fotos do dia ({files.length} de {draft.photos.length})
          </summary>
          {draft.photos.map((f) => (
            <label className="row" key={f.id}>
              <input
                type="checkbox"
                checked={files.includes(f.id)}
                disabled={files.length >= 20 && !files.includes(f.id)}
                onChange={(e) => attach(e.target.checked ? [...files, f.id] : files.filter((i) => i !== f.id))}
              />
              <img
                src={`/api/files/${p.id}/${f.id}`}
                alt=""
                onLoad={(e) => {
                  const value = samplePhoto(e.currentTarget);
                  sample((prev) => ({ ...prev, [f.id]: value }));
                }}
                width={84}
                height={70}
                style={{ objectFit: "cover" }}
                loading="lazy"
              />
              <span>
                {f.name}
                {draft.photos
                  .slice(0, draft.photos.indexOf(f))
                  .some((other) => similar(photos[f.id] ?? [], photos[other.id] ?? [])) && (
                  <Badge tone="info">Parecida com uma foto anterior</Badge>
                )}
              </span>
            </label>
          ))}
        </details>
      )}
      <Field label="Próximos passos">
        <textarea rows={2} maxLength={2000} value={next} onChange={(e) => plan(e.target.value)} />
      </Field>
      <small>Revise relatos, nomes e fotos. O registro só aparecerá ao cliente se você publicar depois.</small>
      <button className="btn primary" type="submit" disabled={busy || !text.trim() || text.length > 4000}>
        Salvar registro privado
      </button>
    </form>
  );
}
