import { FileCheck2, FilePlus2, FileText, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ModuleProps } from "../domain/types.ts";
import { HttpError, message, request } from "../ui/api.ts";
import { Badge, Field, Modal } from "../ui/common.tsx";
import { ContractEditor, ContractPreviewPanel } from "./ContractEditor.tsx";
import { ContractHistory } from "./ContractHistory.tsx";
import type { ContractData, ContractDraft } from "./contractTypes.ts";
import "./contract.css";

export type ContractsProps = ModuleProps & {
  demo: boolean;
  upload: (file: File) => Promise<string | undefined>;
  refresh: () => Promise<void>;
};

export function Contracts(props: ContractsProps) {
  const [receipt, setReceipt] = useState(() => (props.page === "documents" ? location.hash.split("/")[3] : undefined));
  const [open, setOpen] = useState(!!receipt);
  const { page } = props;
  const create = page === "portfolio";
  const intake = page === "documents" || page === "assistant";
  if (!create && !intake && !["inbox", "history", "changes", "plan", "budget", "schedule"].includes(page)) return null;
  const title = create ? "Nova obra por contrato" : intake ? "Importar contrato" : "Importações de contratos";
  return (
    <>
      <section className={`no-print contract-entry ${intake || create ? "card row" : "actions"}`}>
        {(intake || create) && (
          <div>
            <h3>Contrato em PDF</h3>
            <p className="muted">
              {create
                ? "Cadastre uma obra a partir do contrato."
                : "Confira as etapas, os prazos e os valores antes de aplicar."}
            </p>
          </div>
        )}
        <button className="btn" onClick={() => setOpen(true)}>
          {create ? <FilePlus2 /> : intake ? <Upload /> : <FileCheck2 />}
          {title}
        </button>
      </section>
      {open && (
        <ContractDialog
          {...props}
          initial={receipt}
          title={title}
          close={() => {
            if (receipt) {
              setReceipt(undefined);
              history.replaceState(history.state, "", location.hash.split("/").slice(0, 3).join("/"));
            }
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

function pagesFor(text: string) {
  if (!text.trim()) return undefined;
  const selected = new Set<number>();
  for (const part of text.split(",")) {
    const m = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!m || Number(m[1]) < 1 || Number(m[2] ?? m[1]) > 250 || Number(m[1]) > Number(m[2] ?? m[1]))
      throw Error("Use páginas de 1 a 250, como 1-3, 5.");
    for (let p = Number(m[1]); p <= Number(m[2] ?? m[1]); p++) selected.add(p);
  }
  if (selected.size > 32) throw Error("Selecione até 32 páginas por vez.");
  return [...selected].sort((a, b) => a - b);
}

function ContractDialog(props: ContractsProps & { initial?: string; close: () => void; title: string }) {
  const { page, project, refresh, upload, go, close, demo } = props;
  const projectId = page === "portfolio" ? "" : project.id;
  const [list, setList] = useState<ContractDraft[]>();
  const [draft, setDraft] = useState<ContractDraft>();
  const [stage, setStage] = useState<"edit" | "preview" | "receipt">("edit");
  const [error, fail] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, report] = useState("");
  const [job, setJob] = useState("");
  const [fileId, setFile] = useState("");
  const [method, setMethod] = useState("text");
  const [external, setExternal] = useState(false);
  const [pages, setPages] = useState("");
  const [confirmDiscard, askDiscard] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const applyKey = useRef(crypto.randomUUID());
  const path = `contracts?projectId=${encodeURIComponent(projectId)}`;
  useEffect(() => {
    let live = true;
    request<ContractDraft[]>(path)
      .then((rows) => {
        if (live) {
          setList(rows);
          const selected = rows.find((r) => r.id === props.initial);
          if (selected) {
            setDraft(selected);
            setStage(selected.receipt ? "receipt" : "edit");
          } else if (props.initial) fail("Importação ausente ou expirada. Confira os rascunhos disponíveis.");
        }
      })
      .catch((e) => {
        if (live) fail(message(e));
      });
    return () => {
      live = false;
    };
  }, [path, props.initial]);
  useEffect(() => {
    if (!job) return;
    const timer = setInterval(() => {
      request<{ page: number; total: number }>(`contracts/progress/${job}`)
        .then((p) => {
          if (p.total) report(`Página ${p.page} de ${p.total}`);
        })
        .catch(() => {});
    }, 800);
    return () => clearInterval(timer);
  }, [job]);
  function top() {
    panel.current?.closest("dialog")?.scrollTo(0, 0);
    panel.current?.focus({ preventScroll: true });
  }
  function show(d: ContractDraft, preview = false) {
    setDraft(d);
    setStage(d.receipt ? "receipt" : preview && d.preview ? "preview" : "edit");
    askDiscard(false);
    applyKey.current = crypto.randomUUID();
    top();
  }
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    fail("");
    try {
      await action();
    } catch (e) {
      if (e instanceof HttpError && e.status === 409) await refresh().catch(() => {});
      fail(message(e));
      top();
    } finally {
      setBusy(false);
      setJob("");
      report("");
    }
  }
  async function back() {
    const rows = await request<ContractDraft[]>(path);
    setList(rows);
    setDraft(undefined);
    askDiscard(false);
    top();
  }
  async function displayResult(d: ContractDraft) {
    // A duplicate upload in the portfolio can resolve to a different existing project.
    // Switch owner context before exposing review actions that use the active send handler.
    if (!projectId && d.receipt) {
      await refresh();
      close();
      location.hash = `obra/${d.receipt.projectId}/documents/${d.id}`;
      return;
    }
    show(d);
    if (d.receipt) await refresh();
  }
  async function extract(inputs: FormData) {
    const key = crypto.randomUUID();
    const selected = pagesFor(pages);
    const ocr = method === "ocr",
      manual = method === "manual",
      consent = external && !manual;
    const file = inputs.get("pdf");
    if (consent) setExternal(false);
    if (!fileId && (!(file instanceof File) || !file.size || file.size > 12 * 1024 * 1024))
      throw Error("Escolha um PDF de até 12 MB.");
    if (projectId) {
      const id = fileId || (file instanceof File ? await upload(file) : undefined);
      if (!id) throw Error("Não foi possível guardar o arquivo. Confira o PDF e tente novamente.");
      setFile(id);
      setJob(key);
      show(
        await request<ContractDraft>("contracts/extract", {
          projectId,
          fileId: id,
          pages: selected,
          ocr,
          manual,
          consent,
          key,
        }),
      );
    } else {
      const files = new FormData();
      if (file instanceof File) files.set("file", file);
      const query = new URLSearchParams({ key });
      if (ocr) query.set("ocr", "1");
      if (manual) query.set("manual", "1");
      if (consent) query.set("consent", "1");
      if (selected) query.set("pages", selected.join(","));
      setJob(key);
      await displayResult(await request<ContractDraft>(`contracts/new?${query}`, files));
    }
  }
  const post = (action: string, data: object) => request<ContractDraft>(`contracts/${draft?.id}/${action}`, data);
  const review = (data: ContractData) =>
    run(async () => show(await post("preview", { version: draft?.version, data }), true));
  const usableFiles = projectId ? project.files.filter((f) => f.mime === "application/pdf") : [];
  const step = draft
    ? stage === "receipt"
      ? "Histórico do contrato"
      : stage === "preview"
        ? "Conferir alterações"
        : "Revisar contrato"
    : props.title;
  return (
    <Modal
      title={step}
      close={() => {
        if (!busy) close();
      }}
    >
      <div className="ct-panel stack" ref={panel} tabIndex={-1} aria-busy={busy}>
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
        {busy && (
          <div role="status" className="actions ct-source">
            {job ? progress || "Lendo o contrato…" : "Aguarde…"}
            {job && (
              <button
                className="btn"
                onClick={() => request("contracts/cancel", { key: job }).catch((e) => fail(message(e)))}
              >
                Cancelar leitura
              </button>
            )}
          </div>
        )}
        {!draft ? (
          <>
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                const inputs = new FormData(e.currentTarget);
                void run(() => extract(inputs));
              }}
            >
              <p>
                <strong>Destino · {projectId ? project.name : "Nova obra"}</strong>
                <br />
                <small>
                  {projectId
                    ? "O PDF enviado ficará em Arquivos. Descartar a leitura não remove o arquivo."
                    : "O PDF permanece privado até a criação da obra."}
                </small>
              </p>
              {usableFiles.length > 0 && (
                <Field label="PDF da obra">
                  <select value={fileId} onChange={(e) => setFile(e.target.value)}>
                    <option value="">Enviar outro PDF</option>
                    {usableFiles.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              {!fileId && (
                <Field label="Selecionar PDF do contrato" hint="Arquivo de até 12 MB.">
                  <input
                    type="file"
                    name="pdf"
                    onChange={() => setExternal(false)}
                    required
                    accept="application/pdf,.pdf"
                  />
                </Field>
              )}
              <div className="grid2">
                <Field label="Páginas a ler" hint="Deixe em branco para ler tudo. Selecione até 32 páginas.">
                  <input
                    value={pages}
                    placeholder="1-3, 5"
                    maxLength={180}
                    onChange={(e) => setPages(e.target.value)}
                  />
                </Field>
                <Field label="Método de leitura">
                  <select
                    value={method}
                    onChange={(e) => {
                      setMethod(e.target.value);
                      setExternal(false);
                    }}
                  >
                    <option value="text">Texto do PDF</option>
                    <option value="ocr">Ler páginas por OCR</option>
                    <option value="manual">Preencher manualmente</option>
                  </select>
                </Field>
              </div>
              {!demo && method !== "manual" && (
                <div className="ct-source stack">
                  <label>
                    <input type="checkbox" checked={external} onChange={(e) => setExternal(e.target.checked)} />
                    Usar a OpenAI para interpretar o texto
                  </label>
                  {external ? (
                    <>
                      <p>
                        O texto das páginas selecionadas pode conter dados pessoais. Uma consulta de até 40.000
                        caracteres de entrada e 6.000 tokens de saída poderá consumir seu plano ou créditos. O PDF e as
                        imagens permanecem no servidor.
                      </p>
                      <label>
                        <input type="checkbox" required key={fileId + pages + method} />
                        Autorizo este envio de texto à OpenAI
                      </label>
                    </>
                  ) : (
                    <small>A leitura local mantém o conteúdo no servidor da empresa.</small>
                  )}
                </div>
              )}
              <div className="actions">
                <button className="btn primary" disabled={busy}>
                  <FileText />
                  {method === "manual" ? "Criar rascunho" : "Ler contrato"}
                </button>
                <small>Confira o rascunho antes de mudar o plano ou o orçamento.</small>
              </div>
            </form>
            <div className="stack">
              <h3>Importações anteriores</h3>
              {list?.map((d) => (
                <button
                  className="ct-entry row"
                  disabled={busy}
                  key={d.id}
                  onClick={() => run(async () => show(await request<ContractDraft>(`contracts/${d.id}`)))}
                >
                  <span>
                    {d.filename} · {d.data.project.name || "Sem nome"}
                  </span>
                  <Badge tone={d.receipt ? "good" : "warn"}>
                    {d.receipt?.accepted ? "Registrado" : d.receipt ? "Aplicado" : "Retomar revisão"}
                  </Badge>
                </button>
              ))}
              {list?.length === 0 && <small>Nenhuma importação para este destino.</small>}
            </div>
          </>
        ) : (
          <>
            <div className="row">
              <strong>
                <FileText size={17} /> {draft.filename}
              </strong>
              <button disabled={busy} className="btn" onClick={() => run(back)}>
                Ver importações
              </button>
            </div>
            {stage === "receipt" ? (
              <ContractHistory
                {...props}
                draft={draft}
                busy={busy}
                accept={(data) =>
                  run(async () => {
                    const d = await post("accept", {
                      ...data,
                      visible: true,
                      revision: props.workspace.revision,
                      key: applyKey.current,
                    });
                    show(d);
                    await refresh();
                  })
                }
                resume={() => run(async () => show(await post("continue", { version: draft.version })))}
                navigate={(to) => {
                  close();
                  go(to, draft.receipt?.projectId);
                }}
              />
            ) : stage === "preview" ? (
              <ContractPreviewPanel
                draft={draft}
                busy={busy}
                edit={() => {
                  fail("");
                  setStage("edit");
                  top();
                }}
                apply={(ack) =>
                  run(async () => {
                    const d = await post("apply", {
                      version: draft.version,
                      digest: draft.preview?.digest,
                      ack,
                      visible: draft.preview?.visible,
                      key: applyKey.current,
                    });
                    await displayResult(d);
                  })
                }
              />
            ) : (
              <ContractEditor
                key={draft.id + draft.version}
                draft={draft}
                project={projectId ? project : undefined}
                busy={busy}
                review={review}
                annex={(id) => run(async () => show(await post("annex", { version: draft.version, fileId: id })))}
              />
            )}
            {!draft.receipt && (
              <div className="actions">
                {confirmDiscard ? (
                  <>
                    <p>Excluir o rascunho e as correções?</p>
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          await post("discard", { version: draft.version });
                          await back();
                        })
                      }
                    >
                      Sim, descartar
                    </button>
                    <button className="btn" onClick={() => askDiscard(false)}>
                      Manter rascunho
                    </button>
                  </>
                ) : (
                  <button className="btn ghost" disabled={busy} onClick={() => askDiscard(true)}>
                    Descartar rascunho
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
