import { brl, day } from "../domain/common.ts";
import type { ModuleProps } from "../domain/types.ts";
import { Empty } from "../ui/common.tsx";
import { Budget } from "./Budget.tsx";
import { Cashbook, Company } from "./Cashbook.tsx";
import { Changes } from "./Changes.tsx";
import { total } from "./contracts.ts";
import { historical } from "./insights.ts";
import { Stat } from "./Shared.tsx";
import "./finance.css";

function History(props: ModuleProps) {
  const { workspace, go } = props;
  const { projects, prices } = historical(workspace);
  const n = projects.length;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Histórico da empresa</h1>
          <p>Use obras entregues para comparar prazos e revisar estimativas.</p>
        </div>
      </div>
      {!n ? (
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
            {!prices.length ? (
              <Empty title="Sem materiais ou medições registrados" />
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Material ou função</th>
                      <th>Unidade</th>
                      <th>Média</th>
                      <th>Menor</th>
                      <th>Maior</th>
                      <th>Obras</th>
                    </tr>
                  </thead>
                  <tbody>
                    {prices.map((t) => (
                      <tr key={JSON.stringify([t.name, t.unit])}>
                        <td>{t.name}</td>
                        <td data-label="Unidade">{t.unit}</td>
                        <td data-label="Média">
                          <strong>{brl(t.average)}</strong>
                        </td>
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
