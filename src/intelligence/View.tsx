import { useEffect, useState } from "react";
import type { ModuleProps } from "../domain/types.ts";
import { Assistant } from "./Assistant.tsx";
import { api, type Options } from "./fields.tsx";
import { InboxView } from "./InboxView.tsx";
import "./intelligence.css";

export function View(
  props: ModuleProps & {
    refresh: () => Promise<void>;
    demo: boolean;
    startWithPlan: boolean;
    remember: (q: string) => void;
    questions: string[];
  },
) {
  const [options, setOptions] = useState<Options>();
  useEffect(() => {
    api<Options>("settings")
      .then(setOptions)
      .catch(() => setOptions({ WhatsApp: false, Saldo: false, model: false }));
  }, []);
  if (!options) return <p role="status">Verificando integrações…</p>;
  const Body = props.page === "assistant" ? Assistant : InboxView;
  return (
    <div className="intelligence">
      {options.usingPlan && (
        <p className="muted">
          Usando o plano ChatGPT nas consultas externas ·{" "}
          <a href="https://chatgpt.com/settings/usage" target="_blank" rel="noreferrer">
            Gerenciar uso
          </a>
        </p>
      )}
      <Body key={props.project.id} {...props} options={options} />
    </div>
  );
}
