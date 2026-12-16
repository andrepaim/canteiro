import { CalendarClock, PauseCircle, RefreshCw } from "lucide-react";
import { useState } from "react";
import { brl, day } from "../domain/common.ts";
import type { ModuleProps, Page } from "../domain/types.ts";
import { api, explain, type Options } from "../intelligence/fields.tsx";
import { probableProject } from "../intelligence/intake.ts";
import { Triage } from "../intelligence/Triage.tsx";
import { Badge, Field, Modal } from "../ui/common.tsx";
import { blankRules, initial, pendingFiles, type Rules } from "./model.ts";
import { Purchases } from "./Purchases.tsx";
import "./automation.css";

function Interval({ value, set }: { value: Rules["interval"]; set: (n: Rules["interval"]) => void }) {
  return (
    <Field label="Frequência de leitura">
      <select value={value} onChange={(e) => set(Number(e.target.value) as Rules["interval"])}>
        <option value="0">Somente ao pedir</option>
        <option value="60">A cada hora</option>
        <option value="360">A cada 6 horas</option>
        <option value="1440">Diariamente</option>
      </select>
    </Field>
  );
}
function Types({ value, set }: { value: Rules["kinds"]; set: (n: Rules["kinds"]) => void }) {
  return (
    <div className="actions">
      {(["document", "image", "audio"] as const).map((k) => (
        <label className="auto-check" key={k}>
          <input
            type="checkbox"
            checked={value.includes(k)}
            onChange={(e) => set(e.target.checked ? [...value, k] : value.filter((v) => v !== k))}
          />
          {{ document: "Documentos", image: "Fotos", audio: "Áudios" }[k]}
        </label>
      ))}
    </div>
  );
}

export function AutomationDefaults({ workspace: w, send }: Pick<ModuleProps, "workspace" | "send">) {
  const defaults = w.defaults ?? initial;
  const [previous, remember] = useState(defaults);
  const [d, set] = useState(defaults);
  // A manual refresh or a 409 can advance the workspace revision while this form is open.
  // Replace changed server fields before saving again, preserving unrelated edits.
  if (previous !== defaults) {
    remember(defaults);
    set({
      paused: previous.paused === defaults.paused ? d.paused : defaults.paused,
      retention: previous.retention === defaults.retention ? d.retention : defaults.retention,
      interval: previous.interval === defaults.interval ? d.interval : defaults.interval,
      kinds: previous.kinds.join() === defaults.kinds.join() ? d.kinds : defaults.kinds,
    });
  }
  return (
    <section className="card stack auto-panel">
      <h2>Automação da empresa</h2>
      <label className="auto-check">
        <input type="checkbox" checked={d.paused} onChange={(e) => set({ ...d, paused: e.target.checked })} />
        Pausar todas as buscas agendadas
      </label>
      <Field
        label="Dias para manter registros na fila temporária"
        hint="De 1 a 90 dias, contados a partir da data de origem. Arquivos salvos, mensagens importadas e decisões permanecem na obra."
      >
        <input
          type="number"
          min={1}
          max={90}
          value={d.retention}
          onChange={(e) => set({ ...d, retention: Number(e.target.value) })}
        />
      </Field>
      <small>
        Os padrões a seguir aparecem na configuração de novas automações. Cada obra exige a escolha das fontes e o
        salvamento das regras.
      </small>
      <Interval value={d.interval} set={(interval) => set({ ...d, interval })} />
      <Types value={d.kinds} set={(kinds) => set({ ...d, kinds })} />
      <div>
        <button
          className="btn"
          type="button"
          disabled={!Number.isInteger(d.retention) || d.retention < 1 || d.retention > 90}
          onClick={() => send("automation.defaults", d)}
        >
          Salvar padrões de automação
        </button>
      </div>
    </section>
  );
}

export function SourceRules({ project: p, workspace: w, send }: ModuleProps) {
  const [r, set] = useState<Rules>(p.automation?.rules ?? blankRules(w));
  const [confirm, setConfirm] = useState(false);
  const chats = p.connections?.chats.filter((c) => c.kind !== "contact") ?? [];
  const bank = p.connections?.account;
  const suppliers = chats.filter((c) => c.kind === "dm" && c.person.startsWith("supplier:") && r.chats.includes(c.id));
  const update = (change: Partial<Rules>) => {
    set({ ...r, ...change });
    setConfirm(false);
  };
  const invalid = r.chats.some((id) => !chats.some((c) => c.id === id)) || !!(r.account && r.account !== bank?.id);
  const consent = !!(r.interval || r.autoSupplier || r.sync || r.ai || r.voice);
  return (
    <details className="card auto-panel">
      <summary>Automação desta obra · {p.automation?.rules?.interval ? "Agendada" : "Sob demanda"}</summary>
      <div className="stack">
        <p>
          Selecione as fontes de <strong>{p.name}</strong>. A primeira busca lê até sete dias. As próximas retomam a
          última leitura com sobreposição, respeitando a retenção da empresa.
        </p>
        {chats.map((c) => (
          <label key={c.id} className="auto-check">
            <input
              type="checkbox"
              checked={r.chats.includes(c.id)}
              onChange={(e) =>
                update({
                  chats: e.target.checked ? [...r.chats, c.id] : r.chats.filter((id) => id !== c.id),
                  autoSupplier: r.autoSupplier === c.id ? "" : r.autoSupplier,
                })
              }
            />
            {c.name} · WhatsApp
          </label>
        ))}
        {bank && (
          <label className="auto-check">
            <input
              type="checkbox"
              checked={r.account === bank.id}
              onChange={(e) => update({ account: e.target.checked ? bank.id : "" })}
            />
            {bank.name} · Saldo
          </label>
        )}
        {!bank && !chats.length && <small>Vincule uma conversa ou conta acima para começar.</small>}
        {invalid && (
          <button
            type="button"
            className="btn"
            onClick={() =>
              update({
                chats: r.chats.filter((id) => chats.some((c) => c.id === id)),
                account: r.account === bank?.id ? r.account : "",
                autoSupplier: "",
                interval: 0,
              })
            }
          >
            Retirar fontes desvinculadas
          </button>
        )}
        <Interval value={r.interval} set={(interval) => update({ interval })} />
        <Types
          value={r.kinds}
          set={(kinds) =>
            update({
              kinds,
              autoSupplier: kinds.includes("document") ? r.autoSupplier : "",
              voice: kinds.includes("audio") && r.voice,
            })
          }
        />
        <label className="auto-check">
          <input type="checkbox" checked={r.sync} onChange={(e) => update({ sync: e.target.checked })} />
          Sincronizar as fontes selecionadas antes da leitura. O dispositivo e o perfil do Saldo podem atualizar outras
          conversas e contas locais.
        </label>
        <label className="auto-check">
          <input
            type="checkbox"
            disabled={!r.kinds.includes("audio")}
            checked={r.voice}
            onChange={(e) => update({ voice: e.target.checked })}
          />
          Baixar áudios temporariamente e transcrever no servidor com Whisper.
        </label>
        {r.kinds.includes("document") && suppliers.length > 0 && (
          <Field
            label="Salvar PDFs privados sem revisão"
            hint="Somente PDFs recebidos em conversa direta de fornecedor exclusiva desta obra. Nenhum pagamento ou publicação."
          >
            <select value={r.autoSupplier} onChange={(e) => update({ autoSupplier: e.target.value })}>
              <option value="">Pedir aprovação de cada arquivo</option>
              {suppliers.map((c) => (
                <option value={c.id} key={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <label className="auto-check">
          <input type="checkbox" checked={r.ai} onChange={(e) => update({ ai: e.target.checked })} />
          Autorizar a OpenAI a analisar a fila em cada busca com novidades. Envia textos, transcrições, datas, tarefas,
          pedidos, equipe e cotações, com códigos para valores e contrapartes bancárias. Pode conter dados pessoais e
          consumir o plano ou créditos. Anexos exigem autorização separada.
        </label>
        <small>
          O agendamento só funciona enquanto o servidor estiver ligado. Mudar fontes, tipos ou transcrição limpa a fila
          temporária desta obra. Revise antes de mudar.
        </small>
        {consent && (
          <label className="auto-check">
            <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
            Confirmo as permissões selecionadas para as próximas buscas.
          </label>
        )}
        <div className="actions">
          <button
            type="button"
            className="btn primary"
            disabled={invalid || (consent && !confirm) || (!r.chats.length && !r.account && !!r.interval)}
            onClick={async () => {
              if (await send("automation.rules", r)) setConfirm(false);
            }}
          >
            Salvar regras da obra
          </button>
          {p.automation?.lastError && (
            <button className="btn" type="button" onClick={() => send("automation.reset")}>
              Reiniciar busca nos últimos 7 dias
            </button>
          )}
        </div>
      </div>
    </details>
  );
}
type QueuedProps = ModuleProps & { refresh: () => Promise<void>; demo: boolean };
const stamp = (s?: string) =>
  s && !Number.isNaN(Date.parse(s))
    ? new Date(s).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })
    : s || "Nenhuma leitura";
export function Queue(props: QueuedProps) {
  const { project: p, workspace: w, send, go, refresh, demo } = props;
  const a = p.automation;
  const [options, set] = useState<Options>();
  const [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [notice, show] = useState("");
  const [dismiss, ask] = useState(false);
  const queue = a?.queue ?? [];
  const batch = queue.slice(0, 100);
  const [transfer, move] = useState("");
  async function run() {
    wait(true);
    fail("");
    show("");
    try {
      const r = await api<{ count: number; saved: number }>("collect", { projectId: p.id, revision: w.revision });
      show(`${r.count} registros na fila · ${r.saved} PDFs processados`);
    } catch (e) {
      fail(explain(e));
    } finally {
      await refresh().catch((e) => fail(explain(e)));
      wait(false);
    }
  }
  if (demo || (!p.connections?.chats.length && !p.connections?.account && !queue.length && !a?.rules)) return null;
  const files = pendingFiles(p);
  return (
    <section className="card stack auto-panel">
      <div className="row">
        <h3>
          <CalendarClock size={17} /> Novidades das fontes
        </h3>
        {w.defaults?.paused ? (
          <Badge tone="warn">
            <PauseCircle size={14} /> Agendamento pausado
          </Badge>
        ) : (
          <Badge tone="info">{a?.rules?.interval ? "A cada " + a.rules.interval / 60 + " h" : "Sob demanda"}</Badge>
        )}
      </div>
      <small>Última leitura completa · {stamp(a?.lastRead)}</small>
      {!!a?.sources?.length && (
        <details>
          <summary>Sincronização de cada fonte</summary>
          {a.sources.map((source, i) => (
            <p key={source.name + String(i)}>
              {source.name} · {stamp(source.syncedAt)} · {source.rows} registros
            </p>
          ))}
        </details>
      )}
      {a?.lastError && <p className="negative">{a.lastError}</p>}
      <div className="actions">
        {a?.rules && (a.rules.chats.length || a.rules.account) ? (
          <button type="button" className="btn" disabled={busy} onClick={run}>
            <RefreshCw />
            {busy ? "Buscando…" : "Buscar novidades"}
          </button>
        ) : null}
        <button type="button" className="btn small" onClick={() => go("connections")}>
          Regras da obra
        </button>
        {!!queue.length && (
          <button
            className="btn primary"
            onClick={async () => {
              try {
                set(await api<Options>("settings"));
              } catch (e) {
                fail(explain(e));
              }
            }}
          >
            Revisar fila ({queue.length})
          </button>
        )}
        {!!files.length && props.page !== "documents" && (
          <button className="btn" onClick={() => go("documents")}>
            Anexos para revisar ({files.length})
          </button>
        )}
      </div>
      {notice && <small role="status">{notice}</small>}
      {error && <p role="alert">{error}</p>}
      {options && (
        <Modal title="Novidades para revisar" close={() => set(undefined)}>
          {queue.length > 100 && <p>Exibindo os primeiros 100 registros da fila.</p>}
          {!!a?.proposals && <p>Propostas preparadas com a OpenAI. Volte para mudar a seleção.</p>}
          <Triage
            project={p}
            options={options}
            send={send}
            prepared={a?.proposals}
            rows={batch.map((candidate) => {
              const match = probableProject(w, candidate);
              const other = match && match.id !== p.id;
              const shared =
                candidate.origin === "Saldo" &&
                w.projects.some((q) => q.id !== p.id && q.connections?.account?.id === p.connections?.account?.id);
              return {
                candidate,
                duplicate: false,
                selected: !other && (!shared || match?.id === p.id),
                notice: other
                  ? "Possível obra • " + match.name
                  : shared
                    ? "Conta compartilhada · confira a obra"
                    : "Confira a origem",
              };
            })}
            back={() => set(undefined)}
            done={() => set(undefined)}
          />
          <details>
            <summary>Organizar fila temporária</summary>
            {batch
              .filter((c) => c.origin === "Saldo")
              .map((c) => (
                <div key={c.ref} className="stack">
                  <small>
                    {c.day} · {c.text}
                  </small>
                  {transfer === c.ref ? (
                    <Field label="Obra de destino">
                      <select
                        defaultValue=""
                        onChange={async (e) => {
                          if (e.target.value && (await send("automation.move", { ref: c.ref, target: e.target.value })))
                            set(undefined);
                        }}
                      >
                        <option value="">Escolha a obra para mover</option>
                        {w.projects
                          .filter(
                            (q) =>
                              q.id !== p.id &&
                              q.connections?.account?.id === a?.rules?.account &&
                              q.automation?.rules?.account === a?.rules?.account,
                          )
                          .map((q) => (
                            <option key={q.id} value={q.id}>
                              {q.name}
                            </option>
                          ))}
                      </select>
                    </Field>
                  ) : (
                    <button className="btn small" type="button" onClick={() => move(c.ref)}>
                      Outra obra da mesma conta
                    </button>
                  )}
                </div>
              ))}
            <button
              className="btn danger"
              type="button"
              onClick={async () => {
                if (!dismiss) {
                  ask(true);
                  return;
                }
                if (await send("automation.skip", { refs: batch.map((c) => c.ref) })) {
                  set(undefined);
                  ask(false);
                }
              }}
            >
              {dismiss ? "Confirmar descarte deste lote" : "Ignorar lote temporário"}
            </button>
          </details>
        </Modal>
      )}
    </section>
  );
}

const destinations: Partial<Record<Page, string[]>> = {
  plan: ["progress"],
  schedule: ["delay"],
  materials: ["quote", "delivery", "return", "material"],
  team: ["work", "worker"],
  changes: ["change"],
  handover: ["issue", "warranty"],
  diary: ["diary"],
};
export function Related(props: ModuleProps) {
  return (
    <>
      {props.page === "materials" && <Purchases {...props} />}
      <PendingLinks {...props} />
    </>
  );
}
function PendingLinks({ project: p, page, go }: ModuleProps) {
  const kinds = destinations[page];
  if (!kinds) return null;
  const waiting = p.inbox.entries.filter((e) => e.status === "Pendente" && kinds.includes(e.suggestion.kind));
  const files = page === "materials" ? p.files.filter((f) => f.intake?.category === "Cotação") : [];
  if (!waiting.length && !files.length) return null;
  return (
    <div className="card actions auto-panel">
      {!!waiting.length && (
        <button className="btn small" onClick={() => go("inbox")}>
          Revisar sugestões ({waiting.length})
        </button>
      )}
      {!!files.length && (
        <button className="btn small" onClick={() => go("documents")}>
          Cotações em Arquivos ({files.length})
        </button>
      )}
    </div>
  );
}

export function Unassigned({ workspace: w, go }: Pick<ModuleProps, "workspace" | "go">) {
  const known = new Set<string>();
  const rows = w.projects.flatMap((p) => {
    const id = p.automation?.rules?.account;
    if (!id || !w.projects.some((q) => q !== p && q.connections?.account?.id === id)) return [];
    return (p.automation?.queue ?? []).flatMap((m) => {
      if (m.suggestion.kind !== "payment" || known.has(m.ref)) return [];
      known.add(m.ref);
      return [{ project: p, bank: m.suggestion }];
    });
  });
  if (!rows.length) return null;
  return (
    <details className="card auto-panel">
      <summary>Conta compartilhada · movimentos a distribuir ({rows.length})</summary>
      <div className="stack">
        {rows.map(({ project: p, bank }) => (
          <div key={bank.sourceId} className="row">
            <span>
              {day(bank.day)} · {bank.party} · {bank.direction === "in" ? "Entrada" : "Saída"} de {brl(bank.amount)}
            </span>
            <button type="button" className="btn small" onClick={() => go("inbox", p.id)}>
              Conferir destino · {p.name}
            </button>
          </div>
        ))}
      </div>
    </details>
  );
}
