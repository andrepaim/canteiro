import {
  BookOpen,
  Building2,
  CalendarDays,
  ChartNoAxesGantt,
  ChartPie,
  ChevronRight,
  ClipboardCheck,
  FileText,
  FolderClosed,
  History,
  Inbox,
  LayoutDashboard,
  LogOut,
  type LucideIcon,
  Menu,
  Package,
  Plug,
  Plus,
  RefreshCw,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { AutomationDefaults, Queue, Related } from "../automation/Rules.tsx";
import { shift } from "../domain/common.ts";
import type { ModuleProps, Page, Project, Send } from "../domain/types.ts";
import { pending } from "../intelligence/model.ts";
import { HttpError, message, request, type State } from "./api.ts";
import { Field, Modal } from "./common.tsx";
import { Dashboard, Portfolio, Settings } from "./Overview.tsx";

const Operator = lazy(() => import("../operator/Operator.tsx").then((m) => ({ default: m.Operator })));
const Contracts = lazy(() => import("../operator/Contracts.tsx").then((m) => ({ default: m.Contracts })));
const Connections = lazy(() => import("../connections/Connections.tsx").then((m) => ({ default: m.Connections })));
const Plan = lazy(() => import("../planning/View.tsx").then((m) => ({ default: m.View })));
const Finance = lazy(() => import("../finance/View.tsx").then((m) => ({ default: m.View })));
const Intelligence = lazy(() => import("../intelligence/View.tsx").then((m) => ({ default: m.View })));
const Site = lazy(() => import("../site/View.tsx").then((m) => ({ default: m.View })));

const menu: Record<Page, [string, LucideIcon]> = {
  portfolio: ["Minhas obras", Building2],
  summary: ["Visão geral", LayoutDashboard],
  plan: ["Plano da obra", ChartNoAxesGantt],
  schedule: ["Cronograma", CalendarDays],
  team: ["Equipe", Users],
  materials: ["Materiais", Package],
  budget: ["Orçamento", ChartPie],
  finance: ["Financeiro", Wallet],
  changes: ["Alterações", SlidersHorizontal],
  diary: ["Diário de obra", BookOpen],
  handover: ["Entrega e garantias", ClipboardCheck],
  inbox: ["Caixa de entrada", Inbox],
  assistant: ["Assistente", Sparkles],
  reports: ["Área do cliente", FileText],
  history: ["Histórico", History],
  documents: ["Arquivos", FolderClosed],
  connections: ["Integrações", Plug],
  settings: ["Configurações", Settings2],
};
const sections: [string, Page[]][] = [
  ["", ["portfolio", "summary", "inbox", "connections"]],
  ["Planejamento", ["plan", "schedule", "team", "materials"]],
  ["Comercial", ["budget", "finance", "changes"]],
  ["Acompanhamento", ["diary", "documents", "reports", "handover"]],
  ["Empresa", ["history", "settings"]],
];
export function Brand() {
  return (
    <div className="brand">
      <img src="/marca.svg" alt="" width="35" height="35" />
      Canteiro
    </div>
  );
}
function Editor({ p, close, send, today }: { p?: Project; close: () => void; send: Send; today: string }) {
  return (
    <Modal title={p ? "Editar obra" : "Nova obra"} close={close}>
      <form
        className="form-grid"
        onSubmit={async (e) => {
          e.preventDefault();
          const data = Object.fromEntries(new FormData(e.currentTarget));
          if (await send(p ? "project.edit" : "project.new", data)) close();
        }}
      >
        <Field label="Nome da obra">
          <input required name="name" maxLength={180} defaultValue={p?.name} placeholder="Reforma da cozinha" />
        </Field>
        <Field label="Cliente">
          <input required name="client" maxLength={180} defaultValue={p?.client} />
        </Field>
        <Field label="Endereço">
          <input name="address" maxLength={350} defaultValue={p?.address} />
        </Field>
        <Field label="Situação">
          {p?.status === "Entregue" ? (
            <>
              <input type="hidden" name="status" value="Em andamento" />
              Entregue
            </>
          ) : (
            <select name="status" defaultValue={p?.status}>
              <option>Orçamento</option>
              <option>Em andamento</option>
              <option>Pausada</option>
            </select>
          )}
        </Field>
        <Field label="Início">
          <input required type="date" name="start" defaultValue={p?.start ?? today} />
        </Field>
        <Field label="Término previsto">
          <input required type="date" name="end" defaultValue={p?.end ?? shift(today, 60)} />
        </Field>
        <div className="full">
          <Field
            label="Descrição da reforma"
            hint="O assistente pode usar esta descrição para montar o primeiro plano."
          >
            <textarea
              name="description"
              maxLength={4000}
              defaultValue={p?.description}
              placeholder="Ambientes, medidas, serviços e acabamentos…"
            />
          </Field>
        </div>
        {p && (
          <small className="full">
            Mudar o cliente revoga o link de acesso. Mudanças de nome, cliente, endereço ou datas exigem republicar
            propostas em análise.
          </small>
        )}
        <div className="full dialog-actions">
          <button className="btn primary">{p ? "Salvar alterações" : "Criar obra"}</button>
        </div>
      </form>
    </Modal>
  );
}
export function Owner({
  state,
  set,
  exit,
  hash,
}: {
  state: State;
  set: (s: State) => void;
  exit: () => void;
  hash: string;
}) {
  const { workspace: w, today, demo } = state;
  const [, id, tab, detail] = hash.split("/");
  const p = w.projects.find((o) => o.id === id) ?? w.projects[0];
  const page: Page =
    tab && Object.hasOwn(menu, tab) && (p || tab === "settings" || tab === "connections")
      ? (tab as Page)
      : p
        ? "summary"
        : "portfolio";
  const [edit, editing] = useState<string>(),
    [drawer, open] = useState(false),
    [error, fail] = useState(""),
    [saved, notify] = useState("");
  const busy = useRef(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  function showDrawer(button: HTMLButtonElement) {
    opener.current = button;
    open(true);
  }
  useEffect(() => {
    if (!drawer) return;
    const trigger = opener.current;
    closeButton.current?.focus();
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && !document.querySelector("dialog[open]")) open(false);
    };
    window.addEventListener("keydown", handleEscape);
    return () => {
      window.removeEventListener("keydown", handleEscape);
      trigger?.focus({ preventScroll: true });
    };
  }, [drawer]);
  // This in-memory thread spans navigation within one job. Never retain it
  // on project switches, logout or reload. Sharing context requires consent.
  const [thread, setThread] = useState<{ projectId?: string; questions: string[] }>({
    projectId: p?.id,
    questions: [],
  });
  useEffect(() => setThread({ projectId: p?.id, questions: [] }), [p?.id]);
  function remember(text: string) {
    setThread((current) =>
      current.projectId !== p?.id
        ? current
        : {
            projectId: p?.id,
            questions: [text, ...current.questions.filter((q) => q !== text)].slice(0, 5),
          },
    );
  }
  const count = p ? pending(p) : 0;
  useEffect(() => {
    document.title = [menu[page][0], p?.name, "Canteiro"].filter(Boolean).join(" · ");
    open(false);
    fail("");
    editing(undefined);
  }, [page, p?.name]);
  useEffect(() => {
    if (saved) {
      const timer = setTimeout(() => notify(""), 2400);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [saved]);
  const go = (next: Page, projectId = p?.id ?? "") => {
    open(false);
    location.hash = "obra/" + projectId + "/" + next;
  };
  async function refresh() {
    fail("");
    set(await request<State>("workspace"));
  }
  async function handle(e: unknown) {
    if (e instanceof HttpError && e.status === 401) {
      exit();
      return;
    }
    if (e instanceof HttpError && e.status === 409) await refresh().catch(() => {});
    fail(message(e));
    window.dispatchEvent(new CustomEvent("saveerror", { detail: message(e) }));
  }
  const send: Send = async (type, data = {}) => {
    if (busy.current) return false;
    busy.current = true;
    fail("");
    try {
      const created = type === "project.new";
      const result = await request<State & { selected: string }>("command", {
        key: crypto.randomUUID(),
        revision: w.revision,
        projectId: created ? "" : (p?.id ?? ""),
        type,
        data,
      });
      set(result);
      if (created) go("summary", result.selected);
      notify("Alterações salvas");
      return true;
    } catch (e) {
      await handle(e);
      return false;
    } finally {
      busy.current = false;
    }
  };
  async function upload(file: File) {
    if (busy.current) return;
    busy.current = true;
    fail("");
    try {
      const form = new FormData();
      form.set("file", file);
      const r = await request<State & { id: string }>("files/" + p.id + "?revision=" + w.revision, form);
      set(r);
      return r.id;
    } catch (e) {
      await handle(e);
      return undefined;
    } finally {
      busy.current = false;
    }
  }
  const props: ModuleProps = { workspace: w, project: p, page, send, today, go };
  function button(target: Page, short?: string) {
    if (!p && !["portfolio", "settings", "connections"].includes(target)) return null;
    const [label, Icon] = menu[target];
    return (
      <button key={target} aria-current={page === target ? "page" : undefined} onClick={() => go(target)}>
        <Icon size={18} />
        {short ?? label}
        {target === "inbox" && count > 0 && <b>{count}</b>}
      </button>
    );
  }
  function content() {
    if (page === "settings" || page === "connections")
      return (
        <div className="stack">
          <div className="tabs">
            <button className={page === "settings" ? "active" : ""} onClick={() => go("settings")}>
              Empresa e histórico
            </button>
            <button className={page === "connections" ? "active" : ""} onClick={() => go("connections")}>
              Integrações e contas
            </button>
          </div>
          {page === "connections" ? (
            <Connections {...props} />
          ) : (
            <>
              <Settings state={state} send={send} />
              <AutomationDefaults workspace={w} send={send} />
            </>
          )}
        </div>
      );
    if (page === "portfolio" || !p)
      return <Portfolio send={send} state={state} go={go} create={() => editing("new")} />;
    if (page === "summary") return <Dashboard {...props} edit={() => editing(p.id)} />;
    if (["team", "materials", "plan", "schedule"].includes(page)) return <Plan {...props} />;
    if (["budget", "changes", "finance", "history"].includes(page)) return <Finance {...props} />;
    if (["assistant", "inbox"].includes(page))
      return (
        <Intelligence
          {...props}
          refresh={refresh}
          demo={demo}
          startWithPlan={page === "assistant" && detail === "plan"}
          remember={remember}
          questions={thread.projectId === p?.id ? thread.questions : []}
        />
      );
    return <Site {...props} state={state} upload={upload} refresh={refresh} />;
  }
  return (
    <>
      {drawer && <button className="shade no-print" aria-label="Fechar navegação" onClick={() => open(false)} />}
      <aside className={"sidebar " + (drawer ? "shown" : "")}>
        <div className="row">
          <Brand />
          <button ref={closeButton} className="mobile-only" aria-label="Fechar menu" onClick={() => open(false)}>
            <X />
          </button>
        </div>
        <nav aria-label="Navegação principal">
          {sections.map(([name, items]) => (
            <div key={name}>
              {name && p && <div className="eyebrow">{name}</div>}
              {items.map((t) => button(t))}
            </div>
          ))}
        </nav>
        <div className="company">
          <span>{w.business[0]}</span>
          <div>
            <strong>{w.business}</strong>
            <small>{demo ? "Demonstração" : "Administrador"}</small>
          </div>
          {!demo && (
            <button aria-label="Sair" onClick={() => request("logout", {}).then(exit).catch(handle)}>
              <LogOut size={17} />
            </button>
          )}
        </div>
      </aside>
      <div className="workspace">
        <header className="app-top">
          <div className="crumb">
            <button
              className="mobile-only"
              aria-label="Abrir menu"
              aria-expanded={drawer}
              onClick={(e) => showDrawer(e.currentTarget)}
            >
              <Menu />
            </button>
            <button className="desktop-only" onClick={() => go("portfolio")}>
              Obras
            </button>
            {p && (
              <>
                <ChevronRight className="desktop-only" size={15} />
                <select aria-label="Trocar obra" value={p.id} onChange={(e) => go("summary", e.target.value)}>
                  {w.projects.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </>
            )}
          </div>
          <div className="actions">
            <button
              className="btn ghost icon-btn"
              aria-label="Atualizar"
              title="Atualizar"
              onClick={() =>
                refresh()
                  .then(() => notify("Dados atualizados"))
                  .catch(handle)
              }
            >
              <RefreshCw />
            </button>
            {p ? (
              <button className="btn ask" onClick={() => go("assistant")}>
                <Sparkles />
                Assistente
              </button>
            ) : (
              <button className="btn primary" onClick={() => editing("new")}>
                <Plus />
                Nova obra
              </button>
            )}
          </div>
        </header>
        <main key={page + p?.id}>
          <Suspense fallback={<p>Abrindo…</p>}>
            {p && <Related {...props} />}
            {content()}
            {p && !demo && ["connections", "inbox", "history"].includes(page) && (
              <Operator {...props} refresh={refresh} />
            )}
            {[
              "portfolio",
              "documents",
              "assistant",
              "inbox",
              "history",
              "changes",
              "plan",
              "schedule",
              "budget",
            ].includes(page) && <Contracts {...props} refresh={refresh} upload={upload} demo={demo} />}
            {p && (page === "inbox" || page === "summary") && <Queue {...props} demo={demo} refresh={refresh} />}
          </Suspense>
        </main>
        {p && (
          <nav className="mobile-nav" aria-label="Atalhos">
            {button("summary", "Resumo")}
            {button("plan", "Plano")}
            {button("diary", "Diário")}
            {button("finance", "Caixa")}
            <button aria-expanded={drawer} onClick={(e) => showDrawer(e.currentTarget)}>
              <Menu size={18} />
              Mais
            </button>
          </nav>
        )}
      </div>
      {edit && (edit === "new" || edit === p?.id) && (
        <Editor
          key={edit}
          p={edit !== "new" ? p : undefined}
          today={today}
          send={send}
          close={() => editing(undefined)}
        />
      )}
      {error ? (
        <div role="alert" className="toast no-print error">
          <button onClick={() => fail("")}>
            {error} <X size={16} />
          </button>
        </div>
      ) : (
        saved && (
          <div className="toast no-print" role="status">
            {saved}
          </div>
        )
      )}
    </>
  );
}
