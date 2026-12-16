import { LockKeyhole, Settings2 } from "lucide-react";
import { useState } from "react";
import { brl, day, money } from "../domain/common.ts";
import type { ModuleProps, Page } from "../domain/types.ts";
import { explain } from "../intelligence/fields.tsx";
import { request } from "../ui/api.ts";
import { Badge, Field, Modal } from "../ui/common.tsx";
import { stamp } from "../ui/Investigation.tsx";
import type { Operation } from "./registry.ts";
import {
  type Capability,
  capabilities,
  permission,
  type Rule,
  type RuleField,
  type Rules,
  validateRule,
} from "./registry.ts";
import type { Decision, OperatorView } from "./types.ts";

export const groups: Record<Page, string> = {
  portfolio: "Minhas obras",
  summary: "Visão geral",
  plan: "Plano da obra",
  schedule: "Cronograma",
  budget: "Orçamento",
  materials: "Materiais",
  team: "Equipe",
  finance: "Financeiro",
  changes: "Alterações",
  diary: "Diário de obra",
  handover: "Entrega e garantias",
  inbox: "Caixa de entrada",
  assistant: "Assistente",
  reports: "Área do cliente",
  history: "Histórico",
  documents: "Arquivos",
  connections: "Integrações",
  settings: "Configurações",
};
const modes = {
  off: "Desativado",
  read: "Permitido",
  review: "Pedir aprovação",
  auto: "Automático com condições",
  human: "Somente pessoa",
  internal: "Sistema",
};
const folded = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
export const lookup = (key: string) => capabilities.find((c) => c.key === key);
export const actionName = (key: string) => lookup(key)?.label ?? key;
function amountText(cents: number | undefined) {
  return cents === undefined ? "" : (cents / 100).toFixed(2).replace(".", ",");
}
function summary(rule: Rule) {
  return [
    rule.scheduled && "Inclui agendamento",
    rule.startTime &&
      rule.endTime &&
      `${rule.startTime}–${rule.endTime} ${rule.startTime > rule.endTime ? "(até o dia seguinte)" : ""}`.trim(),
    rule.expires && `Até ${day(rule.expires)}`,
    rule.dailyLimit && `${rule.dailyLimit} por dia`,
    rule.amountLimit && `Limite de ${brl(rule.amountLimit)}`,
    rule.dailyAmount && `${brl(rule.dailyAmount)} por dia`,
    rule.maxQuantity && `Máx. ${rule.maxQuantity.toLocaleString("pt-BR")}`,
    rule.sources?.join(", "),
    rule.filters?.join(", "),
    rule.allowCompletion && "Permite concluir",
  ]
    .filter(Boolean)
    .join(" · ");
}

function label(cap: Capability, key: RuleField) {
  switch (key) {
    case "dailyLimit":
      return "Ações por dia";
    case "dailyAmount":
      return "Total por dia (R$)";
    case "maxQuantity":
      return cap.quantityLabel ?? "Quantidade máxima";
    case "amountLimit":
      return cap.key === "expense.create" ? "Valor abaixo de (R$)" : "Valor máximo (R$)";
    case "filters":
      return cap.filterLabel ?? "Filtro";
    case "allowCompletion":
      return "Permitir conclusão";
    case "scheduled":
      return "Permitir em buscas agendadas";
    case "expires":
      return "Válida até";
    default:
      return "Fontes";
  }
}
function Fields({
  cap,
  original,
  mode,
  today,
  scheduledAvailable,
}: {
  scheduledAvailable: boolean;
  cap: Capability;
  original: Rule;
  mode: Rule["mode"];
  today: string;
}) {
  return (
    <div className="form-grid">
      {cap.fields.map((key) => {
        const title = label(cap, key);
        const value = original[key];
        switch (key) {
          case "startTime":
            return (
              <fieldset className="op-inset full" key={key}>
                <legend>Horário de São Paulo</legend>
                <div className="form-grid">
                  <Field label="Início do período">
                    <input type="time" name="startTime" defaultValue={original.startTime} />
                  </Field>
                  <Field label="Fim do período">
                    <input type="time" name="endTime" defaultValue={original.endTime} />
                  </Field>
                </div>
                <small>
                  Deixe ambos em branco para permitir o dia inteiro. O acesso termina no horário final, mesmo que seja
                  no dia seguinte.
                </small>
              </fieldset>
            );
          case "endTime":
            return null;
          case "expires":
            return (
              <Field key={key} label={title} hint="Opcional">
                <input type="date" name={key} min={today} defaultValue={original.expires} />
              </Field>
            );
          case "scheduled":
          case "allowCompletion":
            return (
              (mode === "auto" || key === "scheduled") && (
                <label key={key} className="op-option">
                  <input
                    name={key}
                    type="checkbox"
                    disabled={key === "scheduled" && !scheduledAvailable}
                    defaultChecked={!!value && (key !== "scheduled" || scheduledAvailable)}
                  />
                  {title}
                </label>
              )
            );
          case "sources":
            return (
              mode === "auto" && (
                <fieldset key={key} className="op-inset full">
                  <legend>Restringir evidências a estas fontes</legend>
                  <div className="actions">
                    {(["WhatsApp", "Saldo", "Arquivo"] as const).map((source) => (
                      <label key={source}>
                        <input
                          type="checkbox"
                          name={key}
                          value={source}
                          defaultChecked={original.sources?.includes(source)}
                        />
                        {source}
                      </label>
                    ))}
                  </div>
                  <small>Sem seleção, valem as fontes autorizadas para esta ação.</small>
                </fieldset>
              )
            );
          case "filters":
            return (
              mode === "auto" && (
                <Field key={key} label={title} hint="Opcional. Um valor por linha.">
                  <textarea rows={2} name={key} defaultValue={original.filters?.join("\n")} />
                </Field>
              )
            );
          case "dailyLimit":
          case "maxQuantity":
          case "amountLimit":
          case "dailyAmount": {
            if (mode !== "auto") return null;
            const cash = key === "dailyAmount" || key === "amountLimit";
            const amount = original[key] ?? (key === "amountLimit" && cap.key === "expense.create" ? 50000 : undefined);
            return (
              <Field key={key} label={title}>
                <input
                  name={key}
                  required
                  inputMode={key === "dailyLimit" ? "numeric" : "decimal"}
                  defaultValue={cash ? amountText(amount) : amount?.toLocaleString("pt-BR", { useGrouping: false })}
                />
              </Field>
            );
          }
          default:
            return null;
        }
      })}
    </div>
  );
}
function parse(cap: Capability, mode: Rule["mode"], form: HTMLFormElement, original: Rule) {
  // Keep the limits when pausing a permission. Scheduling always needs a fresh opt-in.
  const { scheduled: _scheduled, expires: _expires, startTime: _startTime, endTime: _endTime, ...limits } = original;
  if (mode === "off") return validateRule(cap.key, { ...original, scheduled: undefined, mode });
  const values = new FormData(form),
    draft: Rule = mode === "review" ? { ...limits, mode } : { mode };
  for (const key of cap.fields) {
    const value = values.get(key)?.toString().trim();
    if (!value) continue;
    switch (key) {
      case "scheduled":
      case "allowCompletion":
        draft[key] = true;
        break;
      case "startTime":
      case "endTime":
        draft[key] = value;
        break;
      case "expires":
        draft.expires = value;
        break;
      case "dailyAmount":
      case "amountLimit":
        draft[key] = money(value);
        break;
      case "maxQuantity":
      case "dailyLimit":
        draft[key] = Number(value.replace(",", "."));
        break;
      case "sources":
        draft.sources = values.getAll(key) as Rule["sources"];
        break;
      case "filters":
        draft.filters = value
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean);
        break;
    }
  }
  if (!!draft.startTime !== !!draft.endTime || (draft.startTime && draft.startTime === draft.endTime))
    throw Error("Informe dois horários diferentes ou deixe ambos em branco.");
  return validateRule(cap.key, draft);
}

export type PanelProps = Pick<ModuleProps, "go" | "today" | "project" | "workspace"> & {
  view: OperatorView;
  activeRules: Rules;
  update: (view: OperatorView) => void;
  reload: () => void;
};
export const reasons = { deny: "Bloqueado", review: "Pedir aprovação", auto: "Execução automática" };
const getExamples = (view: OperatorView, key: string) =>
  view.drafts.flatMap((d) =>
    d.operations.filter((o) => o.key === key).map((operation) => ({ operation, name: d.goal || stamp(d.created) })),
  );

function RuleEditor({
  cap,
  project,
  activeRules,
  workspace,
  pausing,
  today,
  view,
  edit,
  save,
  reload,
}: PanelProps & {
  cap: Capability;
  pausing: boolean;
  edit: (c?: Capability) => void;
  save: (v: OperatorView) => void;
}) {
  const [version] = useState(view.version);
  const original: Rule = view.rules[cap.key] ?? { mode: "off" };
  const [mode, select] = useState<Rule["mode"]>(pausing ? "off" : original.mode);
  const [busy, wait] = useState(false);
  const [problem, fail] = useState("");
  const [confirm, check] = useState<Rule | undefined>(
    pausing ? { ...original, scheduled: undefined, mode: "off" } : undefined,
  );
  const [test, result] = useState<Decision>();
  const examples = getExamples(view, cap.key);
  function reset() {
    result(undefined);
    check(undefined);
    fail("");
  }
  async function act(form: HTMLFormElement, simulate: boolean) {
    wait(true);
    fail("");
    try {
      const rule = parse(cap, mode, form, original);
      if (simulate) {
        const input = new FormData(form);
        const base: Operation = examples[Number(input.get("example"))]?.operation ?? {
          key: cap.key,
          data: {},
          evidence: [],
        };
        const amount = input.get("amount")?.toString().trim(),
          quantity = input.get("quantity")?.toString().trim();
        const operation = {
          ...base,
          data: {
            ...base.data,
            ...(amount ? { amount: money(amount) } : {}),
            ...(quantity ? { quantity: Number(quantity.replace(",", ".")) } : {}),
          },
        };
        result(await request<Decision>("agent/simulate", { projectId: project.id, rule, operation }));
      } else if (!confirm || JSON.stringify(confirm) !== JSON.stringify(rule)) check(rule);
      else
        save(
          await request<OperatorView>(`agent/permissions/${encodeURIComponent(cap.key)}`, {
            projectId: project.id,
            version,
            rule,
          }),
        );
    } catch (e) {
      fail(explain(e));
      check(undefined);
    } finally {
      wait(false);
    }
  }
  return (
    <Modal title={cap.label} close={() => edit()}>
      <form
        className="stack op"
        onChange={reset}
        onSubmit={(e) => {
          e.preventDefault();
          void act(e.currentTarget, false);
        }}
      >
        {view.drafts.some((d) => d.status === "review" || d.status === "running") && (
          <p className="inline-error">
            Salvar esta permissão invalida os pedidos em andamento e as propostas pendentes desta obra.
          </p>
        )}
        <p className="muted">
          {project.name} · {groups[cap.page]}
        </p>
        {cap.description && <p>{cap.description}</p>}
        {cap.calculation?.sections && (
          <div className="op-inset">
            <h4>Autorize pelo menos uma seção</h4>
            <small>
              Cada seção exige todas as consultas indicadas. Desligar o cálculo mantém as consultas autorizadas
              separadamente.
            </small>
            {Object.entries(cap.calculation.sections).map(([name, keys]) => (
              <div className="row" key={name}>
                {keys.map((key) => (
                  <button type="button" key={key} className="btn small" onClick={() => edit(lookup(key))}>
                    {actionName(key)}
                  </button>
                ))}
                <small>
                  {keys.every((key) => permission(key, activeRules, today) === "read") ? "Permitido" : "Desativado"}
                </small>
              </div>
            ))}
          </div>
        )}
        {!!cap.requires.length && (
          <div className="op-inset">
            <h4>Permissões necessárias</h4>
            {cap.requires.map((key) => (
              <div className="row" key={key}>
                <button type="button" className="btn small" onClick={() => edit(lookup(key))}>
                  {actionName(key)}
                </button>
                <small>{modes[permission(key, activeRules, today)]}</small>
              </div>
            ))}
            <small>Abrir outra ação fecha esta edição sem salvar.</small>
          </div>
        )}
        <fieldset disabled={busy} className="op-fields stack">
          <Field label="Modo de acesso">
            <select value={mode} onChange={(e) => select(e.target.value as Rule["mode"])}>
              <option value="off">{modes.off}</option>
              {cap.level === "read" ? (
                <option value="read">{modes.read}</option>
              ) : (
                <option value="review">{modes.review}</option>
              )}
              {cap.level === "auto" && <option value="auto">{modes.auto}</option>}
            </select>
          </Field>
          {mode !== "off" && (
            <>
              <Fields
                scheduledAvailable={view.scheduledAvailable}
                cap={cap}
                original={original}
                today={today}
                mode={mode}
              />
              {!view.scheduledAvailable && <small>Agendamento indisponível no servidor.</small>}
              {cap.fields.includes("scheduled") && view.scheduledAvailable && (
                <small>
                  Ao permitir agendamento, autorizo o envio de evidências selecionadas e consultas autorizadas ao
                  provedor da obra. As chamadas podem consumir créditos.
                </small>
              )}
            </>
          )}
          {cap.level === "auto" && mode !== "off" && (
            <details className="op-inset">
              <summary>Simular condições</summary>
              <div className="stack">
                <small>
                  Teste com um exemplo da obra ou dados parciais. Sem evidência suficiente, a ação pode exigir revisão.
                  A simulação não grava dados nem consulta o modelo. A pausa da obra ou da empresa bloqueia as ações. O
                  modo de teste exige aprovação mesmo se a simulação permitir execução automática.
                </small>
                {!!examples.length && (
                  <Field label="Exemplo da obra">
                    <select name="example">
                      <option value="-1">Sem referência</option>
                      {examples.map(({ name, operation }, i) => (
                        <option key={name + JSON.stringify(operation)} value={i}>
                          {name.slice(0, 90)}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}
                {cap.fields.includes("amountLimit") && (
                  <Field label="Valor de teste (R$)">
                    <input name="amount" inputMode="decimal" />
                  </Field>
                )}
                {cap.fields.includes("maxQuantity") && (
                  <Field label="Quantidade de teste">
                    <input name="quantity" inputMode="decimal" />
                  </Field>
                )}
                <button
                  className="btn"
                  type="button"
                  onClick={(e) => {
                    if (e.currentTarget.form) void act(e.currentTarget.form, true);
                  }}
                >
                  Simular
                </button>
                {test && (
                  <p role="status">
                    <strong>{reasons[test.decision]}</strong> · {test.reason}
                    {workspace.defaults?.paused || view.paused
                      ? " Execução pausada."
                      : view.shadow && test.decision === "auto"
                        ? " Modo de teste ativo. A execução ainda exige aprovação."
                        : ""}
                  </p>
                )}
              </div>
            </details>
          )}
        </fieldset>
        {confirm && (
          <div className="op-inset" role="status">
            <strong>
              {cap.label} · {project.name}
            </strong>
            <p>
              {modes[original.mode]} → {modes[confirm.mode]}
            </p>
            <p>{summary(confirm)}</p>
            {confirm.mode === "off" && <p>Os limites ficam salvos. A retomada exige nova autorização.</p>}
            {confirm.mode === "auto" && (
              <p>
                Quando as condições forem atendidas e o modo de teste estiver desligado, esta ação poderá ser executada
                sem nova confirmação.
              </p>
            )}
          </div>
        )}
        {problem && (
          <div role="alert" className="inline-error">
            {problem}{" "}
            <button
              type="button"
              className="btn small"
              onClick={() => {
                edit();
                reload();
              }}
            >
              Recarregar permissões
            </button>
          </div>
        )}
        <div className="actions">
          <button type="submit" className="btn primary" disabled={busy}>
            {confirm ? "Confirmar alteração" : "Salvar permissão"}
          </button>
          {mode === "auto" && (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => {
                reset();
                select("review");
              }}
            >
              Voltar a pedir aprovação
            </button>
          )}
          {mode !== "off" && (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => {
                reset();
                select("off");
              }}
            >
              Pausar ação
            </button>
          )}
        </div>
        <details>
          <summary>Histórico da ação</summary>
          {view.activity.some((a) => a.key === cap.key) ? (
            view.activity
              .filter((a) => a.key === cap.key)
              .map((a) => (
                <p key={a.created + a.reason}>
                  <small>{stamp(a.created)}</small> · {a.reason}
                </p>
              ))
          ) : (
            <small>Ainda sem registros.</small>
          )}
        </details>
      </form>
    </Modal>
  );
}
function Controls({ project, view, update, reload }: PanelProps) {
  const [busy, wait] = useState(false),
    [error, fail] = useState("");
  const [shadow, test] = useState(view.shadow);
  async function save(form: FormData) {
    wait(true);
    fail("");
    try {
      update(
        await request<OperatorView>("agent/permissions", {
          projectId: project.id,
          version: view.version,
          paused: form.has("paused"),
          shadow,
          dailyLimit: Number(form.get("dailyLimit")),
        }),
      );
    } catch (e) {
      fail(explain(e));
    } finally {
      wait(false);
    }
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save(new FormData(e.currentTarget));
      }}
    >
      <fieldset disabled={busy} className="op-fields op-inset">
        <div className="row">
          <h3>Execução nesta obra</h3>
          <Badge>
            {view.used} de {view.dailyLimit} pedidos hoje
          </Badge>
        </div>
        <label>
          <input type="checkbox" name="paused" defaultChecked={view.paused} /> Pausar operador nesta obra
        </label>
        <label>
          <input type="checkbox" checked={shadow} onChange={(e) => test(e.target.checked)} /> Modo de teste · revisar
          até as ações automáticas
        </label>
        {view.shadow && !shadow && (
          <label className="op-option">
            <input type="checkbox" required /> Autorizo a execução sem aprovação de cada ação automática que atender às
            condições.
          </label>
        )}
        <div className="actions">
          <label>
            Pedidos por dia{" "}
            <input type="number" name="dailyLimit" min="1" max="50" required defaultValue={view.dailyLimit} />
          </label>
          <button className="btn small">Salvar execução</button>
        </div>
        {!view.scheduledAvailable && <small>Agendamento indisponível no servidor.</small>}
        {view.drafts.some((d) => d.status === "review" || d.status === "running") && (
          <small>Mudanças de configuração invalidam os pedidos em andamento e as propostas pendentes.</small>
        )}
        {error && (
          <p role="alert" className="inline-error">
            {error}{" "}
            <button className="btn small" type="button" onClick={reload}>
              Recarregar
            </button>
          </p>
        )}
      </fieldset>
    </form>
  );
}
function effective(cap: Capability, { view, today, workspace, activeRules }: PanelProps) {
  if (cap.level === "human" || cap.level === "internal")
    return {
      mode: cap.level,
      reason:
        cap.level === "human"
          ? "Apenas pela interface, com decisão humana."
          : "Processo interno sem acesso pelo modelo.",
    };
  const original = view.rules[cap.key];
  const manual = permission(cap.key, activeRules, today);
  const blocked = cap.requires.filter((key) => permission(key, activeRules, today) === "off");
  if (!original || original.mode === "off") return { mode: "off", reason: "" } as const;
  if (workspace.defaults?.paused) return { mode: "off", reason: "Automação pausada em Configurações." } as const;
  if (view.paused) return { mode: "off", reason: "Operador pausado nesta obra." } as const;
  if (original.expires && original.expires < today) return { mode: "off", reason: "Permissão vencida." } as const;
  if (original.startTime && !activeRules[cap.key])
    return { mode: "off", reason: "Fora do horário autorizado." } as const;
  if (blocked.length) return { mode: "off", reason: `Ative também · ${blocked.map(actionName).join(", ")}` } as const;
  if (cap.calculation?.sections && manual === "off")
    return { mode: "off", reason: "Autorize as consultas de pelo menos uma seção." } as const;
  if (view.shadow && manual === "auto") return { mode: "review", reason: "Modo de teste ativo." } as const;
  return {
    mode: manual,
    reason:
      original.scheduled && (!view.scheduledAvailable || permission(cap.key, activeRules, today, true) === "off")
        ? "Verifique o agendamento e as permissões necessárias."
        : "",
  };
}
export function Permissions(props: PanelProps) {
  const { view, project, update, go } = props;
  const [text, search] = useState(""),
    [mode, filter] = useState(""),
    [area, select] = useState("");
  const [selected, setSelected] = useState<Capability>();
  const [pausing, pause] = useState(false);
  function edit(next?: Capability) {
    pause(false);
    setSelected(next);
  }
  const [notice, tell] = useState("");
  const catalog = capabilities.filter((cap) => view.unified || !cap.calculation);
  const rows = catalog
    .map((cap) => {
      const activity = view.activity.find((a) => a.key === cap.key);
      const pending = view.drafts.some((d) => d.status === "review" && d.operations.some((o) => o.key === cap.key));
      const group = cap.level === "internal" ? "internal" : cap.page;
      return { cap, activity, pending, group, ...effective(cap, props) };
    })
    .filter(
      (r) =>
        (!area || area === r.group) &&
        (!mode ||
          mode === r.mode ||
          (mode === "recent" && r.activity) ||
          (mode === "pending" && r.pending) ||
          (mode === "eligible" && r.cap.level === "auto")) &&
        folded([r.cap.label, r.cap.key, groups[r.cap.page]].join(" ")).includes(folded(text)),
    );
  return (
    <div className="stack">
      <Controls
        key={view.version}
        {...props}
        update={(next) => {
          update(next);
          tell("Execução atualizada.");
        }}
      />
      <div className="grid3">
        <Field label="Buscar ação">
          <input
            type="search"
            value={text}
            onChange={(e) => search(e.target.value)}
            placeholder="Ex. entrega, despesa"
          />
        </Field>
        <Field label="Área da obra">
          <select value={area} onChange={(e) => select(e.target.value)}>
            <option value="">Todas as áreas</option>
            {Object.entries(groups).map(([key, name]) => (
              <option value={key} key={key}>
                {name}
              </option>
            ))}
            <option value="internal">Funcionamento do sistema</option>
          </select>
        </Field>
        <Field label="Filtrar permissões">
          <select value={mode} onChange={(e) => filter(e.target.value)}>
            <option value="">Todos os modos</option>
            {Object.entries(modes).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
            <option value="eligible">Aceitam automação</option>
            <option value="recent">Com atividade recente</option>
            <option value="pending">Com revisão pendente</option>
          </select>
        </Field>
      </div>
      {notice && (
        <p role="status" className="positive">
          {notice}
        </p>
      )}
      <small>
        {project.name} · {rows.length} de {catalog.length} ações
      </small>
      {Object.entries({ ...groups, internal: "Funcionamento do sistema" }).map(([page, label]) => {
        const items = rows.filter((r) => r.group === page);
        return (
          items.length > 0 && (
            <section key={page}>
              <h3>{label}</h3>
              {items.map(({ cap, mode, reason, activity, pending }) => {
                const rule = view.rules[cap.key];
                return (
                  <div className="op-rule" key={cap.key}>
                    <div>
                      <strong>{cap.label}</strong>
                      {rule && summary(rule) && <small>{summary(rule)}</small>}
                      {activity && (
                        <small>
                          {stamp(activity.created)} · {activity.reason}
                        </small>
                      )}
                      {pending && <small>Revisão pendente</small>}
                    </div>
                    <div>
                      <Badge
                        tone={
                          mode === "auto" ? "good" : mode === "review" ? "warn" : mode === "read" ? "info" : "neutral"
                        }
                      >
                        {modes[mode]}
                      </Badge>
                      {rule && rule.mode !== mode && <small>Configurado · {modes[rule.mode]}</small>}
                      {reason && <small>{reason}</small>}
                    </div>
                    {cap.level === "human" || cap.level === "internal" ? (
                      cap.level === "human" ? (
                        <button className="btn small" onClick={() => go(cap.page)}>
                          <LockKeyhole /> {groups[cap.page]}
                        </button>
                      ) : (
                        <LockKeyhole size={16} aria-hidden />
                      )
                    ) : (
                      <div className="actions">
                        <button
                          className="btn small"
                          aria-label={`Configurar ${cap.label}`}
                          onClick={() => {
                            tell("");
                            edit(cap);
                          }}
                        >
                          <Settings2 />
                          Configurar
                        </button>
                        {rule && rule.mode !== "off" && (
                          <button
                            className="btn small"
                            aria-label={`Pausar ${cap.label}`}
                            onClick={() => {
                              tell("");
                              pause(true);
                              setSelected(cap);
                            }}
                          >
                            Pausar
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </section>
          )
        );
      })}
      {selected && (
        <RuleEditor
          key={selected.key}
          {...props}
          cap={selected}
          pausing={pausing}
          edit={edit}
          save={(v) => {
            update(v);
            edit(undefined);
            tell(`Permissão salva · ${selected.label}`);
          }}
        />
      )}
    </div>
  );
}
