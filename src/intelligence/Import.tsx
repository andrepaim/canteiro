import { ArrowLeft, ArrowRight } from "lucide-react";
import { useEffect, useState } from "react";
import { Directory } from "../connections/Directory.tsx";
import { type Account, people } from "../connections/model.ts";
import { day, shift } from "../domain/common.ts";
import type { Suggestion } from "../domain/types.ts";
import { Badge, Field, Modal } from "../ui/common.tsx";
import { Analysis } from "./Analysis.tsx";
import { api, explain, type Props, Text } from "./fields.tsx";
import { describeSuggestion, examples, fromMessage, labels, manualStatement, probableProject } from "./intake.ts";
import { duplicate } from "./model.ts";
import type { Candidate } from "./schema.ts";
import { Triage } from "./Triage.tsx";

type Item = { id: string; candidate: Candidate; notice: string; selected: boolean; duplicate: boolean };
function AccountSelect({ account, choose }: { account: string; choose: (id: string) => void }) {
  const [accounts, load] = useState<Account[]>(),
    [error, fail] = useState("");
  useEffect(() => {
    let active = true;
    api<Account[]>("saldo/accounts")
      .then((list) => {
        if (active) load(list);
      })
      .catch((e) => {
        if (active) fail(explain(e));
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (error || (accounts && account !== "*" && !accounts.some((a) => a.id === account))) choose("");
  }, [accounts, account, choose, error]);
  return error ? (
    <p className="inline-error">{error}</p>
  ) : (
    <Field label="Conta do Saldo">
      <select required value={accounts ? account : ""} onChange={(e) => choose(e.target.value)}>
        <option value="">Escolha uma conta</option>
        {accounts?.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name} · {a.id.slice(-6)}
          </option>
        ))}
        <option value="*">Todas as contas</option>
      </select>
    </Field>
  );
}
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
  linked,
}: Props & { linked: boolean; close: () => void; onDone: () => void }) {
  const links = p.connections?.chats.filter((c) => c.kind !== "contact") ?? [];
  const bank = p.connections?.account;
  const [ids, check] = useState(() => links.map((c) => c.id));
  const [includeBank, include] = useState(!!bank);
  const [source, choose] = useState(
    linked
      ? "Vínculos"
      : options.WhatsApp
        ? "WhatsApp"
        : options.Saldo
          ? "Saldo"
          : options.demo
            ? "Exemplos"
            : "Conversa",
  );
  const [audio, transcribe] = useState(false);
  const [text, set] = useState("");
  const [author, rename] = useState("");
  const [date, changeDay] = useState(today);
  const [rows, preview] = useState<Item[]>();
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [from, start] = useState(shift(today, -6));
  const [to, end] = useState(today);

  const [chat, pick] = useState("");
  const [account, filter] = useState(bank?.id ?? "");
  const [fileId, select] = useState("");
  const [remote, allow] = useState(false);
  const [note, explainRead] = useState("");
  const sources = source === "Vínculos";
  const live = source === "WhatsApp" || source === "Saldo" || sources;
  const selectedLinks = links.filter((c) => ids.includes(c.id) && (options.demo || options.WhatsApp));
  const selectedBank = includeBank && bank && (options.Saldo || options.demo);
  const [statement, addStatement] = useState("");
  const manual = source === "Conversa" || source === "Campo";
  const count = rows?.filter((r) => r.selected).length;
  async function read(): Promise<Candidate[]> {
    if (source === "Exemplos") return examples(p, today);
    if (source === "Extrato") return manualStatement(p, text, today);
    if (live) {
      if (!options.demo && options.voice === undefined && (source === "WhatsApp" || (sources && selectedLinks.length)))
        throw Error("Reinicie o servidor do Canteiro para usar a nova importação de conversas.");
      if (from > to) throw Error("Confira o período selecionado.");
      if (sources && options.demo) {
        if (to < today) return [];
        const sample = examples(p, today);
        const peopleList = people(p);
        return [
          ...selectedLinks.map((c, i) => ({
            ...sample[i % 4],
            ref: "demo:" + c.id,
            author: peopleList.find((x) => x.id === c.person)?.name ?? c.name,
            context: c.name + " · Demonstração",
          })),
          ...(selectedBank ? sample.slice(-1) : []),
        ];
      }
      const result: Candidate[] = [],
        notes: string[] = [];
      const readOne = async (name: string, kind: "Saldo" | "WhatsApp", id: string) => {
        const r = await api<Reading>("read", {
          projectId: p.id,
          source: kind,
          from,
          to,
          ...(kind === "WhatsApp" ? { chat: id, audio } : { account: id === "*" ? undefined : id }),
        });
        result.push(...r.items);
        if (result.length > 100) throw Error("Mais de 100 registros. Reduza o período ou selecione menos fontes.");
        notes.push(
          name +
            " · " +
            r.items.length +
            (r.items.length === 1 ? " registro" : " registros") +
            " · " +
            (Number.isNaN(Date.parse(r.syncedAt))
              ? r.syncedAt
              : "Sincronizado em " + new Date(r.syncedAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })) +
            (r.skipped ? " · " + r.skipped + " fora dos critérios" : ""),
        );
      };
      if (sources) {
        for (const c of selectedLinks) await readOne(c.name, "WhatsApp", c.id);
        if (selectedBank && bank) await readOne(bank.name, "Saldo", bank.id);
      } else if (source === "WhatsApp") await readOne(source, "WhatsApp", chat);
      else await readOne("Saldo", "Saldo", account);
      explainRead(notes.join(" / "));
      return result;
    }
    if (source === "Campo" && remote) {
      const data = await api<{ evidence: string; proposal: Suggestion }>("model", {
        projectId: p.id,
        text: text.trim() || "Interpretar o anexo",
        mode: "field",
        day: date,
        fileId:
          options.voice && p.files.some((f) => f.id === fileId && f.mime.startsWith("audio/"))
            ? undefined
            : fileId || undefined,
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
    const messages = await Promise.all(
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
    return source === "Conversa" && statement.trim()
      ? [...messages, ...manualStatement(p, statement, today)]
      : messages;
  }
  async function inspect() {
    wait(true);
    fail("");
    explainRead("");
    try {
      const items = await read();
      if (!items.length) throw Error("Nenhum registro encontrado. Confira a sincronização e o período.");
      if (items.length > 100) throw Error("Selecione até 100 registros por vez.");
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
            Destino • <strong>{p.name}</strong>. Confira a seleção antes de salvar.
          </p>
          {note && <small>{note}</small>}
          {rows.some((r) => r.candidate.origin === "WhatsApp") ? (
            <Triage
              rows={rows}
              project={p}
              options={options}
              send={send}
              back={() => preview(undefined)}
              done={onDone}
            />
          ) : (
            <>
              <div className="actions">
                <button
                  type="button"
                  className="btn small"
                  onClick={() => preview(rows.map((r) => ({ ...r, selected: !r.duplicate })))}
                >
                  Selecionar disponíveis
                </button>
                <button
                  type="button"
                  className="btn small ghost"
                  onClick={() => preview(rows.map((r) => ({ ...r, selected: false })))}
                >
                  Limpar seleção
                </button>
              </div>
              <div className="ai-preview">
                {rows.map(({ id, candidate: c, notice, duplicate, selected }, i) => (
                  <label key={id} className="ai-check">
                    <input
                      type="checkbox"
                      checked={selected}
                      disabled={duplicate || busy}
                      onChange={() =>
                        preview(rows.map((row, j) => (i === j ? { ...row, selected: !row.selected } : row)))
                      }
                    />
                    <span>
                      <strong>
                        {labels[c.suggestion.kind]} · {describeSuggestion(p, c.suggestion)}
                      </strong>
                      <small>
                        {c.author} · {day(c.day)} · {c.text}
                      </small>
                      {c.context && <small>{c.context}</small>}
                      <Badge tone={duplicate ? "neutral" : selected ? "info" : "warn"}>{notice}</Badge>
                    </span>
                  </label>
                ))}
              </div>
              {options.model && (
                <Analysis
                  project={p}
                  items={rows.filter((r) => r.selected).map((r) => r.candidate)}
                  onResult={(items) =>
                    preview(
                      rows.map((r) => ({
                        ...r,
                        candidate: r.selected
                          ? (items.find((c) => c.ref === r.candidate.ref) ?? r.candidate)
                          : r.candidate,
                      })),
                    )
                  }
                />
              )}
              <div className="row">
                <button type="button" className="btn ghost" disabled={busy} onClick={() => preview(undefined)}>
                  <ArrowLeft />
                  Voltar
                </button>
                <button type="button" className="btn primary" disabled={!count || busy} onClick={submit}>
                  Importar seleção ({count})
                </button>
              </div>
            </>
          )}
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
                addStatement("");
                fail("");
                select("");
                allow(false);
              }}
            >
              {(links.length > 0 || bank || linked) && <option value="Vínculos">Fontes vinculadas à obra</option>}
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
                  required={
                    !remote ||
                    !fileId ||
                    (options.voice && p.files.some((f) => f.id === fileId && f.mime.startsWith("audio/")))
                  }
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
                      <select
                        value={fileId}
                        onChange={(e) => {
                          select(e.target.value);
                          allow(false);
                        }}
                      >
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
                  {options.voice && p.files.some((f) => f.id === fileId && f.mime.startsWith("audio/")) ? (
                    <>
                      <button
                        type="button"
                        className="btn"
                        disabled={busy}
                        onClick={async () => {
                          wait(true);
                          fail("");
                          allow(false);
                          try {
                            const { transcript } = await api<{ transcript: string }>("transcribe", {
                              projectId: p.id,
                              fileId,
                            });
                            if ((text + " " + transcript).trim().length > 4000)
                              throw Error("O relato e a transcrição excedem 4.000 caracteres.");
                            set((text + " " + transcript).trim());
                          } catch (e) {
                            fail(explain(e));
                          } finally {
                            wait(false);
                          }
                        }}
                      >
                        Transcrever neste computador
                      </button>
                      {options.model && (
                        <label className="ai-check">
                          <input type="checkbox" checked={remote} onChange={(e) => allow(e.target.checked)} />
                          Autorizo enviar somente o relato e o contexto de tarefas, materiais, equipe e cotações à
                          OpenAI. A gravação permanece local.
                        </label>
                      )}
                    </>
                  ) : options.model &&
                    options.usingPlan &&
                    p.files.some((f) => f.id === fileId && f.mime.startsWith("audio/")) ? (
                    <small>
                      O plano ChatGPT não transcreve áudio. Digite o relato para manter a gravação como evidência local.
                    </small>
                  ) : (
                    options.model && (
                      <label className="ai-check">
                        <input type="checkbox" checked={remote} onChange={(e) => allow(e.target.checked)} />
                        Autorizo enviar relato, anexo, até 100 tarefas e materiais, 80 profissionais e cotações à OpenAI
                        para análise. A consulta usa o plano ou os créditos da conta conectada.
                      </label>
                    )
                  )}
                </>
              )}
            </>
          )}
          {source === "Conversa" && (
            <details>
              <summary>Comparar com extrato do Saldo</summary>
              <Field
                label="Movimentos do Saldo"
                hint="Uma linha por movimento efetivado. Use o ID original do extrato."
              >
                <textarea
                  placeholder="ID;AAAA-MM-DD;valor;contraparte;descrição"
                  value={statement}
                  onChange={(e) => addStatement(e.target.value)}
                />
              </Field>
            </details>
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
              {sources ? (
                <div className="stack">
                  {options.demo && <Badge tone="info">Simulação · registros fictícios de hoje</Badge>}
                  {links.map((c) => (
                    <label className="ai-check" key={c.id}>
                      <input
                        type="checkbox"
                        disabled={!options.demo && !options.WhatsApp}
                        checked={selectedLinks.includes(c)}
                        onChange={(e) => check(e.target.checked ? [...ids, c.id] : ids.filter((id) => id !== c.id))}
                      />
                      {c.name} · WhatsApp
                    </label>
                  ))}
                  {bank && (
                    <label className="ai-check">
                      <input
                        type="checkbox"
                        checked={!!selectedBank}
                        disabled={!options.Saldo && !options.demo}
                        onChange={(e) => include(e.target.checked)}
                      />
                      {bank.name} · Saldo
                    </label>
                  )}
                  {!selectedLinks.length && !selectedBank && (
                    <p>Selecione uma fonte ativa. Contatos sem conversa só identificam participantes de grupos.</p>
                  )}
                  <button type="button" className="text-link" onClick={() => go("connections")}>
                    Gerenciar vínculos
                  </button>
                </div>
              ) : source === "WhatsApp" ? (
                <Directory
                  demo={false}
                  selected={chat}
                  onSelect={(c) => {
                    fail(c.kind === "contact" ? "Selecione uma conversa sincronizada." : "");
                    pick(c.kind === "contact" ? "" : c.id);
                  }}
                />
              ) : (
                <AccountSelect account={account} choose={filter} />
              )}
              {!options.demo &&
                (source === "WhatsApp" || (sources && selectedLinks.length > 0)) &&
                (options.voice ? (
                  <label className="ai-check">
                    <input
                      type="checkbox"
                      checked={audio}
                      disabled={busy}
                      onChange={(e) => transcribe(e.target.checked)}
                    />
                    <span>
                      Transcrever áudios neste computador
                      <small>
                        {" "}
                        · Baixa temporariamente até 30 áudios por conversa. O Whisper processa em português. Pode levar
                        alguns minutos.
                      </small>
                    </span>
                  </label>
                ) : (
                  <small>
                    Para transcrever áudios localmente, execute <code>npm run setup:voice</code> no servidor e
                    recarregue.
                  </small>
                ))}
              <small>
                Somente leitura do arquivo local. Até 31 dias e 100 registros.{" "}
                {sources
                  ? "Mensagens, legendas e movimentos efetivados em reais."
                  : source === "WhatsApp"
                    ? "Mensagens e legendas."
                    : "Somente movimentos efetivados em reais."}
              </small>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="row">
            <small>Nenhum envio de mensagens ou transação bancária.</small>
            <button
              className="btn primary"
              type="submit"
              disabled={
                busy ||
                (source === "WhatsApp" && !chat) ||
                (source === "Saldo" && !account) ||
                (sources && !selectedLinks.length && !selectedBank)
              }
            >
              {busy ? "Lendo…" : "Ver prévia"} <ArrowRight />
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
