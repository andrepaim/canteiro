import { Camera, ClipboardCheck, Eye, FileText, LockKeyhole, Plus, Upload } from "lucide-react";
import { useState } from "react";
import { FileInfo, FileReview, useFileModel } from "../automation/FileReview.tsx";
import { Queue } from "../automation/Rules.tsx";
import { day } from "../domain/common.ts";
import type { ModuleProps, Project } from "../domain/types.ts";
import { DiaryDraft, Followups } from "../intelligence/Operations.tsx";
import { phases, tasks } from "../planning/model.ts";
import type { State } from "../ui/api.ts";
import { Badge, Empty, Field, Modal } from "../ui/common.tsx";
import { shareable } from "./model.ts";
import { Preview } from "./Report.tsx";
import "./site.css";

type Props = ModuleProps & {
  state: State;
  upload: (file: File) => Promise<string | undefined>;
  refresh: () => Promise<void>;
};
const titles = {
  note: "Novo registro",
  issue: "Nova pendência",
  resolve: "Resolver pendência",
  warranty: "Nova garantia",
  handover: "Registrar entrega",
};
type Action = keyof typeof titles;
function Attachments({ p, files }: { p: Project; files: string[] }) {
  return (
    <div className="actions">
      {p.files
        .filter((f) => files.includes(f.id))
        .map((f) => {
          const url = "/api/files/" + p.id + "/" + f.id;
          return (
            <a key={f.id} className="site-file" href={url} target="_blank" rel="noreferrer">
              {f.mime.startsWith("image/") ? <img src={url} loading="lazy" alt="" /> : <FileText size={18} />}
              {f.name}
            </a>
          );
        })}
    </div>
  );
}
function Uploads({
  upload,
  after,
  loading,
}: {
  upload: Props["upload"];
  after?: (id: string) => void;
  loading?: (v: boolean) => void;
}) {
  const [busy, set] = useState(false);
  async function load(file?: File) {
    if (!file) return;
    set(true);
    loading?.(true);
    try {
      const id = await upload(file);
      if (id) after?.(id);
    } finally {
      set(false);
      loading?.(false);
    }
  }
  return (
    <div className="stack uploader">
      <div className="actions">
        {[false, true].map((camera) => (
          <label key={String(camera)} className="btn">
            {camera ? (
              <>
                <Camera />
                Tirar foto
              </>
            ) : (
              <>
                <Upload />
                Anexar arquivo
              </>
            )}
            <input
              className="sr-only"
              type="file"
              accept={
                camera ? "image/jpeg,image/png,image/webp" : "image/jpeg,image/png,image/webp,application/pdf,audio/*"
              }
              capture={camera ? "environment" : undefined}
              disabled={busy}
              onChange={(e) => {
                void load(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
        ))}
      </div>
      <small>
        {busy ? "Enviando…" : "JPEG, PNG, WebP, PDF ou áudio até 12 MB. Anexos ficam em Arquivos mesmo ao cancelar."}
      </small>
    </div>
  );
}
function Entry({ kind, props, id, close }: { kind: Action; props: Props; id: string; close: () => void }) {
  const { project: p, today, send, upload } = props;
  const [files, choose] = useState<string[]>([]),
    [loading, wait] = useState(false);
  return (
    <Modal title={titles[kind]} close={close}>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const data = { ...Object.fromEntries(form), id, files, published: form.has("published") };
          if (!loading && (await send("site." + kind, data))) close();
        }}
      >
        {kind === "note" && (
          <>
            <div className="form-grid">
              <Field label="Data">
                <input name="day" type="date" required max={today} defaultValue={today} />
              </Field>
              <Field label="Etapa">
                <select name="phaseId">
                  <option value="">Obra toda</option>
                  {phases(p).map((a) => (
                    <option value={a.id} key={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="O que aconteceu?">
              <textarea
                name="text"
                required
                maxLength={4000}
                placeholder="Serviços, condições, decisões e imprevistos…"
              />
            </Field>
            <Field label="Próximos passos">
              <textarea name="next" maxLength={2000} />
            </Field>
          </>
        )}
        {kind === "issue" && (
          <>
            <Field label="Pendência">
              <input required name="title" maxLength={180} />
            </Field>
            <Field label="Detalhes">
              <textarea required name="detail" maxLength={4000} />
            </Field>
            <div className="form-grid">
              <Field label="Responsável">
                <input name="owner" maxLength={180} />
              </Field>
              <Field label="Prazo ou visita">
                <input type="date" name="due" />
              </Field>
            </div>
          </>
        )}
        {kind === "resolve" && (
          <Field label="Solução">
            <textarea name="resolution" required maxLength={4000} />
          </Field>
        )}
        {kind === "warranty" && (
          <div className="form-grid">
            <Field label="Item em garantia">
              <input name="title" required maxLength={180} />
            </Field>
            <Field label="Fornecedor">
              <input name="provider" required maxLength={180} />
            </Field>
            <Field label="Validade">
              <input type="date" required name="until" />
            </Field>
            <Field label="Lembrete de revisão">
              <input type="date" name="reminder" />
            </Field>
          </div>
        )}
        {kind === "handover" && (
          <>
            <p>
              Conclua as tarefas e resolva as pendências. Depois da entrega, registre visitas e reparos como pós-obra.
            </p>
            <Field label="Data da entrega">
              <input type="date" name="day" min={p.start} max={today} required defaultValue={today} />
            </Field>
            <Field label="Evidência do aceite">
              <textarea
                required
                name="evidence"
                maxLength={4000}
                placeholder="Quando e como o cliente aceitou a obra?"
              />
            </Field>
          </>
        )}
        {kind !== "resolve" && (
          <>
            <Uploads upload={upload} loading={wait} after={(id) => choose((prev) => [...prev, id])} />
            {p.files.length > 0 && (
              <div className="file-picker">
                {p.files.map((f) => (
                  <label key={f.id}>
                    <input
                      type="checkbox"
                      checked={files.includes(f.id)}
                      onChange={(e) => choose(e.target.checked ? [...files, f.id] : files.filter((v) => v !== f.id))}
                    />
                    {f.name}
                  </label>
                ))}
              </div>
            )}
          </>
        )}
        {(kind === "note" || kind === "warranty") && (
          <label>
            <input type="checkbox" name="published" />
            Publicar este registro e seus anexos na área do cliente
          </label>
        )}
        <div className="dialog-actions">
          <button className="btn primary" disabled={loading}>
            {kind === "handover" ? "Confirmar entrega" : "Salvar"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
export function View(props: Props) {
  const { page, project: p, send, upload } = props,
    s = p.site;
  const [kind, show] = useState<Action>(),
    [id, select] = useState("");
  const shared = shareable(p);
  const model = useFileModel();
  const [search, find] = useState("");
  const visible = p.files.filter((f) =>
    [
      f.name,
      f.day,
      f.intake?.description,
      f.intake?.category,
      f.intake?.party,
      ...(f.intake?.authors ?? []),
      p.planning.materials.find((m) => m.id === f.intake?.linked)?.name,
      p.planning.tasks.find((t) => t.id === f.intake?.linked)?.name,
    ]
      .join(" ")
      .toLocaleLowerCase("pt-BR")
      .includes(search.trim().toLocaleLowerCase("pt-BR")),
  );
  const names = phases(p);
  const open = s.issues.filter((a) => !a.resolved).length;
  const unfinished = tasks(p).filter((t) => t.progress < 100).length;
  const add = (kind: Action) => (
    <button className="btn primary" onClick={() => show(kind)}>
      <Plus />
      {titles[kind]}
    </button>
  );
  const toggle = (a: { id: string; published: boolean }) => (
    <button className="btn small" onClick={() => send("site.publish", { id: a.id, published: !a.published })}>
      {a.published ? (
        <>
          <Eye />
          Ocultar do cliente
        </>
      ) : (
        <>
          <LockKeyhole />
          Publicar com anexos
        </>
      )}
    </button>
  );
  if (page === "reports") return <Preview {...props} />;
  return (
    <div className="stack site-view">
      {page === "handover" && <Followups {...props} />}
      {kind && <Entry kind={kind} props={props} id={id} close={() => show(undefined)} />}
      {page === "documents" ? (
        <>
          <div className="page-head">
            <div>
              <h1>Arquivos</h1>
              <p>Comprovantes, fotos, manuais e áudios desta obra.</p>
            </div>
          </div>
          <section className="card stack">
            <Uploads upload={upload} />
            <p className="muted">Somente anexos publicados no diário ou em garantias aparecem na área do cliente.</p>
          </section>
          <Queue {...props} demo={props.state.demo} />
          <FileReview {...props} model={model} />
          {!!p.files.length && (
            <Field label="Buscar arquivos">
              <input
                type="search"
                placeholder="Nome, categoria, fornecedor, descrição ou data"
                value={search}
                onChange={(e) => find(e.target.value)}
              />
            </Field>
          )}
          {!!p.files.length && !visible.length && <p>Nenhum arquivo encontrado.</p>}
          <div className="grid3">
            {visible.map((f) => (
              <div className="card stack" key={f.id}>
                <Attachments p={p} files={[f.id]} />
                <FileInfo {...props} file={f} model={model} />
                <div className="row">
                  <small>
                    {day(f.day)} · {Math.ceil(f.size / 1024)} KB
                  </small>
                  <Badge tone={shared.includes(f.id) ? "info" : "neutral"}>
                    {shared.includes(f.id) ? "Publicado" : "Privado"}
                  </Badge>
                </div>
              </div>
            ))}
          </div>
          {!p.files.length && <Empty title="Nenhum arquivo anexado" />}
        </>
      ) : page === "diary" ? (
        <>
          <div className="page-head">
            <div>
              <h1>Diário de obra</h1>
              <p>Registre a visita de hoje. Escolha o que o cliente poderá ver.</p>
            </div>
            {add("note")}
          </div>
          <DiaryDraft {...props} />
          {!s.notes.length && <Empty title="O diário está vazio" />}
          {s.notes
            .toReversed()
            .sort((a, b) => b.day.localeCompare(a.day))
            .map((n) => (
              <article className="card stack" key={n.id}>
                <div className="row">
                  <div className="actions">
                    <h2>{day(n.day)}</h2>
                    <Badge tone={n.published ? "info" : "neutral"}>{n.published ? "Publicado" : "Privado"}</Badge>
                    <small>{names.find((a) => a.id === n.phaseId)?.name}</small>
                  </div>
                  {toggle(n)}
                </div>
                <p>{n.text}</p>
                {n.next && (
                  <div>
                    <h4>Próximos passos</h4>
                    <p>{n.next}</p>
                  </div>
                )}
                {n.files.length > 0 && <Attachments files={n.files} p={p} />}
              </article>
            ))}
        </>
      ) : (
        <>
          <div className="page-head">
            <div>
              <h1>Entrega e garantias</h1>
              <p>
                {s.handoverDay
                  ? "Entregue em " + day(s.handoverDay)
                  : unfinished + " tarefas e " + open + " pendências em aberto"}
              </p>
            </div>
            {!s.handoverDay && (
              <button className="btn" onClick={() => show("handover")}>
                <ClipboardCheck />
                Registrar entrega
              </button>
            )}
          </div>
          {s.acceptance && (
            <div className="card stack">
              <h2>Aceite registrado</h2>
              <p>{s.acceptance.evidence}</p>
              <Attachments files={s.acceptance.files} p={p} />
            </div>
          )}
          <section className="card">
            <div className="row">
              <h2>Pendências e visitas</h2>
              {add("issue")}
            </div>
            {!s.issues.length && <p className="muted">Nenhuma pendência registrada.</p>}
            {s.issues.toReversed().map((i) => (
              <div key={i.id} className="list-row">
                <div>
                  <div className="actions">
                    <h3>{i.title}</h3>
                    <Badge tone={i.resolved ? "good" : "warn"}>
                      {i.resolved ? "Resolvida" : i.aftercare ? "Pós-obra" : "Em aberto"}
                    </Badge>
                  </div>
                  <small>{[day(i.day), i.owner, i.due && "Prazo " + day(i.due)].filter(Boolean).join(" · ")}</small>
                  <p>{i.detail}</p>
                  <Attachments files={i.files} p={p} />
                  {i.resolved && (
                    <p className="positive">
                      {day(i.resolved)} · {i.resolution}
                    </p>
                  )}
                </div>
                {!i.resolved && (
                  <button
                    className="btn"
                    onClick={() => {
                      select(i.id);
                      show("resolve");
                    }}
                  >
                    Resolver
                  </button>
                )}
              </div>
            ))}
          </section>
          <section className="card">
            <div className="row">
              <h2>Garantias e manuais</h2>
              {add("warranty")}
            </div>
            {!s.warranties.length && <p className="muted">Guarde os termos dos fornecedores e agende revisões.</p>}
            {s.warranties.map((w) => (
              <div key={w.id} className="list-row">
                <div>
                  <h3>
                    {w.title} · {w.provider}
                  </h3>
                  <p>
                    Até {day(w.until)} {w.reminder && " · Revisão em " + day(w.reminder)}
                  </p>
                  <Attachments files={w.files} p={p} />
                </div>
                {toggle(w)}
              </div>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
