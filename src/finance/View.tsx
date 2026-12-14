import { useState } from "react";
import { brl, day } from "../domain/common.ts";
import type { ModuleProps } from "../domain/types.ts";
import { Empty, Field } from "../ui/common.tsx";
import { Budget } from "./Budget.tsx";
import { Cashbook, Company } from "./Cashbook.tsx";
import { Changes } from "./Changes.tsx";
import { total } from "./contracts.ts";
import { historical } from "./insights.ts";
import { Stat } from "./Shared.tsx";
import "./finance.css";

function History(props: ModuleProps) {
  const { workspace, go } = props;
  const finished = workspace.projects.filter((p) => p.status === "Entregue");
  const [ignored, exclude] = useState<string[]>([]);
  const [since, setSince] = useState("");
  const [query, filter] = useState("");
  const { projects, prices: all } = historical({
    ...workspace,
    projects: finished.filter((p) => !ignored.includes(p.id) && (p.site.handoverDay || p.end) >= since),
  });
  const prices = all.filter((t) =>
    `${t.name} ${t.unit}`.toLocaleLowerCase("pt-BR").includes(query.trim().toLocaleLowerCase("pt-BR")),
  );
  const n = projects.length;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Histórico da empresa</h1>
          <p>Use obras entregues para comparar prazos e revisar estimativas.</p>
        </div>
      </div>
      {finished.length > 0 && (
        <details className="card fin-comparison">
          <summary>
            Selecionar obras comparáveis ({n} de {finished.length})
          </summary>
          <div className="stack">
            <Field label="Entregues desde">
              <input type="date" value={since} onChange={(e) => setSince(e.target.value)} />
            </Field>
            {finished.map((p) => (
              <label key={p.id}>
                <input
                  type="checkbox"
                  checked={!ignored.includes(p.id)}
                  onChange={(e) => exclude(e.target.checked ? ignored.filter((id) => id !== p.id) : [...ignored, p.id])}
                />
                {p.name} · {day(p.site.handoverDay || p.end)}
              </label>
            ))}
            <button
              type="button"
              className="btn small"
              onClick={() => {
                exclude([]);
                setSince("");
                filter("");
              }}
            >
              Limpar filtros
            </button>
          </div>
        </details>
      )}
      {!n && finished.length ? (
        <Empty title="Nenhuma entrega na seleção" detail="Inclua outras obras ou altere a data." />
      ) : !n ? (
        <Empty title="Nenhuma obra entregue" detail="Os comparativos aparecem após a primeira entrega registrada." />
      ) : (
        <>
          <div className="grid3">
            <Stat label="Obras entregues" value={String(n)} hint="Amostra dos indicadores" />
            <Stat label="Prazo médio" value={`${Math.round(total(projects.map((p) => p.duration)) / n)} dias`} />
            <Stat label="Contrato médio" value={Math.round(total(projects.map((p) => p.price)) / n)} />
          </div>
          <section className="card stack">
            <h2>Resultados por obra</h2>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Obra</th>
                    <th>Duração</th>
                    <th>Contrato</th>
                    <th>Orçado</th>
                    <th>Realizado</th>
                    <th>Resultado</th>
                  </tr>
                </thead>
                <tbody>
                  {projects.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <button className="btn small" onClick={() => go("summary", p.id)}>
                          {p.name}
                        </button>
                        <small>
                          {day(p.start)} a {day(p.end)}
                        </small>
                      </td>
                      <td data-label="Duração">
                        {p.duration} dias<small>{p.planned} previstos</small>
                      </td>
                      <td data-label="Contrato">{brl(p.price)}</td>
                      <td data-label="Orçado">{brl(p.estimated)}</td>
                      <td data-label="Realizado">{brl(p.actual)}</td>
                      <td data-label="Resultado">{brl(p.price - p.actual)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section className="card stack">
            <div>
              <h2>Referências de custo unitário</h2>
              <p>Preço médio por obra, com base nas entregas e medições. Compare apenas serviços equivalentes.</p>
            </div>
            <Field label="Filtrar por material, função ou unidade">
              <input
                type="search"
                value={query}
                onChange={(e) => filter(e.target.value)}
                placeholder="Ex. argamassa, diária, m²"
              />
            </Field>
            <small>
              Abra cada item para ver preços por obra. Em amostras com três obras ou mais, destacamos diferenças de pelo
              menos 25% em relação à mediana.
            </small>
            {!prices.length ? (
              <Empty title={query ? "Nenhuma referência encontrada" : "Sem materiais ou medições registrados"} />
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Material ou função</th>
                      <th>Unidade</th>
                      <th>Média</th>
                      <th>Mediana</th>
                      <th>Menor</th>
                      <th>Maior</th>
                      <th>Obras</th>
                    </tr>
                  </thead>
                  <tbody>
                    {prices.map((t) => (
                      <tr key={JSON.stringify([t.name, t.unit])}>
                        <td>
                          <details>
                            <summary>{t.name}</summary>
                            {t.points.map((point) => (
                              <div key={point.id}>
                                {point.name} · {day(point.day)} · {brl(point.price)}
                                {t.sample >= 3 && t.median > 0 && Math.abs(point.price - t.median) * 4 >= t.median && (
                                  <small className="negative">
                                    {point.price > t.median ? "Acima" : "Abaixo"} da faixa de referência
                                  </small>
                                )}
                              </div>
                            ))}
                          </details>
                        </td>
                        <td data-label="Unidade">{t.unit}</td>
                        <td data-label="Média">
                          <strong>{brl(t.average)}</strong>
                        </td>
                        <td data-label="Mediana">{brl(t.median)}</td>
                        <td data-label="Menor">{brl(t.min)}</td>
                        <td data-label="Maior">{brl(t.max)}</td>
                        <td data-label="Obras">{t.sample}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
      <Company {...props} />
    </>
  );
}
export function View(props: ModuleProps) {
  return (
    <div className="fin stack" key={props.page + props.project.id}>
      {props.page === "budget" ? (
        <Budget {...props} />
      ) : props.page === "finance" ? (
        <Cashbook {...props} />
      ) : props.page === "changes" ? (
        <Changes {...props} />
      ) : props.page === "history" ? (
        <History {...props} />
      ) : null}
    </div>
  );
}
