import { useState } from "react";
import { dayIn, jobTimeZone } from "../../vendor/work-ledger/src/core/days.ts";
import { pendingFiles } from "../automation/model.ts";
import { day } from "../domain/common.ts";
import type { Portal } from "../domain/portal.ts";
import type { ModuleProps, Page } from "../domain/types.ts";
import { inventory } from "../planning/resources.ts";
import { Field } from "../ui/common.tsx";
import { weekly } from "./insights.ts";
import { openFollowups } from "./model.ts";

const dateTime = (s: string) =>
  Number.isFinite(Date.parse(s))
    ? new Date(s).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" })
    : s;
export function Briefing({ project: p, go, today }: ModuleProps) {
  const marker = "canteiro:resumo:" + p.id;
  const [seen, mark] = useState(() => {
    try {
      return localStorage.getItem(marker) ?? "";
    } catch {
      return "";
    }
  });
  const recent = p.inbox.entries.filter(
    (e) =>
      e.status === "Confirmada" && e.decided && (!seen ? dayIn(e.decided, jobTimeZone) >= today : e.decided > seen),
  );
  const queue = p.automation?.queue ?? [];
  const deposits = [...queue, ...p.inbox.entries.filter((e) => e.status === "Pendente")].filter(
    (e) => e.suggestion.kind === "payment" && !e.suggestion.targetId && e.suggestion.direction === "in",
  );
  const overdue = p.planning.materials.filter((m) => m.order && m.order.expected < today && inventory(m).remaining > 0);
  const followups = openFollowups(p).filter((f) => !f.due || f.due <= today);
  const quotes = p.planning.materials.flatMap((m) => (m.order ? [] : m.quotes.filter((q) => q.unitCost === null)));
  const files = pendingFiles(p).length;
  const rows: [Page, number, string][] = [
    ["inbox", queue.length, "novos registros das fontes"],
    ["inbox", recent.length, "confirmações recentes"],
    ["documents", files, "anexos para revisar"],
    ["materials", overdue.length, "entregas atrasadas"],
    ["inbox", deposits.length, "entradas sem vínculo sugerido"],
    ["materials", quotes.length, "cotações sem resposta"],
    ["inbox", followups.length, "providências vencidas, para hoje ou sem data"],
    ["changes", p.finance.changes.filter((c) => c.status === "Aguardando").length, "alterações aguardando decisão"],
  ];
  const pending = rows.filter(([, n]) => n);
  return (
    <details className="card">
      <summary>
        Resumo do dia · {day(today)} ·{" "}
        {pending.length ? pending.length + " temas para conferir" : "sem novidades na triagem"}
      </summary>
      <div className="stack">
        <small>
          Confirmações {seen ? "desde " + dateTime(seen) : "de hoje"} e pendências atuais. Horários de São Paulo.
        </small>
        <div className="actions">
          {pending.map(([page, n, label]) => (
            <button key={label} type="button" className="btn small" onClick={() => go(page)}>
              {n} {label}
            </button>
          ))}
        </div>
        {recent.slice(0, 4).map((e) => (
          <p key={e.id}>
            {e.origin} · {"title" in e.suggestion ? e.suggestion.title : e.text.slice(0, 160)}
          </p>
        ))}
        {followups.slice(0, 4).map((f) => (
          <p key={f.id}>
            {f.title} · {f.owner || "Sem responsável"} · {day(f.due)}
          </p>
        ))}
        <small>
          {p.automation?.lastRead
            ? "Última busca · " + dateTime(p.automation.lastRead)
            : "Ainda não houve busca automática."}{" "}
          {p.automation?.lastError}
        </small>
        {p.automation?.sources?.map((s, i) => (
          <small key={s.name + String(i)}>
            {s.name} · {dateTime(s.syncedAt)} · {s.rows} registros
          </small>
        ))}
        <div className="actions">
          <button type="button" className="btn small" onClick={() => go("assistant")}>
            Consultar evidências
          </button>
          <button
            type="button"
            className="text-link"
            onClick={() => {
              const now = new Date().toISOString();
              mark(now);
              try {
                localStorage.setItem(marker, now);
              } catch {
                /* Can still mark the session. */
              }
            }}
          >
            Marcar resumo como lido neste dispositivo
          </button>
        </div>
      </div>
    </details>
  );
}

export function WeeklyDraft({ report, today, expanded }: { report: Portal; today: string; expanded?: boolean }) {
  const [text, edit] = useState(() => weekly(report, today));
  const [status, notify] = useState("");
  return (
    <details className="card no-print" open={expanded}>
      <summary>Mensagem semanal para o WhatsApp</summary>
      <div className="stack">
        <p>
          Rascunho preparado com o conteúdo visível ao cliente. Confira o texto antes de compartilhar. Nenhum anexo ou
          link será enviado.
        </p>
        <Field label="Mensagem para o cliente">
          <textarea
            rows={9}
            value={text}
            onChange={(e) => {
              edit(e.target.value);
              notify("");
            }}
          />
        </Field>
        <div className="actions">
          <button
            type="button"
            className="btn primary"
            disabled={!text.trim()}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(text);
                notify("Mensagem copiada.");
              } catch {
                notify("Selecione e copie a mensagem manualmente.");
              }
            }}
          >
            Copiar mensagem
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              edit(weekly(report, today));
              notify("");
            }}
          >
            Restaurar resumo
          </button>
        </div>
        <small role="status">{status}</small>
      </div>
    </details>
  );
}
