import { useEffect, useState } from "react";
import type { ModuleProps } from "../domain/types.ts";
import { Assistant } from "./Assistant.tsx";
import { api, type Options } from "./fields.tsx";
import { InboxView } from "./InboxView.tsx";
import "./intelligence.css";

export function View(props: ModuleProps) {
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
      <Body key={props.project.id} {...props} options={options} />
    </div>
  );
}
