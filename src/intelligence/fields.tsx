import { Mic, MicOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { money } from "../domain/common.ts";
import type { ModuleProps } from "../domain/types.ts";
import { HttpError, request } from "../ui/api.ts";
import { Field } from "../ui/common.tsx";

export type Options = {
  voice?: boolean;
  usingPlan?: boolean;
  demo?: boolean;
  unified?: boolean;
  WhatsApp: boolean;
  Saldo: boolean;
  model: boolean;
};
export type Props = ModuleProps & { options: Options };

export async function api<T>(path: string, data?: unknown): Promise<T> {
  return request<T>(`ai/${path}`, data);
}
export function explain(error: unknown) {
  return error instanceof Error && (error.constructor === Error || error instanceof HttpError)
    ? error.message
    : "Não foi possível ler os dados. Confira os campos e a conexão.";
}

type TextInput = { title: string; value: string; set: (s: string) => void; max?: number };
export function Text({ title, value, set, max = 180 }: TextInput) {
  return (
    <Field label={title}>
      <input required value={value} maxLength={max} onChange={(e) => set(e.target.value)} />
    </Field>
  );
}
type Numeric = { title: string; value: number; set: (n: number) => void; max?: number; min?: number; step?: number };
export function NumberInput({ title, value, set, min = 1, max = 3650, step = 1 }: Numeric) {
  return (
    <Field label={title}>
      <input
        required
        type="number"
        step={step}
        min={min}
        max={max}
        value={Number.isNaN(value) ? "" : value}
        onChange={(e) => set(e.target.valueAsNumber)}
      />
    </Field>
  );
}
export function Currency({ title, value, set }: Numeric) {
  const [text, update] = useState(() => (value / 100).toFixed(2).replace(".", ","));
  return (
    <Field label={title}>
      <input
        required
        inputMode="decimal"
        value={text}
        onChange={(e) => {
          update(e.target.value);
          try {
            set(money(e.target.value));
            e.target.setCustomValidity("");
          } catch {
            e.target.setCustomValidity("Informe o valor em reais, como 125,00.");
          }
        }}
      />
    </Field>
  );
}

interface Recognition {
  processLocally: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onerror: () => void;
  onend: () => void;
  onresult: (event: { results: { transcript: string }[][] }) => void;
}
export function Dictation({ onText }: { onText: (text: string) => void }) {
  const [message, show] = useState("");
  const [listening, set] = useState(false);
  const current = useRef<Recognition | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  const w = window as Window & {
    SpeechRecognition?: new () => Recognition;
    webkitSpeechRecognition?: new () => Recognition;
  };
  const Engine = w.SpeechRecognition || w.webkitSpeechRecognition;
  const fallback = "Para ditar, use o microfone do teclado do celular ou do sistema.";
  if (!Engine || !("processLocally" in Engine.prototype)) return <small>{fallback}</small>;
  return (
    <div>
      <button
        type="button"
        className="btn small"
        onClick={() => {
          if (listening) {
            current.current?.stop();
            return;
          }
          show("");
          const speech = new Engine();
          speech.processLocally = true;
          speech.lang = "pt-BR";
          speech.onresult = (e) => onText(e.results[0][0].transcript);
          speech.onerror = () => show(`Ditado local indisponível. ${fallback}`);
          speech.onend = () => set(false);
          current.current = speech;
          try {
            speech.start();
            set(true);
          } catch {
            show(fallback);
          }
        }}
      >
        {listening ? <MicOff /> : <Mic />}
        {listening ? "Parar ditado" : "Ditar neste dispositivo"}
      </button>{" "}
      {message && <small role="status">{message}</small>}
    </div>
  );
}
