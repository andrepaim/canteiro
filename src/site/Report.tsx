import { Copy, Link2, Printer, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { brl, day, shift } from "../domain/common.ts";
import { type Portal, portal } from "../domain/portal.ts";
import type { ModuleProps } from "../domain/types.ts";
import { WeeklyDraft } from "../intelligence/Briefing.tsx";
import { message, request, type State } from "../ui/api.ts";
import { Badge, Field, Modal } from "../ui/common.tsx";
import "./site.css";

type Decision = { id: string; kind: "quote" | "change"; version: number; approved: boolean };
type Snapshot = { report: Portal; revision: number; today: string };
type Decide = (d: Decision, text: string) => void;
function Attachment({ file, access, owner }: { file: Portal["files"][number]; access?: string; owner?: string }) {
  const [url, set] = useState(""),
    [failed, fail] = useState(false);
  useEffect(() => {
    if (!access) return;
    const controller = new AbortController();
    let resource = "";
    fetch("/api/client/files/" + file.id, {
      headers: { "x-canteiro-access": access },
      credentials: "omit",
      signal: controller.signal,
    })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.blob();
      })
      .then((blob) => {
        if (!controller.signal.aborted) {
          resource = URL.createObjectURL(blob);
          set(resource);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
    return () => {
      controller.abort();
      if (resource) URL.revokeObjectURL(resource);
    };
  }, [access, file.id]);
  const href = owner ? "/api/files/" + owner + "/" + file.id : url;
  if (!href) return <small>{failed ? "Arquivo indisponível" : "Carregando…"}</small>;
  return (
    <a className="site-file" href={href} download={file.name}>
      {file.mime.startsWith("image/") && <img src={href} alt="" />}
      {file.name}
    </a>
  );
}
function Lines({ lines, extra }: { lines: Portal["finance"]["lines"]; extra: string[] }) {
  return (
    <>
      {lines.map((l, i) => (
        <div key={l.name + i} className="list-row">
          <span>
            {l.name} · {l.quantity.toLocaleString("pt-BR")} {l.unit}
          </span>
          <b>{brl(l.price)}</b>
        </div>
      ))}
      {extra.length > 0 && <p>Reembolsos à parte · {extra.join(", ")}</p>}
    </>
  );
}
function Report({
  r,
  today,
  owner,
  access,
  decide,
}: {
  r: Portal;
  today: string;
  owner?: string;
  access?: string;
  decide?: Decide;
}) {
  const [date, choose] = useState(today),
    [weekly, filter] = useState(false);
  const end = date || today,
    from = shift(end, -6);
  const f = r.finance,
    q = f.proposal;
  const notes = r.notes.filter((n) => !weekly || (n.day >= from && n.day <= end));
  const upcoming = r.phases.filter((t) => t.progress < 100 && t.start <= shift(end, 7) && t.end > end);
  function files(ids: string[]) {
    return (
      <div className="actions">
        {r.files
          .filter((a) => ids.includes(a.id))
          .map((file) => (
            <Attachment file={file} owner={owner} access={access} key={file.id} />
          ))}
      </div>
    );
  }
  function actions(id: string, version: number, text: string) {
    if (!decide) return null;
    const respond = (approved: boolean) => decide({ kind: id ? "change" : "quote", approved, id, version }, text);
    return (
      <div className="actions no-print">
        <button className="btn primary" onClick={() => respond(true)}>
          Aprovar
        </button>
        <button className="btn danger" onClick={() => respond(false)}>
          Recusar
        </button>
      </div>
    );
  }
  return (
    <div className="stack client-report">
      <div className="row no-print">
        <div className="actions">
          <label>
            <input type="checkbox" checked={weekly} onChange={(e) => filter(e.target.checked)} />
            Diário semanal
          </label>
          {weekly && (
            <input
              aria-label="Semana encerrada em"
              type="date"
              value={date}
              max={today}
              min="1900-01-07"
              onChange={(e) => choose(e.currentTarget.validity.valid ? e.target.value : today)}
            />
          )}
        </div>
        <button className="btn" onClick={() => window.print()}>
          <Printer />
          Imprimir ou salvar PDF
        </button>
      </div>
      <section className="card stack">
        <div className="row">
          <div>
            <div className="eyebrow">
              {r.business} · {day(today)}
            </div>
            <h2 className="report-title">{r.name}</h2>
            <p>
              {r.client} · {r.status} ·{" "}
              {r.handover ? "Entrega em " + day(r.handover) : day(r.start) + " a " + day(r.end)}
            </p>
          </div>
          <Badge tone="good">{r.progress}% de avanço</Badge>
        </div>
        <div className="grid3">
          {[
            ["Contrato aprovado", f.price],
            ["Recebido pelo contrato", f.received],
            ["Em aberto com reembolsos", f.receivable],
          ].map(([label, v]) => (
            <div className="stat" key={label}>
              <span>{label}</span>
              <strong>{brl(Number(v))}</strong>
            </div>
          ))}
        </div>
        {(f.reimbursementOpen > 0 || f.reimbursementReceived > 0) && (
          <p>
            Reembolsos · {brl(f.reimbursementReceived)} recebidos e {brl(f.reimbursementOpen)} pendentes.
          </p>
        )}
        {f.advanceCredit > 0 && <p>Crédito do cliente · {brl(f.advanceCredit)}</p>}
      </section>
      {q && (
        <section className="card stack">
          <h2>Proposta para aprovação · v{q.version}</h2>
          <div>
            <Lines lines={q.lines} extra={q.reimbursables} />
          </div>
          <h3>Total · {brl(q.price)}</h3>
          <p>{q.terms}</p>
          <p>Vencimento · {day(q.due)}</p>
          {actions("", q.version, "Proposta de " + brl(q.price))}
        </section>
      )}
      {f.changes.length > 0 && (
        <section className="card">
          <h2>Alterações de escopo</h2>
          {f.changes.map((c) => (
            <div className="list-row" key={c.id + c.version}>
              <div>
                <h3>
                  {c.title} · v{c.version}
                </h3>
                <p>
                  {brl(c.price)} · {c.days} dias adicionais
                </p>
              </div>
              <Badge tone={c.pending ? "warn" : "neutral"}>{c.status}</Badge>
              {c.pending &&
                actions(c.id, c.version, c.title + " · " + brl(c.price) + " · " + c.days + " dias adicionais")}
            </div>
          ))}
        </section>
      )}
      {r.phases.length > 0 && (
        <section className="card">
          <h2>Andamento</h2>
          {r.phases.map((t, i) => (
            <div className="list-row" key={i + t.name}>
              <div>
                <h3>{t.name}</h3>
                <small>
                  {day(t.start)} – {day(t.end)}
                </small>
              </div>
              <div className="actions">
                <progress value={t.progress} max={100} aria-label={t.name} />
                <b>{t.progress}%</b>
              </div>
            </div>
          ))}
          {upcoming.length > 0 && (
            <p>
              Próximos 7 dias a partir de {day(end)} · {upcoming.map((t) => t.name).join(", ")}
            </p>
          )}
        </section>
      )}
      <section className="card">
        <h2>Diário {weekly && "· " + day(from) + " a " + day(end)}</h2>
        {notes.length === 0 && <p>Sem registros publicados neste período.</p>}
        {notes.map((n, i) => (
          <div className="report-note" key={n.day + i}>
            <h3>{day(n.day)}</h3>
            <p>{n.text}</p>
            {n.next && (
              <p>
                <b>Próximos passos</b> · {n.next}
              </p>
            )}
            {files(n.files)}
          </div>
        ))}
      </section>
      {(f.lines.length > 0 || f.reimbursables.length > 0) && (
        <section className="card">
          <h2>Proposta aprovada</h2>
          <Lines lines={f.lines} extra={f.reimbursables} />
        </section>
      )}
      {f.payments.length > 0 && (
        <section className="card">
          <h2>Pagamentos recebidos</h2>
          {f.payments.map((x, i) => (
            <div className="list-row" key={x.day + i}>
              {day(x.day)} · {x.memo}
              <b>{brl(x.amount)}</b>
            </div>
          ))}
        </section>
      )}
      {r.warranties.length > 0 && (
        <section className="card">
          <h2>Garantias e manuais</h2>
          {r.warranties.map((w, i) => (
            <div key={w.title + i} className="report-note">
              <h3>
                {w.title} · {w.provider}
              </h3>
              <p>
                Até {day(w.until)} {w.reminder && " · Revisão em " + day(w.reminder)}
              </p>
              {files(w.files)}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
export function Preview({ state, project: p, refresh }: ModuleProps & { state: State; refresh: () => Promise<void> }) {
  const [link, set] = useState(""),
    [error, fail] = useState(""),
    [copied, copy] = useState(false),
    [days, choose] = useState(14);
  const active = state.links.find((l) => l.project === p.id);
  async function share(days: number) {
    try {
      fail("");
      copy(false);
      const { token } = await request<{ token?: string }>("share", {
        days,
        id: p.id,
        revision: state.workspace.revision,
      });
      set(token ? location.origin + "/#cliente/" + token : "");
      await refresh();
    } catch (e) {
      fail(message(e));
    }
  }
  return (
    <div className="stack">
      <div className="page-head no-print">
        <div>
          <h1>Área do cliente</h1>
          <p>Prévia do relatório. Custos internos, arquivos privados e margem ficam fora da publicação.</p>
        </div>
      </div>
      <div className="card stack no-print">
        <h2>Compartilhar acesso</h2>
        <p>
          Quem tiver o link poderá ver o relatório, baixar os anexos publicados e aprovar ou recusar propostas e
          alterações. Gerar outro link invalida o anterior. Copie agora e envie apenas ao cliente.
        </p>
        {location.protocol !== "https:" && (
          <p className="muted">Servidor local. Para abrir em outro dispositivo, configure o acesso HTTPS.</p>
        )}
        <div className="actions">
          <label>
            Validade em dias{" "}
            <input type="number" min={1} max={90} value={days} onChange={(e) => choose(Number(e.target.value))} />
          </label>
          <button
            className="btn primary"
            disabled={!Number.isInteger(days) || days < 1 || days > 90}
            onClick={() => share(days)}
          >
            <Link2 />
            {active ? "Substituir link" : "Gerar link"}
          </button>
          {active && (
            <>
              <button className="btn danger" onClick={() => share(0)}>
                Revogar acesso
              </button>
              <small>Ativo até {new Date(active.expires).toLocaleString("pt-BR")}</small>
            </>
          )}
        </div>
        {link && (
          <>
            <Field label="Link do cliente">
              <input readOnly value={link} onFocus={(e) => e.target.select()} />
            </Field>
            <div className="actions">
              <button
                className="btn"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(link);
                    copy(true);
                  } catch {
                    fail("Selecione o link e copie manualmente.");
                  }
                }}
              >
                <Copy />
                {copied ? "Copiado" : "Copiar"}
              </button>
              <a href={link} target="_blank" rel="noreferrer">
                Abrir como cliente
              </a>
            </div>
          </>
        )}
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <WeeklyDraft key={state.workspace.revision} report={portal(p, state.workspace.business)} today={state.today} />
      <Report r={portal(p, state.workspace.business)} today={state.today} owner={p.id} />
    </div>
  );
}
export function Guest({ access }: { access: string }) {
  const [snapshot, set] = useState<Snapshot>(),
    [error, fail] = useState(""),
    [result, notice] = useState(""),
    [choice, choose] = useState<{ d: Decision; text: string; revision: number }>(),
    [busy, wait] = useState(false);
  async function load() {
    try {
      set(await request<Snapshot>("client/report", undefined, access));
    } catch (e) {
      set(undefined);
      fail(message(e));
    }
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: remount for each access link
  useEffect(() => {
    void load();
  }, []);
  async function confirm() {
    if (!choice || busy) return;
    wait(true);
    fail("");
    notice("");
    try {
      await request("client/decision", { ...choice.d, key: crypto.randomUUID(), revision: choice.revision }, access);
      notice("Decisão registrada.");
    } catch (e) {
      fail(message(e));
    } finally {
      choose(undefined);
      await load();
      wait(false);
      window.scrollTo(0, 0);
    }
  }
  return (
    <main className="guest stack">
      <div className="row">
        <h1>
          <img width="34" height="34" alt="" src="/marca.svg" /> Canteiro
        </h1>
        <button
          className="btn"
          onClick={() => {
            fail("");
            void load();
          }}
        >
          <RefreshCw />
          Atualizar
        </button>
      </div>
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      {result && (
        <p className="positive" role="status">
          {result}
        </p>
      )}
      {snapshot && (
        <Report
          r={snapshot.report}
          today={snapshot.today}
          access={access}
          decide={(d, text) => choose({ d, text, revision: snapshot.revision })}
        />
      )}
      {choice && (
        <Modal title={choice.d.approved ? "Confirmar aprovação" : "Confirmar recusa"} close={() => choose(undefined)}>
          <div className="stack">
            <p>
              {choice.text} · versão {choice.d.version}
            </p>
            <p>Esta decisão será registrada na obra.</p>
            <div className="dialog-actions">
              <button className="btn" onClick={() => choose(undefined)}>
                Voltar
              </button>
              <button className="btn primary" disabled={busy} onClick={confirm}>
                Confirmar decisão
              </button>
            </div>
          </div>
        </Modal>
      )}
    </main>
  );
}
