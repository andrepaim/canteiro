import { brl, day } from "../domain/common.ts";
import type { ModuleProps, Project } from "../domain/types.ts";
import { matchEvidence, pendingBank } from "../finance/reconcile.ts";
import { describeSuggestion } from "../intelligence/intake.ts";
import { inventory } from "../planning/resources.ts";
import { Badge } from "../ui/common.tsx";

export function purchases(p: Project) {
  const movements = pendingBank(p).map((e) => ({ entry: e, docs: matchEvidence(p, e.original).files }));
  const groups = p.planning.materials.map((material) => {
    const docs = p.files.filter((f) => f.intake?.linked === material.id || f.intake?.linked === "cost:" + material.id);
    const actions = p.inbox.entries.filter(
      (e) => e.status === "Pendente" && "materialId" in e.suggestion && e.suggestion.materialId === material.id,
    );
    const matches = movements.filter(
      (m) => m.entry.original.targetId === "cost:" + material.id || m.docs.some((d) => docs.includes(d.file)),
    );
    return { material, docs, actions, matches };
  });
  return groups.filter((g) => g.docs.length || g.actions.length || g.matches.length);
}
export function Purchases({ project: p, go }: ModuleProps) {
  const groups = purchases(p);
  if (!groups.length) return null;
  return (
    <details className="card auto-panel">
      <summary>Conferir compras por material ({groups.length})</summary>
      <div className="stack">
        {groups.map(({ material: m, docs, actions, matches }) => {
          const stock = inventory(m);
          return (
            <div className="file-preview" key={m.id}>
              <strong>{m.name}</strong>
              <small>
                {m.order
                  ? `Recebido · ${stock.delivered} de ${m.quantity} ${m.unit} · faltam ${stock.remaining} · previsto para ${day(m.order.expected)}`
                  : "Pedido em aberto para cotação"}
              </small>
              {docs.map((f) => {
                const a = f.intake;
                if (!a) return null;
                const previous = docs.find(
                  (other) => other.intake?.original === a.original && other.intake.version === a.version - 1,
                )?.intake;
                return (
                  <div className="stack" key={f.id}>
                    <a href={`/api/files/${p.id}/${f.id}`} target="_blank" rel="noreferrer">
                      {a.category} · {f.name} · v{a.version}
                    </a>
                    <small>
                      {a.party} {a.amount !== null && brl(a.amount)}{" "}
                      {a.details?.freight != null && " · frete " + brl(a.details.freight)}{" "}
                      {a.details?.validUntil && " · válida até " + day(a.details.validUntil)}
                    </small>
                    {previous?.amount != null && a.amount !== null && (
                      <small>Variação sobre a versão anterior · {brl(a.amount - previous.amount)}</small>
                    )}
                  </div>
                );
              })}
              {actions.map((e) => (
                <span key={e.id}>
                  <Badge tone="warn">A conferir</Badge> {describeSuggestion(p, e.suggestion)} · {e.text.slice(0, 140)}
                </span>
              ))}
              {matches.map((m) => (
                <small key={m.entry.id}>
                  Possível movimento · {m.entry.original.party} · {brl(m.entry.original.amount)} · {day(m.entry.day)}.
                  Confira a correspondência antes da baixa.
                </small>
              ))}
              <div className="actions">
                {!!actions.length && (
                  <button className="btn small" onClick={() => go("inbox")}>
                    Conferir sugestões
                  </button>
                )}
                {!!matches.length && (
                  <button className="btn small" onClick={() => go("finance")}>
                    Conferir extrato
                  </button>
                )}
                {!!docs.length && (
                  <button className="btn small" onClick={() => go("documents")}>
                    Ver documentos
                  </button>
                )}
                <button className="btn small" onClick={() => go("diary")}>
                  Abrir diário
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </details>
  );
}
