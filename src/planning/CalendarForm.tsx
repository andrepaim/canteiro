import { useState } from "react";
import { day, distance, shift } from "../domain/common.ts";
import type { ModuleProps } from "../domain/types.ts";
import { Field } from "../ui/common.tsx";
import { duration, type Phase, type Room, type Service, type Task } from "./rules.ts";
import { Form, field } from "./shared.tsx";

export type CalendarDialog =
  | { kind: "room"; item?: Room }
  | { kind: "phase"; item?: Phase }
  | { kind: "service"; item?: Service; phaseId?: string }
  | { kind: "task"; item?: Task; phaseId?: string; workerId?: string; serviceId?: string };
type Props = Pick<ModuleProps, "project" | "send"> & { dialog: CalendarDialog; close: () => void };

function Period({ initial }: { initial: { start: string; end: string } }) {
  const [start, setStart] = useState(initial.start);
  const [end, setEnd] = useState(initial.end);
  const [days, setDays] = useState(String(duration(initial)));
  function fromDuration(start: string, text: string) {
    if (start && Number.isInteger(Number(text)) && Number(text) > 0 && Number(text) <= 3650)
      setEnd(shift(start, Number(text) - 1));
  }
  return (
    <div className="full pl-period">
      <Field label="Início">
        <input
          type="date"
          name="start"
          required
          value={start}
          onChange={(e) => {
            setStart(e.target.value);
            fromDuration(e.target.value, days);
          }}
        />
      </Field>
      <Field label="Fim">
        <input
          type="date"
          name="end"
          min={start}
          required
          value={end}
          onChange={(e) => {
            const value = e.target.value;
            setEnd(value);
            if (start && value) setDays(String(distance(start, value) + 1));
          }}
        />
      </Field>
      <Field label="Dias corridos">
        <input
          type="number"
          min="1"
          max="3650"
          required
          value={days}
          onChange={(e) => {
            setDays(e.target.value);
            fromDuration(start, e.target.value);
          }}
        />
      </Field>
    </div>
  );
}

export function CalendarForm({ project, send, dialog, close }: Props) {
  const plan = project.planning;
  const assignment = dialog.kind === "service" || dialog.kind === "task" ? dialog : null;
  const task = dialog.kind === "task" ? dialog.item : null;
  const [phaseId, setPhaseId] = useState(assignment?.item?.phaseId ?? assignment?.phaseId ?? plan.phases[0]?.id ?? "");
  const [serviceId, setServiceId] = useState(
    dialog.kind === "task" ? (dialog.item?.serviceId ?? dialog.serviceId ?? "") : "",
  );
  const phase = plan.phases.find((f) => f.id === phaseId);
  const service = plan.services.find((s) => s.id === serviceId);
  const { item, kind } = dialog;
  const last = plan.phases.at(-1);
  const nextStart = last && last.end < project.end ? shift(last.end, 1) : project.start;
  const title = {
    task: ["Nova tarefa", "Editar tarefa"],
    room: ["Novo ambiente", "Editar ambiente"],
    service: ["Novo serviço", "Editar serviço"],
    phase: ["Nova etapa", "Editar etapa"],
  }[kind][item ? 1 : 0];
  const placeholders = {
    room: "Ex. Cozinha",
    phase: "Ex. Instalações",
    task: "Ex. Instalar luminárias",
    service: "Ex. Iluminação",
  };
  const name = (
    <div className="full">
      <Field label="Nome">
        <input name="name" required maxLength={180} placeholder={placeholders[kind]} defaultValue={item?.name} />
      </Field>
    </div>
  );
  return (
    <Form
      title={title}
      send={send}
      close={close}
      command={`plan.${kind}.save`}
      payload={(d) => {
        const base = { id: item?.id, name: field(d, "name") };
        const period = { start: field(d, "start"), end: field(d, "end") };
        const scope = { roomId: service?.roomId || field(d, "roomId"), phaseId };
        switch (kind) {
          case "room":
            return base;
          case "phase":
            return { ...base, ...period };
          case "service":
            return { ...base, ...scope };
          case "task":
            return {
              ...base,
              ...period,
              ...scope,
              serviceId,
              workerId: field(d, "workerId"),
              progress: Number(field(d, "progress")),
              dependencies: d.getAll("dependencies"),
            };
        }
      }}
    >
      {name}
      {kind === "phase" && (
        <>
          <Period initial={dialog.item ?? { start: nextStart, end: nextStart }} />
          <small className="full muted">
            Mudar o início desloca as tarefas da etapa. A etapa inclui todo o período das suas tarefas.
          </small>
        </>
      )}
      {assignment && (
        <>
          <Field label="Etapa">
            <select
              required
              name="phaseId"
              value={phaseId}
              onChange={(e) => {
                setPhaseId(e.target.value);
                setServiceId("");
              }}
            >
              {plan.phases.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Ambiente">
            <select
              key={serviceId}
              disabled={!!service?.roomId}
              name="roomId"
              defaultValue={service?.roomId || assignment.item?.roomId || ""}
            >
              <option value="">Qualquer ambiente</option>
              {plan.rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </Field>
        </>
      )}
      {kind === "service" && dialog.item && (
        <small className="full muted">
          Ao salvar, as tarefas deste serviço acompanham a etapa e o ambiente selecionados.
        </small>
      )}
      {kind === "task" && (
        <>
          <Field label="Serviço">
            <select name="serviceId" value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
              <option value="">Sem serviço</option>
              {plan.services
                .filter((s) => s.phaseId === phaseId)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Responsável" hint={!plan.workers.length ? "Cadastre pessoas em Equipe." : undefined}>
            <select name="workerId" defaultValue={task?.workerId ?? dialog.workerId ?? ""}>
              <option value="">A definir</option>
              {plan.workers.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </Field>
          <Period
            key={task?.id ?? phaseId}
            initial={task ?? { start: phase?.start ?? project.start, end: phase?.start ?? project.start }}
          />
          <Field label="Avanço físico (%)">
            <input name="progress" type="number" required defaultValue={task?.progress ?? 0} min="0" max="100" />
          </Field>
          <small className="muted pl-tip">Informe 100% para concluir. O avanço da obra é ponderado pela duração.</small>
          {plan.tasks.some((t) => t.id !== task?.id) && (
            <fieldset className="full pl-deps">
              <legend>Depende de</legend>
              <small className="muted">
                O início é ajustado para depois das tarefas marcadas. Conclua todas para liberar o avanço.
              </small>
              <div>
                {plan.tasks
                  .filter((t) => t.id !== task?.id)
                  .map((t) => (
                    <label className="pl-check" key={t.id}>
                      <input
                        type="checkbox"
                        name="dependencies"
                        value={t.id}
                        defaultChecked={task?.dependencies.includes(t.id)}
                      />
                      {t.name} · {day(t.end)}
                    </label>
                  ))}
              </div>
            </fieldset>
          )}
        </>
      )}
    </Form>
  );
}
