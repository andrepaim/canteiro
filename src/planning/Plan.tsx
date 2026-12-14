import { ArrowRight, CalendarDays, Check, ChevronDown, Layers, LockKeyhole, Plus } from "lucide-react";
import { useState } from "react";
import { distance, shift } from "../domain/common.ts";
import type { ModuleProps } from "../domain/types.ts";
import { ScopeReview } from "../intelligence/ScopeReview.tsx";
import { Badge, Empty } from "../ui/common.tsx";
import { type CalendarDialog, CalendarForm } from "./CalendarForm.tsx";
import { pendingDependencies, phases, progress, tasks } from "./calendar.ts";
import { duration, type Phase, type Task } from "./rules.ts";
import { dates, Edit, Meter, short } from "./shared.tsx";

type Open = (dialog: CalendarDialog) => void;
type Row = { name: string; id: string; start: string; end: string; progress: number };
function Timeline({ project: p, today, open }: { project: ModuleProps["project"]; today: string; open: Open }) {
  const [show, setShow] = useState(true);
  const list = phases(p);
  const start = [p.start, ...list.map((f) => f.start)].sort()[0];
  const end = [p.end, ...list.map((f) => f.end)].sort().reverse()[0];
  const span = distance(start, end) + 1;
  const step = Math.max(1, Math.ceil(span / 6));
  const intervals = Array.from({ length: Math.ceil(span / step) }, (_, i) => shift(start, i * step));
  const left = (s: string) => `${(100 * distance(start, s)) / span}%`;
  function row(item: Row, command: CalendarDialog, sub: boolean) {
    const late = item.progress < 100 && item.end < today;
    return (
      <button
        type="button"
        key={item.id}
        disabled={p.status === "Entregue"}
        onClick={() => open(command)}
        className={`pl-track ${sub ? "sub" : "phase"}`}
        title={`${item.name} · ${dates(item.start, item.end)}`}
      >
        <span>
          {item.name}
          <small>
            {short(item.start)} – {short(item.end)} · {item.progress}%
          </small>
        </span>
        <span>
          {intervals.map((t) => (
            <i key={t} style={{ left: left(t) }} />
          ))}
          <span
            className={`pl-bar ${late ? "late" : item.progress === 100 ? "done" : ""}`}
            style={{ left: left(item.start), width: `${(100 * duration(item)) / span}%` }}
          >
            <span style={{ width: `${item.progress}%` }} />
          </span>
          {today >= start && today <= end && <i className="pl-today" style={{ left: left(today) }} />}
        </span>
      </button>
    );
  }
  return (
    <section className="card stack">
      <div className="row pl-wrap">
        <h2>{dates(start, end)}</h2>
        <label className="pl-check">
          <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
          Mostrar tarefas
        </label>
      </div>
      <div className="pl-legend">
        <span>Planejado</span>
        <span>Executado</span>
        <span>Hoje · {short(today)}</span>
      </div>
      <div className="pl-scroll">
        <div className="pl-chart">
          <div className="pl-track">
            <span>Etapa e duração</span>
            <span>
              {intervals.map((t) => (
                <b style={{ left: left(t) }} key={t}>
                  {short(t)}
                </b>
              ))}
            </span>
          </div>
          {list.map((f) => (
            <div key={f.id}>
              {row(f, { kind: "phase", item: f }, false)}
              {show &&
                p.planning.tasks.filter((t) => t.phaseId === f.id).map((t) => row(t, { kind: "task", item: t }, true))}
            </div>
          ))}
        </div>
      </div>
      <small className="muted">
        {p.status === "Entregue"
          ? "Cronograma encerrado na entrega."
          : "Selecione uma linha para ajustar o prazo. Um atraso desloca as tarefas dependentes e mantém sua duração."}
      </small>
    </section>
  );
}

function TaskRow({ item, open, props }: { item: Task & { owner: string }; open: Open; props: ModuleProps }) {
  const {
    project: { planning: plan },
    today,
    send,
  } = props;
  const waiting = pendingDependencies(plan, item);
  const locked = waiting.length > 0;
  const late = item.progress < 100 && item.end < today;
  const room = plan.rooms.find((r) => r.id === item.roomId);
  const service = plan.services.find((s) => s.id === item.serviceId);
  return (
    <div className="pl-task">
      <div className="pl-name">
        <div className="actions">
          {props.project.status === "Entregue" ? (
            <strong>{item.name}</strong>
          ) : (
            <button type="button" className="pl-link" onClick={() => open({ kind: "task", item })}>
              {item.name}
            </button>
          )}
          {locked && (
            <Badge tone="warn">
              <LockKeyhole size={12} /> Bloqueada
            </Badge>
          )}
          {late && <Badge tone="danger">Atrasada</Badge>}
        </div>
        <small>{[service?.name, room?.name, item.owner || "A definir"].filter(Boolean).join(" · ")}</small>
        {locked && <small>Aguarda {waiting.map((t) => t.name).join(", ")}</small>}
      </div>
      <div className="pl-name">
        <span>{dates(item.start, item.end)}</span>
        <small>
          {duration(item)} {duration(item) === 1 ? "dia" : "dias"}
        </small>
      </div>
      <Meter value={item.progress} />
      <div className="actions">
        {item.progress !== 100 && !locked && (
          <button
            type="button"
            className="btn small"
            title="Concluir"
            aria-label={`Concluir ${item.name}`}
            onClick={() => send("plan.task.progress", { taskId: item.id, progress: 100 })}
          >
            <Check />
          </button>
        )}
        {props.project.status !== "Entregue" && <Edit label={item.name} action={() => open({ kind: "task", item })} />}
      </div>
    </div>
  );
}

function PhaseCard({
  f,
  items,
  open,
  props,
}: {
  f: Phase & { progress: number };
  items: (Task & { owner: string })[];
  open: Open;
  props: ModuleProps;
}) {
  const plan = props.project.planning;
  const editable = props.project.status !== "Entregue";
  return (
    <section className="card pl-phase">
      <div className="row pl-wrap">
        <div className="pl-name">
          <div className="actions">
            <h2>{f.name}</h2>
            <Badge tone={f.progress === 100 ? "good" : f.progress ? "info" : "neutral"}>{f.progress}%</Badge>
            {editable && <Edit label={f.name} action={() => open({ kind: "phase", item: f })} />}
          </div>
          <small>
            {dates(f.start, f.end)} · {duration(f)} {duration(f) === 1 ? "dia" : "dias"}
          </small>
        </div>
        {editable && (
          <div className="actions">
            <button type="button" className="btn small ghost" onClick={() => open({ kind: "service", phaseId: f.id })}>
              <Plus />
              Serviço
            </button>
            <button type="button" className="btn small" onClick={() => open({ kind: "task", phaseId: f.id })}>
              <Plus />
              Tarefa
            </button>
          </div>
        )}
      </div>
      {items.map((item) => (
        <TaskRow key={item.id} item={item} props={props} open={open} />
      ))}
      {plan.services.some((s) => s.phaseId === f.id) && (
        <details className="pl-services">
          <summary>
            <ChevronDown size={15} />
            Serviços da etapa
          </summary>
          {plan.services
            .filter((s) => s.phaseId === f.id)
            .map((s) => (
              <div className="row pl-wrap" key={s.id}>
                <span>
                  {s.name} {plan.rooms.find((r) => r.id === s.roomId)?.name}
                </span>
                {editable && (
                  <div className="actions">
                    <button
                      type="button"
                      className="btn small"
                      onClick={() => open({ kind: "task", phaseId: f.id, serviceId: s.id })}
                    >
                      <Plus />
                      Tarefa
                    </button>
                    <Edit label={s.name} action={() => open({ kind: "service", item: s })} />
                  </div>
                )}
              </div>
            ))}
        </details>
      )}
    </section>
  );
}

export function Plan(props: ModuleProps) {
  const { project: p, page, go, send } = props;
  const [dialog, open] = useState<CalendarDialog | null>(null);
  const [room, setRoom] = useState("");
  const [filter, setFilter] = useState("");
  const all = tasks(p);
  const visible = all.filter(
    (t) =>
      (!room || t.roomId === room) &&
      (!filter || (filter === "open" ? t.progress < 100 : pendingDependencies(p.planning, t).length)),
  );
  const list = phases(p).filter((f) => (!room && !filter) || visible.some((t) => t.phaseId === f.id));
  const schedule = page === "schedule";
  const ready = p.planning.phases.length > 0;
  const editable = p.status !== "Entregue";
  return (
    <div className="stack pl-page">
      <div className="page-head">
        <div>
          <h1>{schedule ? "Cronograma" : "Planejamento"}</h1>
          <p>
            {schedule
              ? "Acompanhe os prazos e remaneje as atividades da obra."
              : "Organize o trabalho por ambiente, etapa e responsável."}
          </p>
        </div>
        <div className="actions">
          <button type="button" className="btn" onClick={() => go(schedule ? "plan" : "schedule")}>
            {schedule ? <Layers /> : <CalendarDays />}
            {schedule ? "Planejamento" : "Cronograma"}
          </button>
          {editable && (
            <button type="button" className={`btn${!ready ? " primary" : ""}`} onClick={() => open({ kind: "phase" })}>
              <Plus />
              Nova etapa
            </button>
          )}
          {editable && ready && (
            <button type="button" className="btn primary" onClick={() => open({ kind: "task" })}>
              <Plus />
              Nova tarefa
            </button>
          )}
        </div>
      </div>
      {ready && editable && !schedule && <ScopeReview {...props} />}
      {ready && (
        <div className="card pl-overview">
          <div>
            <strong>Avanço físico</strong>
            <p className="muted">
              {all.filter((t) => t.progress === 100).length} de {all.length} tarefas concluídas · ponderado pela duração
            </p>
          </div>
          <Meter value={progress(p)} />
        </div>
      )}
      {!schedule && (
        <section className="card pl-filters">
          <div className="actions">
            <select aria-label="Filtrar por ambiente" value={room} onChange={(e) => setRoom(e.target.value)}>
              <option value="">Todos os ambientes</option>
              {p.planning.rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
            {editable && room && (
              <Edit
                label="ambiente"
                action={() => open({ kind: "room", item: p.planning.rooms.find((r) => r.id === room) })}
              />
            )}
            {editable && (
              <button type="button" className="btn small ghost" onClick={() => open({ kind: "room" })}>
                <Plus />
                Novo ambiente
              </button>
            )}
          </div>
          {ready && (
            <select aria-label="Filtrar tarefas" value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="">Todas as tarefas</option>
              <option value="open">Em aberto</option>
              <option value="blocked">Bloqueadas</option>
            </select>
          )}
        </section>
      )}
      {!ready && !editable ? (
        <Empty title="Obra entregue sem etapas registradas" />
      ) : !ready ? (
        <div className="card">
          <Empty
            title="Comece por uma etapa"
            detail="Defina um período para a primeira parte da obra. Depois, inclua tarefas e responsáveis."
          >
            <button type="button" className="btn" onClick={() => go("assistant")}>
              Planejar com o assistente <ArrowRight />
            </button>
          </Empty>
        </div>
      ) : schedule ? (
        <Timeline project={p} today={props.today} open={open} />
      ) : list.length ? (
        list.map((f) => (
          <PhaseCard key={f.id} f={f} items={visible.filter((t) => t.phaseId === f.id)} props={props} open={open} />
        ))
      ) : (
        <Empty title="Nenhuma tarefa neste filtro" />
      )}
      {dialog && <CalendarForm send={send} project={p} dialog={dialog} close={() => open(null)} />}
    </div>
  );
}
