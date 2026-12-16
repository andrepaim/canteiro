import { useMemo, useState } from "react";
import { brl, day } from "../domain/common.ts";
import type { BriefPlan, ModuleProps } from "../domain/types.ts";
import { baseline, margin, quoteTotals, total } from "../finance/contracts.ts";
import { historical } from "../finance/insights.ts";
import { normalized } from "../planning/rules.ts";
import { Badge } from "../ui/common.tsx";
import { comparison, scheduleBenchmark } from "./insights.ts";

type Props = Pick<ModuleProps, "workspace" | "project">;
function References({
  projects,
  omit,
  exclude,
}: {
  projects: ReturnType<typeof historical>["projects"];
  omit: string[];
  exclude: (ids: string[]) => void;
}) {
  if (!projects.length) return null;
  return (
    <details>
      <summary>Escolher obras de referência ({projects.length - omit.length})</summary>
      <div className="stack">
        {projects.map((p) => (
          <label key={p.id} className="actions">
            <input
              type="checkbox"
              checked={!omit.includes(p.id)}
              onChange={(e) => exclude(e.target.checked ? omit.filter((id) => id !== p.id) : [...omit, p.id])}
            />
            {p.name} · {day(p.end)} · {p.duration} dias de {p.planned} previstos
          </label>
        ))}
      </div>
    </details>
  );
}
export function CostReview({ project: p, workspace, send, go, today }: ModuleProps) {
  const [omit, exclude] = useState<string[]>([]);
  const { items } = useMemo(() => comparison(p, workspace, omit), [p, workspace, omit]);
  const { projects } = useMemo(
    () => historical({ ...workspace, projects: workspace.projects.filter((x) => x.id !== p.id) }),
    [p.id, workspace],
  );
  if (!items.length) return null;
  const base = baseline(p),
    pending = p.finance.proposals.some((q) => q.status === "Aguardando");
  const totals = quoteTotals(base?.lines ?? p.finance.lines);
  const matched = items.filter((i) => i.delta !== undefined);
  const missingLabor =
    !p.planning.workers.length &&
    !(base?.lines ?? p.finance.lines).some((l) => l.mode === "labor" || l.mode === "daily");
  return (
    <details className="card">
      <summary>
        Conferir custos com cotações e histórico · {matched.length} de {items.length} materiais comparáveis
      </summary>
      <div className="stack">
        <small>
          Comparação por material, unidade e quantidade. Usa o pedido, a menor cotação ou a mediana de obras entregues,
          nessa ordem. Confira frete, validade, perdas e especificações antes de usar.
        </small>
        <References projects={projects} omit={omit} exclude={exclude} />
        {missingLabor && (
          <p className="negative">
            Confira se a mão de obra está incluída. Não há equipe nem item exclusivo de mão de obra.
          </p>
        )}
        {items.map(({ m, line, ref, offers, price, source, delta, mismatch }) => (
          <div className="stack" key={m.id}>
            <div className="actions">
              <strong>
                {m.name} · {m.quantity} {m.unit}
              </strong>
              {delta !== undefined && (
                <Badge tone={delta > 0 ? "warn" : "good"}>
                  {delta > 0 ? "+" : ""}
                  {brl(delta)} no custo
                </Badge>
              )}
            </div>
            {!line ? (
              <small>Sem item vinculado no orçamento.</small>
            ) : mismatch ? (
              <small className="negative">
                Confira unidades e quantidades · orçamento com {line.quantity} {line.unit}.
              </small>
            ) : (
              <small>
                Orçado · {brl(line.unitCost)}/{line.unit}
                {line.mode === "pass" ? " · reembolso" : ""}
              </small>
            )}
            {price === undefined ? (
              <small>Sem pedido, cotação ou referência histórica.</small>
            ) : (
              <small>
                {source} · {brl(price)}/{m.unit}
              </small>
            )}
            {offers.map((o) => (
              <small key={o.id}>
                {o.supplier} · {brl(o.price)}/{m.unit} · solicitada em {day(o.date)} · entrega {day(o.expected)}
                {o.expected && o.expected < today && !m.order ? " · reconfirmar prazo vencido" : ""}
              </small>
            ))}
            {ref && (
              <details>
                <summary>
                  {ref.sample} obras · faixa de {brl(ref.min)} a {brl(ref.max)}
                </summary>
                {ref.points.map((pt) => (
                  <p key={pt.id}>
                    {pt.name} · {day(pt.day)} · {brl(pt.price)}/{m.unit}
                  </p>
                ))}
              </details>
            )}
            {line && delta !== undefined && price !== undefined && delta !== 0 && (
              <>
                <small>
                  Margem simulada da proposta {base ? "original " : ""}com apenas esta troca ·{" "}
                  {totals.price && !totals.costUnknown
                    ? margin(totals.price, total([totals.cost, delta])).toLocaleString("pt-BR") + "%"
                    : "sem preço de venda"}
                </small>
                {base ? (
                  <div>
                    <button type="button" className="text-link" onClick={() => go("changes")}>
                      Avaliar alteração comercial
                    </button>
                  </div>
                ) : (
                  <>
                    <small>
                      O preço de venda permanece igual.
                      {pending ? " Ao aplicar, a proposta em análise será retirada do portal." : ""}
                    </small>
                    <div>
                      <button
                        type="button"
                        className="btn small"
                        onClick={() =>
                          send("finance.line.edit", {
                            ...line,
                            source: [line.source, source + " · " + brl(price) + "/" + m.unit]
                              .filter(Boolean)
                              .join("\n")
                              .slice(-2000),
                            unitCost: price,
                          })
                        }
                      >
                        Usar custo de {brl(price)} no orçamento
                      </button>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        ))}
      </div>
    </details>
  );
}

export function PriceBenchmarks({
  workspace,
  project,
  plan,
  adjust,
  apply,
}: Props & { plan: BriefPlan; adjust: (days: number[]) => void; apply: (index: number, price: number) => void }) {
  const [omit, exclude] = useState<string[]>([]);
  const { projects } = useMemo(
    () => historical({ ...workspace, projects: workspace.projects.filter((p) => p.id !== project.id) }),
    [project.id, workspace],
  );
  const { prices: selected, projects: comparable } = useMemo(
    () =>
      historical({
        ...workspace,
        projects: workspace.projects.filter((p) => p.id !== project.id && !omit.includes(p.id)),
      }),
    [project.id, workspace, omit],
  );
  const [adjusted, mark] = useState(false);
  if (!projects.length) return null;
  const duration = scheduleBenchmark(
    comparable,
    plan.phases.map((phase) => phase.days),
  );
  const matches = plan.materials.flatMap((m, i) => {
    const ref = selected.find(
      (row) => normalized(row.name) === normalized(m.name) && normalized(row.unit) === normalized(m.unit),
    );
    return ref ? [{ m, i, ref }] : [];
  });
  return (
    <details className="card">
      <summary>Histórico de custos e prazos · {matches.length} materiais comparáveis</summary>
      <div className="stack">
        <References projects={projects} omit={omit} exclude={exclude} />
        {!adjusted && duration && (
          <div className="stack">
            <p>
              Em {duration.sample} obras, o prazo total realizado foi de {duration.actual} dias para {duration.planned}{" "}
              previstos. Aplicando essa proporção por etapa, o plano teria {duration.sum} dias.
            </p>
            <small>Revise a semelhança das obras e as datas de entrega antes de ajustar.</small>
            {duration.sum <= 3650 && duration.suggested.some((d, i) => d !== plan.phases[i].days) && (
              <div>
                <button
                  type="button"
                  className="btn small"
                  onClick={() => {
                    adjust(duration.suggested);
                    mark(true);
                  }}
                >
                  Ajustar prazos do rascunho
                </button>
              </div>
            )}
          </div>
        )}
        {adjusted && <small>Prazos ajustados neste rascunho. Confira os dias em cada etapa.</small>}
        <small>Coincidência por nome e unidade. Confira a especificação e a data da referência.</small>
        {matches.map(({ m, i, ref }) => (
          <div key={m.name + i} className="stack">
            <strong>
              {m.name} · {brl(m.unitCost)}/{m.unit} no plano
            </strong>
            <small>
              {ref.sample} obras · {brl(ref.min)} a {brl(ref.max)} · mediana {brl(ref.median)}
            </small>
            <div>
              <button
                type="button"
                className="btn small"
                disabled={ref.median === m.unitCost}
                onClick={() => apply(i, ref.median)}
              >
                Usar mediana em {m.name}
              </button>
            </div>
          </div>
        ))}
      </div>
    </details>
  );
}
