import { Sparkles } from "lucide-react";
import { useState } from "react";
import type { Project } from "../domain/types.ts";
import { accounts } from "../finance/model.ts";
import { Badge } from "../ui/common.tsx";
import { api, explain } from "./fields.tsx";
import { describeSuggestion, labels } from "./intake.ts";
import type { Candidate } from "./schema.ts";
import "./analysis.css";

type Props = { project: Project; items: Candidate[]; onResult: (items: Candidate[]) => void };
export function Analysis(props: Props) {
  const { items, project } = props;
  if (!items.length || items.some((i) => !["Saldo", "WhatsApp", "Exemplo"].includes(i.origin))) return null;
  // Changing any part of the selection invalidates both consent and pending responses.
  const selection = JSON.stringify([project.id, items]);
  return <Selection {...props} key={selection} />;
}

function Selection({ project, items, onResult }: Props) {
  const [consent, allow] = useState(false);
  const [results, show] = useState<Candidate[]>();
  const [chosen, choose] = useState<string[]>([]);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const limit = items.length > 20;
  const bank = items.filter((i) => i.suggestion.kind === "payment").length;
  const open = accounts(project);
  function describeRow(item: Candidate) {
    const s = item.suggestion;
    if (s.kind === "payment") {
      const account = open.find((t) => t.id === s.targetId);
      return account ? `Vínculo com ${account.name} · ${account.party}` : "Sem vínculo sugerido";
    }
    return `${labels[s.kind]} · ${describeSuggestion(project, s)}`;
  }
  async function run() {
    if (!consent || busy || limit) return;
    wait(true);
    fail("");
    allow(false);
    try {
      const data = await api<Candidate[]>("analyze", { projectId: project.id, items, consent: true });
      if (data.length !== items.length || items.some((item, i) => data[i]?.ref !== item.ref))
        throw Error("A seleção mudou. Faça a análise novamente.");
      show(data);
    } catch (e) {
      fail(explain(e));
    } finally {
      wait(false);
    }
  }
  return (
    <details className="ai-analysis">
      <summary>
        <Sparkles size={16} /> Analisar seleção com OpenAI
      </summary>
      {limit ? (
        <p>Selecione até 20 registros por análise. A importação local continua disponível.</p>
      ) : results ? (
        <div className="ai-review-set">
          <p>Escolha as interpretações que deseja usar na prévia. Confira a evidência original antes de importar.</p>
          <div className="ai-choices">
            {results.map((row, i) => {
              const before = items[i];
              const different = describeRow(row) !== describeRow(before);
              const context = row.context?.slice(before.context?.length || 0).trim();
              return (
                <label className="ai-check" key={row.ref}>
                  <input
                    type="checkbox"
                    checked={chosen.includes(row.ref)}
                    onChange={(e) =>
                      choose(e.target.checked ? [...chosen, row.ref] : chosen.filter((id) => id !== row.ref))
                    }
                  />
                  <span>
                    {context?.includes("Ambíguo") && <Badge tone="warn">Conferir ambiguidade</Badge>}
                    <strong>{describeRow(row)}</strong>
                    {different && <small>Prévia local · {describeRow(before)}</small>}
                    <span className="ai-excerpt">{before.text.slice(0, 200)}</span>
                    <span className="ai-reason">{context}</span>
                  </span>
                </label>
              );
            })}
          </div>
          <div className="actions">
            <button
              type="button"
              className="btn small"
              onClick={() => {
                show(undefined);
                choose([]);
              }}
            >
              Manter prévia local
            </button>
            <button
              type="button"
              className="btn primary small"
              disabled={!chosen.length}
              onClick={() => onResult(items.map((item, i) => (chosen.includes(item.ref) ? results[i] : item)))}
            >
              Usar na prévia ({chosen.length})
            </button>
          </div>
        </div>
      ) : (
        <div className="ai-review-set">
          <p>
            {items.length - bank} mensagens e {bank} movimentos selecionados. Enviamos o texto das mensagens, nomes de
            até 80 tarefas, 80 materiais e 80 cotações, progresso, datas e códigos de até 80 profissionais, com unidades
            e formas de contratação. O filtro tenta ocultar contatos, documentos e nomes conhecidos. Confira se o texto
            pode ser compartilhado, pois ainda pode conter dados pessoais.
          </p>
          <p>
            Do extrato e das contas da obra seguem apenas sentido, tipo de conta a conciliar, datas relativas e códigos
            de valor e contraparte. Os códigos permitem comparar coincidências. Descrições e identificadores bancários
            ficam fora da consulta à OpenAI.
          </p>
          <label className="ai-check">
            <input type="checkbox" checked={consent} disabled={busy} onChange={(e) => allow(e.target.checked)} />
            Autorizo o envio dessa seleção à OpenAI. A consulta usa o plano ou os créditos da conta conectada.
          </label>
          <div>
            <button type="button" className="btn small" disabled={!consent || busy} onClick={run}>
              {busy ? "Analisando…" : "Analisar com OpenAI"}
            </button>
          </div>
          {error && <p role="alert">{error} Você pode importar a prévia local.</p>}
        </div>
      )}
    </details>
  );
}
