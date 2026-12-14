import "./ui/validation.ts";
import "./ui/base.css";
import "./ui/shell.css";
import { lazy, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { message, request, type State } from "./ui/api.ts";
import { Field } from "./ui/common.tsx";
import { Brand, Owner } from "./ui/Owner.tsx";

const Guest = lazy(() => import("./site/Report.tsx").then((m) => ({ default: m.Guest })));
function App() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const listener = () => {
      setHash(location.hash);
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", listener);
    return () => window.removeEventListener("hashchange", listener);
  }, []);
  if (hash.startsWith("#cliente/"))
    return (
      <Suspense fallback={<p>Carregando…</p>}>
        <Guest key={hash} access={hash.slice(9)} />
      </Suspense>
    );
  return <Account hash={hash} />;
}
function Account({ hash }: { hash: string }) {
  const [state, set] = useState<State>(),
    [ready, show] = useState(false),
    [error, fail] = useState("");
  async function login(password?: string) {
    fail("");
    try {
      if (password === undefined) {
        const session = await request<{ demo: boolean; logged: boolean }>("session");
        if (!session.logged) {
          if (!session.demo) return;
          password = "";
        }
      }
      if (password !== undefined) await request("login", { password });
      set(await request("workspace"));
    } catch (e) {
      fail(message(e));
    } finally {
      show(true);
    }
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: initial session only
  useEffect(() => {
    void login();
  }, []);
  if (state) return <Owner hash={hash} state={state} set={set} exit={() => set(undefined)} />;
  return (
    <main className="login">
      <div className="stack">
        <Brand />
        {ready && (
          <form
            className="stack card"
            onSubmit={(e) => {
              e.preventDefault();
              void login(String(new FormData(e.currentTarget).get("password")));
            }}
          >
            <h2>Acesso da empresa</h2>
            <Field label="Senha" hint="Use a senha configurada no servidor ou exibida no terminal.">
              <input name="password" type="password" autoComplete="current-password" required />
            </Field>
            {error && (
              <p role="alert" className="inline-error">
                {error}
              </p>
            )}
            <button className="btn primary">Entrar</button>
          </form>
        )}
      </div>
    </main>
  );
}
const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
