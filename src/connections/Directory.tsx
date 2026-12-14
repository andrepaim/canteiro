import { ArrowRight, Check, ChevronDown, Link2, MessageCircle, Search, Unlink, UserRound, Users } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ModuleProps, Project } from "../domain/types.ts";
import { api, explain } from "../intelligence/fields.tsx";
import { Badge, Field, Modal } from "../ui/common.tsx";
import { type Chat, contactDetails, maxChats, people } from "./model.ts";
import "./connections.css";

type Result = { items: Chat[]; more: boolean; warning: string };
export const sampleChats: Chat[] = [
  { name: "Reforma · Equipe e cliente", kind: "group", id: "exemplo-obra@g.us" },
  { name: "Equipe de instalações", kind: "group", id: "exemplo-equipe@g.us" },
  { name: "Helena D.", kind: "dm", id: "exemplo-helena" },
  { name: "Rafael • Pedreiro", kind: "dm", id: "exemplo-rafael" },
  { name: "Lúcia Eletricista", kind: "dm", id: "exemplo-lucia" },
  { name: "Piso & Pedra", kind: "contact", id: "exemplo-loja" },
];
export const sampleAccount = { id: "exemplo-saldo", name: "Banco Exemplo · Conta da empresa" };
const kindName = { dm: "Conversa", group: "Grupo", contact: "Contato" };
export function Directory({
  demo,
  selected,
  onSelect,
  individual = false,
  unavailable,
  onCollapse,
}: {
  demo: boolean;
  selected?: string;
  onSelect: (c: Chat) => void;
  individual?: boolean;
  unavailable?: Map<string, string>;
  onCollapse?: () => void;
}) {
  const [query, search] = useState(""),
    [tab, choose] = useState("Todos"),
    [result, set] = useState<Result>(),
    [error, fail] = useState("");
  const [attempt, retry] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const focusSearch = !!onCollapse;
  useEffect(() => {
    if (focusSearch) input.current?.focus();
  }, [focusSearch]);
  const filter = individual ? "Contatos" : tab;
  // biome-ignore lint/correctness/useExhaustiveDependencies: retry a failed search without changing the query
  useEffect(() => {
    let active = true;
    set(undefined);
    fail("");
    const timer = setTimeout(
      () => {
        if (!active) return;
        if (demo) {
          set({
            items: sampleChats.filter((c) => c.name.toLowerCase().includes(query.trim().toLowerCase())),
            more: false,
            warning: "",
          });
          return;
        }
        api<Result>("directory", { query, filter })
          .then((data) => {
            if (active) set(data);
          })
          .catch((e) => {
            if (active) fail(explain(e));
          });
      },
      query ? 400 : 0,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, demo, attempt, filter]);
  const list = result?.items.filter((c) =>
    individual ? c.kind !== "group" : tab === "Todos" || (tab === "Grupos") === (c.kind === "group"),
  );
  return (
    <div className="dir-search">
      <div className="dir-input">
        <Search size={17} />
        <input
          type="search"
          ref={input}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.preventDefault();
            if (e.key === "Escape" && onCollapse) {
              e.preventDefault();
              onCollapse();
            }
          }}
          aria-label="Buscar no WhatsApp"
          placeholder={individual ? "Buscar nome ou telefone" : "Buscar grupo, nome ou telefone"}
          value={query}
          maxLength={100}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      {!individual && (
        <div className="tabs">
          {["Todos", "Grupos", "Contatos"].map((t) => (
            <button key={t} type="button" className={tab === t ? "active" : ""} onClick={() => choose(t)}>
              {t}
            </button>
          ))}
        </div>
      )}
      {error ? (
        <div role="alert" className="inline-error">
          {error}{" "}
          <button type="button" onClick={() => retry((n) => n + 1)}>
            Tentar novamente
          </button>
        </div>
      ) : !result ? (
        <small role="status">Buscando no arquivo local…</small>
      ) : (
        <>
          <div className="dir-list">
            {list?.map((c) => (
              <button
                key={c.id}
                type="button"
                className="dir-option"
                aria-pressed={selected === c.id}
                disabled={unavailable?.has(c.id)}
                onClick={() => onSelect(c)}
              >
                {c.kind === "group" ? <Users size={18} /> : <UserRound size={18} />}
                <span>
                  <b>{c.name}</b>
                  <small>
                    {kindName[c.kind]} · {contactDetails(c).phone || c.id}
                  </small>
                  {unavailable?.has(c.id) && <small>Já vinculado a {unavailable.get(c.id)}</small>}
                </span>
                {selected === c.id && <Check size={18} />}
              </button>
            ))}
            {!list?.length && <p className="muted">Nenhum resultado. Confira o filtro ou sincronize o WhatsApp.</p>}
          </div>
          <small>
            {result.warning ||
              (result.more
                ? "Mostrando 100 resultados. Refine a busca."
                : "Digite pelo menos dois caracteres para consultar também a agenda sincronizada.")}
          </small>
        </>
      )}
    </div>
  );
}
function useDirectoryOptions() {
  const [options, load] = useState<{ WhatsApp: boolean; demo: boolean }>(),
    [error, fail] = useState("");
  useEffect(() => {
    api<{ WhatsApp: boolean; demo: boolean }>("settings")
      .then(load)
      .catch((e) => fail(explain(e)));
  }, []);
  return { options, error };
}

function ContactSearch({
  p,
  onSelect,
  onCollapse,
}: {
  p: Project;
  onSelect: (c: Chat) => void;
  onCollapse: () => void;
}) {
  const { options, error } = useDirectoryOptions();
  if (error) return <small role="alert">{error}</small>;
  if (!options) return <small role="status">Verificando o WhatsApp…</small>;
  if (!options.demo && !options.WhatsApp)
    return <small>Ative o WhatsApp em Integrações. Você pode salvar agora e vincular o contato depois.</small>;
  const users = people(p);
  const unavailable = new Map(
    (p.connections?.chats ?? []).map((c) => [
      c.id,
      c.person === "project" ? p.name : (users.find((u) => u.id === c.person)?.name ?? "outro cadastro"),
    ]),
  );
  return (
    <Directory demo={options.demo} individual unavailable={unavailable} onSelect={onSelect} onCollapse={onCollapse} />
  );
}

export function ContactPicker({
  p,
  person,
  selected,
  pick,
}: {
  p: Project;
  person?: string;
  selected?: Chat;
  pick: (value?: Chat) => void;
}) {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const links = p.connections?.chats ?? [];
  const current = links.filter((c) => c.person === person);
  function collapse() {
    setOpen(false);
    toggle.current?.focus();
  }
  return (
    <div className="full dir-picker">
      {current.map((c) => (
        <small key={c.id}>
          WhatsApp vinculado · {c.name} · {c.id}
        </small>
      ))}
      {links.length >= maxChats ? (
        <small>Limite de {maxChats} vínculos de WhatsApp. Gerencie as conversas em Integrações.</small>
      ) : (
        <>
          <button
            type="button"
            ref={toggle}
            className="btn dir-action"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            <MessageCircle />
            {selected
              ? "Trocar contato do WhatsApp"
              : current.length
                ? "Adicionar outro WhatsApp"
                : "Vincular WhatsApp (opcional)"}
            <ChevronDown />
          </button>
          {open && (
            <ContactSearch
              p={p}
              onCollapse={collapse}
              onSelect={(c) => {
                pick(c);
                collapse();
              }}
            />
          )}
          {selected && (
            <>
              <div className="dir-choice">
                <Check size={17} />
                <span>
                  <b>{selected.name}</b>
                  <small>
                    {kindName[selected.kind]} · {contactDetails(selected).phone || selected.id}
                  </small>
                </span>
                <button
                  type="button"
                  className="btn small ghost"
                  onClick={() => {
                    pick();
                    collapse();
                  }}
                >
                  Remover seleção
                </button>
              </div>
              <small>
                {selected.kind === "contact"
                  ? "Sem conversa sincronizada. O vínculo identifica o contato nos grupos da obra."
                  : "Ao salvar, a conversa ficará disponível para revisão na Caixa de entrada. Nenhuma mensagem será enviada ou importada agora."}
              </small>
            </>
          )}
        </>
      )}
    </div>
  );
}

export function LinkDialog({
  p,
  send,
  go,
  close,
  initial,
  person,
}: {
  p: Project;
  send: ModuleProps["send"];
  go: ModuleProps["go"];
  close: () => void;
  initial?: Chat;
  person?: string;
}) {
  const [selected, pick] = useState<Chat | undefined>(initial),
    [to, assign] = useState(person ?? "project");
  const { options, error } = useDirectoryOptions();
  const linked = p.connections?.chats.find((c) => c.id === selected?.id);
  return (
    <Modal title="Vincular WhatsApp" close={close}>
      <div className="stack">
        <p className="muted">
          {p.name} · {options?.demo ? "Contatos de demonstração. " : ""}O vínculo identifica a origem das mensagens. Não
          envia convites nem dá acesso à obra.
        </p>
        {error && (
          <p role="alert" className="inline-error">
            {error}
          </p>
        )}
        {options &&
          (options.WhatsApp || options.demo ? (
            <>
              <Directory
                demo={options.demo}
                selected={selected?.id}
                individual={!!person && person !== "project" && !initial}
                onSelect={(c) => {
                  pick(c);
                  assign(
                    c.kind === "group"
                      ? "project"
                      : (person ?? p.connections?.chats.find((x) => x.id === c.id)?.person ?? "project"),
                  );
                }}
              />
              {selected && (
                <div className="dir-choice">
                  <b>{selected.name}</b> · {kindName[selected.kind]}
                  {linked && <Badge>Já vinculado</Badge>}
                </div>
              )}
              <Field label="Vincular a">
                <select value={to} disabled={selected?.kind === "group"} onChange={(e) => assign(e.target.value)}>
                  <option value="project">Obra · {p.name}</option>
                  {people(p).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} · {a.role}
                    </option>
                  ))}
                </select>
              </Field>
              {selected?.kind === "contact" && (
                <small>
                  Contato da agenda sem conversa local. Identifica o remetente em grupos pelo mesmo identificador. Para
                  importar mensagens privadas, sincronize e escolha uma conversa.
                </small>
              )}
              {selected?.kind === "group" && (
                <small>
                  Vincule os participantes individualmente para identificar o cliente, os profissionais e os
                  fornecedores nas mensagens do grupo.
                </small>
              )}
              <div className="dialog-actions">
                <button
                  className="btn primary"
                  disabled={!selected}
                  onClick={async () => {
                    if (
                      selected &&
                      (await send("connection.bind", {
                        id: selected.id,
                        kind: selected.kind,
                        name: selected.name,
                        person: to,
                      }))
                    )
                      close();
                  }}
                >
                  Salvar vínculo
                </button>
              </div>
            </>
          ) : (
            <button
              className="btn"
              onClick={() => {
                close();
                go("connections");
              }}
            >
              Configurar o WhatsApp <ArrowRight />
            </button>
          ))}
      </div>
    </Modal>
  );
}
export function PersonLink({ props, person }: { props: ModuleProps; person: string }) {
  const [show, open] = useState(false);
  const n = props.project.connections?.chats.filter((c) => c.person === person).length;
  return (
    <>
      <button type="button" className="btn small ghost dir-action" onClick={() => open(true)}>
        <MessageCircle />
        WhatsApp{n ? " · " + n : ""}
      </button>
      {show && (
        <LinkDialog p={props.project} send={props.send} go={props.go} person={person} close={() => open(false)} />
      )}
    </>
  );
}
export function Links({ props, enabled }: { props: ModuleProps; enabled: boolean }) {
  const { project: p, send, go } = props;
  const [dialog, open] = useState<{ initial?: Chat; person?: string }>();
  const links = p.connections?.chats ?? [];
  const users = people(p);
  return (
    <section className="card stack">
      <div className="row">
        <div>
          <h2>Grupos e contatos</h2>
          <p className="muted">Vínculos de {p.name}</p>
        </div>
        <button className="btn primary" disabled={!enabled} onClick={() => open({})}>
          <Link2 />
          Vincular conversa
        </button>
      </div>
      {links.length ? (
        <div>
          {links.map((c) => (
            <div key={c.id} className="row dir-link">
              <div>
                <h3>{c.name}</h3>
                <small>
                  {kindName[c.kind]} · {c.id}
                </small>
              </div>
              <div>
                <b>
                  {c.person === "project"
                    ? p.name
                    : (users.find((u) => u.id === c.person)?.name ?? "Confira o vínculo")}
                </b>
                <small>{users.find((u) => u.id === c.person)?.role ?? "Obra"}</small>
              </div>
              <div className="actions">
                <button
                  className="btn small"
                  disabled={!enabled}
                  onClick={() => open({ initial: c, person: c.person })}
                >
                  Editar
                </button>
                <button
                  className="btn small ghost"
                  aria-label={"Desvincular " + c.name}
                  title="Desvincular"
                  onClick={() => send("connection.remove", { id: c.id })}
                >
                  <Unlink />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="muted">
          Vincule um grupo à obra ou uma conversa ao cliente, a um profissional da equipe ou a um fornecedor cadastrado.
        </p>
      )}
      {links.length > 0 && (
        <button className="text-link" onClick={() => go("inbox")}>
          Revisar mensagens na caixa de entrada <ArrowRight size={16} />
        </button>
      )}
      {dialog && <LinkDialog p={p} send={send} go={go} {...dialog} close={() => open(undefined)} />}
    </section>
  );
}
