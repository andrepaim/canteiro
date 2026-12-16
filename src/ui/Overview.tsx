import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  ChartNoAxesCombined,
  CheckCircle2,
  ChevronRight,
  CircleGauge,
  Clock3,
  HandCoins,
  Info,
  MapPin,
  Pencil,
  Plus,
  Sparkles,
  TriangleAlert,
  UserRound,
  Wallet,
} from "lucide-react";
import { useState } from "react";
import { Unassigned } from "../automation/Rules.tsx";
import { PersonLink } from "../connections/Directory.tsx";
import { brl, day, distance, money } from "../domain/common.ts";
import type { Alert, ModuleProps, Project, Send } from "../domain/types.ts";
import { alerts } from "../domain/workspace.ts";
import { cashflow } from "../finance/insights.ts";
import { forecast, summary } from "../finance/model.ts";
import { Briefing } from "../intelligence/Briefing.tsx";
import { Enquiry } from "../intelligence/Enquiry.tsx";
import { phases, progress, tasks } from "../planning/model.ts";
import type { State } from "./api.ts";
import { Badge, Empty, Field } from "./common.tsx";

type Go = ModuleProps["go"];
function Status({ p }: { p: Project }) {
  return (
    <Badge tone={p.status === "Em andamento" ? "good" : p.status === "Pausada" ? "warn" : "info"}>{p.status}</Badge>
  );
}
function Notices({ items, go }: { items: (Alert & { project?: Project })[]; go: Go }) {
  const [all, expand] = useState(false);
  return (
    <section className="card notices">
      <div className="row">
        <h2>Precisa de atenção</h2>
        <Badge tone={items.length ? "warn" : "good"}>{items.length}</Badge>
      </div>
      {items.length === 0 && (
        <div className="empty">
          <CheckCircle2 />
          Tudo em dia
        </div>
      )}
      {items.slice(0, all ? items.length : 4).map(({ title, detail, tone, page, project }, index) => (
        <button className={"notice " + tone} key={title + detail + index} onClick={() => go(page, project?.id)}>
          <span>{tone === "danger" ? <TriangleAlert /> : tone === "info" ? <Info /> : <Clock3 />}</span>
          <div>
            <strong>{title}</strong>
            <small>
              {project && project.name + " · "}
              {detail}
            </small>
          </div>
          <ChevronRight size={15} />
        </button>
      ))}
      {items.length > 4 && (
        <button className="text-link" onClick={() => expand(!all)}>
          {all ? "Mostrar menos" : "Ver todas (" + items.length + ")"}
        </button>
      )}
    </section>
  );
}
const short = (iso: string) => day(iso).slice(0, 5);
export function Dashboard(props: ModuleProps & { edit: () => void }) {
  const { project: p, workspace: w, go, today, edit } = props;
  const value = summary(p),
    done = progress(p),
    list = phases(p),
    jobs = tasks(p),
    due = forecast(p, today, 7);
  const start = [p.start, ...list.map((t) => t.start)].sort()[0],
    end = [p.end, ...list.map((t) => t.end)].sort().at(-1) ?? p.end;
  const span = distance(start, end) + 1,
    pos = (d: string) => (100 * distance(start, d)) / span;
  const latest = p.site.notes.toSorted((a, b) => b.day.localeCompare(a.day)).slice(0, 2);
  const remaining = distance(today, p.end);
  return (
    <div className="stack overview">
      <div className="page-head">
        <div>
          <div className="actions">
            <h1>{p.name}</h1>
            <Status p={p} />
          </div>
          <div className="meta">
            <span>
              <UserRound />
              {p.client}
            </span>
            {p.address && (
              <span>
                <MapPin />
                {p.address}
              </span>
            )}
            <span>
              <CalendarDays />
              {short(p.start)} – {day(p.end)}
            </span>
          </div>
        </div>
        <div className="actions">
          <PersonLink props={props} person="client" />
          <button className="btn icon-btn" aria-label="Editar obra" title="Editar obra" onClick={edit}>
            <Pencil />
          </button>
          <button className="btn primary" onClick={() => go("diary")}>
            <BookOpen />
            Diário de obra
          </button>
        </div>
      </div>
      {!jobs.length && (
        <div className="card welcome">
          <h2>Vamos planejar a reforma?</h2>
          <p>Descreva os ambientes e serviços para receber uma sugestão de etapas, materiais e equipe.</p>
          <div className="actions">
            <button
              className="btn primary"
              onClick={() => {
                location.hash = `obra/${p.id}/assistant/plan`;
              }}
            >
              <Sparkles />
              Criar com o assistente
            </button>
            <button className="btn" onClick={() => go("plan")}>
              Planejar manualmente
            </button>
          </div>
        </div>
      )}
      <div className="grid4 metrics">
        <button className="card stat" onClick={() => go("plan")}>
          <span>
            <CircleGauge />
            Avanço físico
          </span>
          <strong>{done}%</strong>
          <small>
            {jobs.filter((t) => t.progress === 100).length} de {jobs.length} tarefas concluídas
          </small>
          <progress max={100} value={done} aria-label="Avanço físico" />
        </button>
        <button className="card stat" onClick={() => go("budget")}>
          <span>
            <Wallet />
            Custo realizado
          </span>
          <strong>{brl(value.actual)}</strong>
          <small>{value.costUnknown ? "Custos incompletos" : "de " + brl(value.estimated) + " previstos"}</small>
          {!value.costUnknown && (
            <progress max={Math.max(1, value.estimated)} value={value.actual} aria-label="Custo realizado" />
          )}
        </button>
        <button className="card stat" onClick={() => go("finance")}>
          <span>
            <HandCoins />
            Recebido
          </span>
          <strong>{brl(value.received)}</strong>
          <small>Contrato de {brl(value.price)}</small>
          <progress max={Math.max(1, value.price)} value={value.received} aria-label="Recebido" />
        </button>
        <button className="card stat" onClick={() => go("budget")}>
          <span>
            <ChartNoAxesCombined />
            Margem prevista
          </span>
          <strong className={value.margin < 0 ? "negative" : "positive"}>
            {value.price && !value.costUnknown
              ? value.margin.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%"
              : "—"}
          </strong>
          <small>
            {value.costUnknown
              ? "Custos incompletos"
              : value.price
                ? brl(value.price - value.forecastCost) + " de resultado"
                : "Sem preço definido"}
          </small>
          {!value.costUnknown && <progress max={100} value={Math.max(0, value.margin)} aria-label="Margem prevista" />}
        </button>
      </div>
      <Briefing key={p.id} {...props} />
      <div className="summary-grid">
        <section className="card phases">
          <div className="row">
            <h2>Cronograma</h2>
            <button className="text-link" onClick={() => go("schedule")}>
              Ver completo <ArrowRight size={15} />
            </button>
          </div>
          <p className="muted">
            {p.status === "Entregue"
              ? "Entregue em " + day(p.site.handoverDay)
              : remaining < 0
                ? "Prazo vencido há " + -remaining + " dias"
                : remaining + " dias até a entrega prevista"}
          </p>
          {list.length ? (
            <div className="mini-chart">
              <div className="mini-row">
                <span className="eyebrow">Etapa</span>
                <div className="axis">
                  {[0, 1, 2, 3, 4].map((i) => (
                    <span key={i}>
                      {short(
                        new Date(Date.parse(start) + Math.floor(((span - 1) * i) / 4) * 86400000)
                          .toISOString()
                          .slice(0, 10),
                      )}
                    </span>
                  ))}
                </div>
              </div>
              {list.map((t) => (
                <button className="mini-row" key={t.id} onClick={() => go("plan")}>
                  <span>{t.name}</span>
                  <span className="lane">
                    <span
                      className="timeline"
                      style={{ left: pos(t.start) + "%", width: ((distance(t.start, t.end) + 1) * 100) / span + "%" }}
                    >
                      <i style={{ width: t.progress + "%" }} className={t.progress === 100 ? "complete" : ""} />
                    </span>
                    {today >= start && today <= end && <i className="now-line" style={{ left: pos(today) + "%" }} />}
                  </span>
                  <b>{t.progress}%</b>
                </button>
              ))}
              <div className="legend">
                <span>Concluída</span>
                <span>Em execução</span>
                <span>Planejada</span>
                <span>Hoje</span>
              </div>
            </div>
          ) : (
            <Empty title="Ainda sem etapas">
              <button className="btn" onClick={() => go("plan")}>
                Abrir plano
              </button>
            </Empty>
          )}
        </section>
        <Notices items={alerts(p, w, today)} go={go} />
        <section className="card">
          <div className="row">
            <h2>Diário de obra</h2>
            <button className="text-link" onClick={() => go("diary")}>
              Abrir diário <ArrowRight size={15} />
            </button>
          </div>
          {latest.map((n) => (
            <div className="list-row" key={n.id}>
              <small>{short(n.day)}</small>
              <p>{n.text}</p>
            </div>
          ))}
          {!latest.length && <p className="muted">Registre as atividades e fotos do dia.</p>}
        </section>
        <section className="card">
          <div className="row">
            <h2>Caixa nos próximos 7 dias</h2>
            <button onClick={() => go("finance")} aria-label="Ver financeiro">
              <ArrowRight size={18} />
            </button>
          </div>
          <div className="list-row">
            A receber<strong className="positive">{brl(due.incoming)}</strong>
          </div>
          <div className="list-row">
            A pagar<strong className="negative">{brl(due.outgoing)}</strong>
          </div>
          <small>Inclui vencidos em aberto.</small>
        </section>
      </div>
    </div>
  );
}
export function Portfolio({ state, go, create, send }: { state: State; go: Go; create: () => void; send: Send }) {
  const { workspace: w, today } = state,
    f = cashflow(w, today);
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Minhas obras</h1>
          <p>
            {w.business} · {day(today)}
          </p>
        </div>
        <div className="actions">
          <Enquiry send={send} today={today} workspace={w} go={go} />
          {w.projects.length > 0 && (
            <button className="btn primary" onClick={create}>
              <Plus />
              Nova obra
            </button>
          )}
        </div>
      </div>
      <Unassigned workspace={w} go={go} />
      {!w.projects.length ? (
        <div className="card welcome">
          <h2>Comece pela sua primeira obra</h2>
          <p>
            Cadastre o cliente e o prazo. Depois, monte o plano, prepare o orçamento e acompanhe o trabalho pelo
            celular.
          </p>
          <button className="btn primary" onClick={create}>
            <Plus />
            Criar primeira obra
          </button>
        </div>
      ) : (
        <>
          <div className="grid4">
            {[
              ["Saldo atual", f.balance],
              ["Entradas · 30 dias", f.incoming],
              ["Saídas · 30 dias", f.outgoing],
              ["Saldo previsto", f.closing],
            ].map(([label, value]) => (
              <div key={label} className="card stat">
                <span>{label}</span>
                <strong>{brl(Number(value))}</strong>
              </div>
            ))}
          </div>
          <div className="summary-grid">
            <section className="card">
              <h2>Obras · {w.projects.length}</h2>
              {w.projects.map((p) => (
                <button key={p.id} className="list-row project-row" onClick={() => go("summary", p.id)}>
                  <div>
                    <h3>{p.name}</h3>
                    <small>
                      {p.client} · {day(p.end)}
                    </small>
                  </div>
                  <Status p={p} />
                  <b>{progress(p)}%</b>
                  <ChevronRight size={16} />
                </button>
              ))}
            </section>
            <Notices
              items={w.projects.flatMap((project) => alerts(project, w, today).map((a) => ({ ...a, project })))}
              go={go}
            />
          </div>
        </>
      )}
    </div>
  );
}
export function Settings({ state, send }: { state: State; send: Send }) {
  const { workspace: w, events } = state;
  const [error, fail] = useState("");
  return (
    <div className="stack">
      <h1>Configurações</h1>
      <form
        className="card form-grid"
        onSubmit={async (e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          try {
            fail("");
            await send("workspace.edit", {
              business: data.get("business"),
              opening: money(String(data.get("opening"))),
            });
          } catch {
            fail("Confira o saldo inicial.");
          }
        }}
      >
        {/* Refresh each input when its saved value changes, keeping edits to the other field. */}
        <Field label="Nome da empresa" hint="Mudar o nome exige republicar propostas em análise.">
          <input key={w.business} name="business" maxLength={180} required defaultValue={w.business} />
        </Field>
        <Field label="Saldo inicial (R$)" hint="Antes de todos os lançamentos das obras.">
          <input
            key={w.opening}
            name="opening"
            required
            inputMode="decimal"
            defaultValue={(w.opening / 100).toFixed(2).replace(".", ",")}
          />
        </Field>
        <div className="actions full">
          <button className="btn primary">Salvar</button>
          {error && <p className="negative">{error}</p>}
        </div>
      </form>
      <section className="card stack">
        <h2>Atividade recente</h2>
        <p className="muted">
          Últimas 200 alterações.{" "}
          {state.demo
            ? "Ambiente de demonstração. Os dados são descartados ao encerrar o servidor."
            : "Dados armazenados no servidor da empresa."}
        </p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Revisão</th>
                <th>Data</th>
                <th>Origem</th>
                <th>Obra</th>
                <th>Operação</th>
              </tr>
            </thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.rev}>
                  <td>{e.rev}</td>
                  <td>{new Date(e.created).toLocaleString("pt-BR")}</td>
                  <td>
                    {e.actor === "client"
                      ? "Cliente"
                      : e.actor === "system"
                        ? "Automação"
                        : e.actor === "agent"
                          ? "Agente da obra"
                          : "Empresa"}
                  </td>
                  <td>{w.projects.find((p) => p.id === e.project)?.name ?? "—"}</td>
                  <td>{e.kind}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
