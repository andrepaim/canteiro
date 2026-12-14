import { ArrowLeft, ArrowRight } from "lucide-react";
import { useState } from "react";
import { day, shift } from "../domain/common.ts";
import type { Suggestion } from "../domain/types.ts";
import { Badge, Field, Modal } from "../ui/common.tsx";
import { api, explain, type Props, Text } from "./fields.tsx";
import { describeSuggestion, examples, fromMessage, labels, manualStatement, probableProject } from "./intake.ts";
import { duplicate } from "./model.ts";
import type { Candidate } from "./schema.ts";

type Item = { id: string; candidate: Candidate; notice: string; selected: boolean; duplicate: boolean };
type Chat = { id: string; name: string };
type Reading = { items: Candidate[]; skipped: number; syncedAt: string };

async function manualRef(...parts: string[]) {
  const bytes = new TextEncoder().encode(JSON.stringify(parts));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return `manual:${Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, "0")).join("")}`;
}

export function Import({
  project: p,
  today,
  options,
  workspace,
  send,
  go,
  close,
  onDone,
}: Props & { close: () => void; onDone: () => void }) {
  const [source, choose] = useState("Exemplos");
  const [text, set] = useState("");
  const [author, rename] = useState("");
  const [date, changeDay] = useState(today);
  const [rows, preview] = useState<Item[]>();
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [from, start] = useState(shift(today, -6));
  const [to, end] = useState(today);
  const [list, setList] = useState<Chat[]>();
  const [chat, pick] = useState("");
  const [account, filter] = useState("");
  const [fileId, select] = useState("");
  const [remote, allow] = useState(false);
  const [note, explainRead] = useState("");
  const live = source === "WhatsApp" || source === "Saldo";
  const manual = source === "Conversa" || source === "Campo";
  const count = rows?.filter((r) => r.selected).length;
  async function load() {
    wait(true);
    fail("");
    try {
      setList(await api<Chat[]>("chats", {}));
    } catch (e) {
      fail(explain(e));
    } finally {
      wait(false);
    }
  }
  async function read(): Promise<Candidate[]> {
    if (source === "Exemplos") return examples(p, today);
    if (source === "Extrato") return manualStatement(p, text, today);
    if (live) {
      const result = await api<Reading>("read", {
        projectId: p.id,
        source,
        from,
        to,
        chat: chat || undefined,
        account: account || undefined,
      });
      explainRead(`Sincronização • ${result.syncedAt} · ${result.skipped} registros fora dos critérios.`);
      return result.items;
    }
    if (source === "Campo" && remote) {
      const data = await api<{ evidence: string; proposal: Suggestion }>("model", {
        projectId: p.id,
        text: text.trim() || "Interpretar o anexo",
        mode: "field",
        day: date,
        fileId: fileId || undefined,
        consent: true,
      });
      return [
        {
          origin: "OpenAI",
          author,
          ref: await manualRef(date, author, text, fileId),
          day: date,
          fileId: fileId || undefined,
          text: text.trim() || "Análise do arquivo selecionado",
          context: `Leitura da OpenAI · ${data.evidence}`,
          suggestion: data.proposal,
        },
      ];
    }
    const lines =
      source === "Campo"
        ? [text.trim()]
        : text
            .trim()
            .split(/\r?\n/)
            .map((s) => s.trim())
            .filter(Boolean);
    if (lines.length > 100) throw Error("Cole até 100 mensagens por vez.");
    return Promise.all(
      lines.map(async (line) =>
        fromMessage(p, {
          origin: source === "Campo" ? "Campo" : "WhatsApp",
          ref: await manualRef(date, author.trim(), line, fileId),
          day: date,
          author,
          text: line,
          fileId: fileId || undefined,
        }),
      ),
    );
  }
  async function inspect() {
    wait(true);
    fail("");
    explainRead("");
    try {
      const items = await read();
      if (!items.length || items.length > 100) throw Error("Selecione de 1 a 100 registros para importar.");
      const seen = new Set<string>();
      preview(
        items.map((candidate) => {
          const probable = probableProject(workspace, candidate);
          const elsewhere =
            candidate.suggestion.kind === "payment" &&
            workspace.projects.some((job) =>
              job.inbox.entries.some(
                (e) =>
                  e.suggestion.kind === "payment" && e.suggestion.sourceId === candidate.ref && e.status !== "Recusada",
              ),
            );
          const repeated = duplicate(p, candidate) || elsewhere || seen.has(candidate.ref);
          seen.add(candidate.ref);
          const wrong = probable && probable.id !== p.id;
          const notice = repeated
            ? "Já importado"
            : wrong
              ? `Possível obra • ${probable.name}`
              : probable
                ? "Coincide com esta obra"
                : "Confira a obra";
          return { id: crypto.randomUUID(), candidate, notice, selected: !repeated && !wrong, duplicate: repeated };
        }),
      );
    } catch (e) {
      fail(explain(e));
    } finally {
      wait(false);
    }
  }
  async function submit() {
    wait(true);
    if (await send("ai.import", { items: rows?.filter((r) => r.selected).map((r) => r.candidate) })) onDone();
    wait(false);
  }
  return (
    <Modal title={rows ? "Prévia da importação" : "Importar registros"} close={close}>
      {rows ? (
        <div className="stack">
          <p>
            Destino • <strong>{p.name}</strong>. Cada registro entrará na fila para revisão.
          </p>
          {note && <small>{note}</small>}
          <div className="ai-preview">
            {rows.map(({ id, candidate: c, notice, duplicate, selected }, i) => (
              <label key={id} className="ai-check">
                <input
                  type="checkbox"
                  checked={selected}
                  disabled={duplicate || busy}
                  onChange={() => preview(rows.map((row, j) => (i === j ? { ...row, selected: !row.selected } : row)))}
                />
                <span>
                  <strong>
                    {labels[c.suggestion.kind]} · {describeSuggestion(p, c.suggestion)}
                  </strong>
                  <small>
                    {c.author} · {day(c.day)} · {c.text.slice(0, 200)}
                  </small>
                  <Badge tone={duplicate ? "neutral" : selected ? "info" : "warn"}>{notice}</Badge>
                </span>
              </label>
            ))}
          </div>
          <div className="row">
            <button type="button" className="btn ghost" disabled={busy} onClick={() => preview(undefined)}>
              <ArrowLeft />
              Voltar
            </button>
            <button type="button" className="btn primary" disabled={!count || busy} onClick={submit}>
              Importar seleção ({count})
            </button>
          </div>
        </div>
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void inspect();
          }}
        >
          <Field label="Origem">
            <select
              value={source}
              disabled={busy}
              onChange={(e) => {
                choose(e.target.value);
                set("");
                fail("");
                select("");
                allow(false);
              }}
            >
              <option>Exemplos</option>
              <option value="Conversa">WhatsApp • colar mensagens</option>
              <option value="Extrato">Saldo • colar extrato</option>
              <option value="Campo">Campo • relato ou anexo</option>
              {options.WhatsApp && <option value="WhatsApp">WhatsApp • ler com wacli</option>}
              {options.Saldo && <option value="Saldo">Saldo • ler movimentos</option>}
            </select>
          </Field>
          {source === "Exemplos" && (
            <p>
              Experimente com mensagens e um PIX fictícios. A confirmação individual aplica mudanças reais nesta obra.
              Para testar sem afetar seus dados, use a demonstração.
            </p>
          )}
          {source === "Extrato" && (
            <Field
              label="Extrato em reais"
              hint="Uma linha por movimento. Use o ID original do Saldo para evitar duplicatas. Saídas levam sinal negativo."
            >
              <textarea
                required
                rows={6}
                maxLength={50000}
                placeholder={`ID;AAAA-MM-DD;valor;contraparte;descrição\nabc123;${today};-120,50;Loja;Tinta`}
                value={text}
                onChange={(e) => set(e.target.value)}
              />
            </Field>
          )}
          {manual && (
            <>
              <div className="form-grid">
                <Text title={source === "Campo" ? "Responsável" : "Remetente ou grupo"} value={author} set={rename} />
                <Field label="Data">
                  <input type="date" required max={today} value={date} onChange={(e) => changeDay(e.target.value)} />
                </Field>
              </div>
              <Field label={source === "Campo" ? "Relato" : "Mensagens, uma por linha"}>
                <textarea
                  required={!remote || !fileId}
                  maxLength={source === "Campo" ? 4000 : 50000}
                  rows={5}
                  placeholder="Precisamos comprar 12 sacos de argamassa a R$ 32,90."
                  value={text}
                  onChange={(e) => set(e.target.value)}
                />
              </Field>
              {source === "Campo" && (
                <>
                  {p.files.length ? (
                    <Field
                      label="Evidência opcional"
                      hint="No modo local, o arquivo é anexado sem análise do conteúdo."
                    >
                      <select value={fileId} onChange={(e) => select(e.target.value)}>
                        <option value="">Sem anexo</option>
                        {p.files.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name}
                          </option>
                        ))}
                      </select>
                    </Field>
                  ) : (
                    <div>
                      <button type="button" className="btn small" onClick={() => go("documents")}>
                        Adicionar arquivo em Arquivos
                      </button>
                    </div>
                  )}
                  {options.model && (
                    <label className="ai-check">
                      <input type="checkbox" checked={remote} onChange={(e) => allow(e.target.checked)} />
                      Autorizo enviar relato, anexo, até 100 tarefas e materiais à OpenAI para análise. Pode haver
                      cobrança.
                    </label>
                  )}
                </>
              )}
            </>
          )}
          {live && (
            <>
              <div className="form-grid">
                <Field label="Início">
                  <input type="date" required max={today} value={from} onChange={(e) => start(e.target.value)} />
                </Field>
                <Field label="Fim">
                  <input type="date" required max={today} value={to} onChange={(e) => end(e.target.value)} />
                </Field>
              </div>
              {source === "WhatsApp" ? (
                list ? (
                  <Field label="Conversa">
                    <select value={chat} required onChange={(e) => pick(e.target.value)}>
                      <option value="">Escolha uma conversa</option>
                      {list.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                ) : (
                  <button type="button" className="btn" disabled={busy} onClick={load}>
                    Listar conversas locais
                  </button>
                )
              ) : (
                <Field label="ID da conta no Saldo" hint="Em branco consulta todas as contas.">
                  <input value={account} maxLength={180} onChange={(e) => filter(e.target.value)} />
                </Field>
              )}
              <small>
                Somente leitura do arquivo local. Até 31 dias e 100 registros.{" "}
                {source === "WhatsApp" ? "Apenas texto e legendas." : "Somente movimentos efetivados em reais."}
              </small>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="row">
            <small>Nenhum envio de mensagens ou transação bancária.</small>
            <button className="btn primary" type="submit" disabled={busy || (source === "WhatsApp" && !chat)}>
              {busy ? "Lendo…" : "Ver prévia"} <ArrowRight />
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
