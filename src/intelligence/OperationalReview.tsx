import { brl, day } from "../domain/common.ts";
import type { Project, Suggestion, Workspace } from "../domain/types.ts";
import { inventory } from "../planning/resources.ts";
import { amount } from "../planning/rules.ts";
import { Field } from "../ui/common.tsx";
import { Currency, NumberInput, Text } from "./fields.tsx";
import { FollowupFields } from "./Operations.tsx";
import { previewDelay } from "./operations.ts";

export function DelayImpact({
  p,
  workspace,
  s,
}: {
  p: Project;
  workspace: Workspace;
  s: Extract<Suggestion, { kind: "delay" }>;
}) {
  try {
    const { changed, collisions, alternatives } = previewDelay(p, workspace, s.taskId, s.end);
    return (
      <div className="full ai-evidence">
        <strong>Impacto no cronograma · {changed.length} tarefas</strong>
        {changed.map((t) => (
          <small key={t.id}>
            {t.name} · {day(t.previous.start)} – {day(t.previous.end)} → {day(t.start)} – {day(t.end)}
            {t.absorbed > 0 && ` · folga anterior de ${t.absorbed} dias`}
          </small>
        ))}
        {collisions.map((c) => (
          <small key={c.name + c.project.id}>
            Conflito de {c.name} com {c.project.name} · {day(c.start)} – {day(c.end)}
          </small>
        ))}
        {alternatives.map((a) => (
          <small key={a.name + a.start}>
            {a.name} · livre em outras obras a partir de {day(a.start)}. Ajuste no cronograma.
          </small>
        ))}
      </div>
    );
  } catch {
    return <small className="full">Confira as datas da tarefa e as dependências antes de confirmar.</small>;
  }
}

type Props = { p: Project; s: Suggestion; set: (s: Suggestion) => void; today: string };
export function OperationalReview({ p, s, set, today }: Props) {
  switch (s.kind) {
    case "delivery":
    case "return": {
      const selected = p.planning.materials.find((m) => m.id === s.materialId);
      const stock = selected && inventory(selected);
      const incoming = s.kind === "delivery";
      const limit = stock && (incoming ? stock.remaining : stock.available);
      return (
        <>
          <Field label="Pedido">
            <select
              required
              value={s.materialId}
              onChange={(e) => {
                const materialId = e.target.value;
                if (incoming) set({ ...s, materialId, quantity: null });
                else set({ ...s, materialId, quantity: NaN });
              }}
            >
              <option value="">Escolha o pedido</option>
              {p.planning.materials
                .filter((m) => m.order)
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} · {m.unit}
                  </option>
                ))}
            </select>
          </Field>
          <Field label={incoming ? "Recebido em" : "Devolvido em"}>
            <input
              type="date"
              required
              min={selected?.order?.day}
              max={today}
              value={s.day}
              onChange={(e) => set({ ...s, day: e.target.value })}
            />
          </Field>
          <NumberInput
            title={`Quantidade ${incoming ? "recebida" : "devolvida"} (${selected?.unit ?? "un"})`}
            value={s.quantity ?? NaN}
            min={0.001}
            max={limit ?? 1000000}
            step={0.001}
            set={(quantity) => set({ ...s, quantity })}
          />
          {selected && limit !== undefined && (
            <div>
              <strong>
                {incoming ? "A receber" : "Em estoque"} · {limit} {selected.unit}
              </strong>
              <p>
                {s.quantity && s.quantity > 0 && s.quantity <= limit
                  ? `Após confirmar, restarão ${Math.round((limit - s.quantity) * 1000) / 1000} ${selected.unit}.`
                  : "Informe a quantidade verificada nesta movimentação."}
              </p>
            </div>
          )}
        </>
      );
    }
    case "quote": {
      const selected = p.planning.materials.find((m) => m.id === s.materialId);
      const quote = selected?.quotes.find((q) => q.id === s.quoteId);
      const options = p.planning.materials
        .filter((m) => !m.order)
        .flatMap((m) =>
          m.quotes.map((q) => ({ q, m, vendor: p.planning.suppliers.find((v) => v.id === q.supplierId)?.name })),
        );
      return (
        <>
          <Field label="Cotação solicitada">
            <select
              required
              value={s.quoteId}
              onChange={(e) => {
                const row = options.find((o) => o.q.id === e.target.value);
                if (row) set({ ...s, quoteId: row.q.id, materialId: row.m.id });
              }}
            >
              <option value="">Escolha o fornecedor e o material</option>
              {options.map(({ m, q, vendor }) => (
                <option key={q.id} value={q.id}>
                  {vendor} · {m.name} ({m.unit})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Previsão de entrega">
            <input
              type="date"
              required
              min={quote?.requested}
              value={s.expected}
              onChange={(e) => set({ ...s, expected: e.target.value })}
            />
          </Field>
          <Currency title="Custo por unidade (R$)" value={s.unitCost} set={(unitCost) => set({ ...s, unitCost })} />
          {selected && (
            <div>
              <small>
                Orçado · {brl(selected.unitCost)}/{selected.unit}
              </small>
              {quote?.unitCost != null && (
                <p>
                  Resposta anterior · {brl(quote.unitCost)} · {day(quote.expected)}
                </p>
              )}
              <p>
                Novo total para {selected.quantity} {selected.unit} · {total(selected.quantity, s.unitCost)}
              </p>
            </div>
          )}
          <small className="full">
            Atualiza apenas a cotação. Confira frete, impostos, unidade e validade antes de emitir o pedido.
          </small>
        </>
      );
    }
    case "work": {
      const worker = p.planning.workers.find((w) => w.id === s.workerId);
      const duplicate = worker?.logs.some((l) => l.day === s.day);
      return (
        <>
          <Field label="Profissional">
            <select
              required
              value={s.workerId}
              onChange={(e) => set({ ...s, workerId: e.target.value, quantity: NaN })}
            >
              <option value="">Escolha o profissional</option>
              {p.planning.workers.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} · {w.basis}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Trabalho realizado em">
            <input
              type="date"
              required
              max={today}
              value={s.day}
              onChange={(e) => set({ ...s, day: e.target.value })}
            />
          </Field>
          <NumberInput
            title={`Quantidade (${worker?.unit ?? "un"})`}
            min={0.001}
            max={
              worker?.basis === "Hora" ? 24 : worker?.basis === "Diária" || worker?.basis === "Empreitada" ? 1 : 1000000
            }
            step={0.001}
            value={s.quantity}
            set={(quantity) => set({ ...s, quantity })}
          />
          {worker && (
            <p>
              {duplicate
                ? "Já existe apontamento neste dia. Confira em Equipe."
                : `Custo estimado · ${total(s.quantity, worker.rate)}. Não registra pagamento.`}
            </p>
          )}
          <div className="full">
            <Field label="Observações">
              <input maxLength={300} value={s.note} onChange={(e) => set({ ...s, note: e.target.value })} />
            </Field>
          </div>
        </>
      );
    }
    case "diary":
      return (
        <div className="full stack">
          <Field label="Dia do registro">
            <input
              type="date"
              required
              max={today}
              value={s.day}
              onChange={(e) => set({ ...s, day: e.target.value })}
            />
          </Field>
          <Field label="Relato">
            <textarea
              required
              rows={4}
              maxLength={4000}
              value={s.text}
              onChange={(e) => set({ ...s, text: e.target.value })}
            />
          </Field>
          <Field label="Próximos passos" hint="O registro ficará privado.">
            <textarea maxLength={2000} value={s.next} onChange={(e) => set({ ...s, next: e.target.value })} />
          </Field>
        </div>
      );
    case "warranty":
      return (
        <>
          <Text title="Garantia" value={s.title} set={(title) => set({ ...s, title })} />
          <Text title="Fornecedor" value={s.provider} set={(provider) => set({ ...s, provider })} />
          <Field label="Vencimento">
            <input required type="date" value={s.until} onChange={(e) => set({ ...s, until: e.target.value })} />
          </Field>
          <Field label="Revisão" hint="A garantia ficará privada.">
            <input
              type="date"
              value={s.reminder}
              max={s.until}
              onChange={(e) => set({ ...s, reminder: e.target.value })}
            />
          </Field>
        </>
      );
    case "followup":
    case "issue": {
      return (
        <>
          <div className="full">
            <Field label="Destino">
              <select
                value={s.kind}
                onChange={(e) =>
                  set(
                    e.target.value === "issue"
                      ? { kind: "issue", title: s.title, detail: s.detail }
                      : {
                          kind: "followup",
                          title: s.title,
                          detail: s.detail,
                          owner: "",
                          due: "",
                          category: "Providência",
                        },
                  )
                }
              >
                <option value="followup">Acompanhamento interno</option>
                <option value="issue">Defeito ou impedimento da entrega</option>
              </select>
            </Field>
          </div>
          {s.kind === "followup" ? (
            <FollowupFields value={s} set={set} />
          ) : (
            <div className="full stack">
              <Text title="Título da ocorrência" value={s.title} set={(title) => set({ ...s, title })} />
              <Field label="Detalhes" hint="A pendência impede a entrega da obra até a resolução.">
                <textarea
                  required
                  maxLength={1000}
                  value={s.detail}
                  onChange={(e) => set({ ...s, detail: e.target.value })}
                />
              </Field>
            </div>
          )}
        </>
      );
    }
    default:
      return null;
  }
}
function total(q: number, rate: number) {
  try {
    return brl(amount(q, rate));
  } catch {
    return "Confira a quantidade e o valor.";
  }
}
