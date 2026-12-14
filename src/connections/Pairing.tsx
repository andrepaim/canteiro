import { LoaderCircle, QrCode, RefreshCw, Smartphone } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { message, request } from "../ui/api.ts";
import { Field } from "../ui/common.tsx";
import type { PairingState } from "./whatsapp.ts";
import "./pairing.css";

const stop = (id: string) => request("ai/wa/cancel", { id });
export function Pairing({ connected, onChange }: { connected: boolean; onChange: () => void }) {
  const [phoneMode, choose] = useState(false);
  const [active, set] = useState<PairingState>();
  const [starting, wait] = useState(false);
  const [error, fail] = useState(""),
    [notice, tell] = useState("");
  const mounted = useRef(true);
  const latest = useRef(onChange);
  const ticket = useRef("");
  useEffect(() => {
    latest.current = onChange;
  }, [onChange]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const id = ticket.current;
      ticket.current = "";
      if (id) void stop(id).catch(() => {});
    };
  }, []);
  const id = active?.id;
  useEffect(() => {
    if (!id) return;
    let canceled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      if (!id || ticket.current !== id) return;
      try {
        const view = await request<PairingState>("ai/wa/status", { id });
        if (canceled || ticket.current !== id) return;
        if (view.state === "error" || view.state === "done") {
          ticket.current = "";
          set(undefined);
          if (view.state === "error") fail(view.message ?? "Confira o estado da conexão.");
          else tell(view.mode === "sync" ? "Sincronização concluída." : "WhatsApp conectado.");
          latest.current();
          return;
        }
        set(view);
        timer = setTimeout(poll, 1200);
      } catch (e) {
        if (canceled || ticket.current !== id) return;
        ticket.current = "";
        set(undefined);
        fail(message(e));
        void stop(id).catch(() => {});
      }
    }
    timer = setTimeout(poll, 350);
    return () => {
      canceled = true;
      clearTimeout(timer);
    };
  }, [id]);
  useEffect(() => {
    if (!active?.validUntil) return;
    const expires = active.validUntil;
    const timeout = setTimeout(
      () =>
        set((current) =>
          current?.validUntil === expires ? { id: current.id, mode: current.mode, state: current.state } : current,
        ),
      Math.max(0, expires - Date.now()),
    );
    return () => clearTimeout(timeout);
  }, [active?.validUntil]);
  async function begin(mode: PairingState["mode"], phone?: string) {
    if (starting || ticket.current) return;
    tell("");
    fail("");
    if (mode === "phone" && !/^[1-9]\d{7,14}$/.test(phone ?? "")) {
      fail("Informe o código do país, DDD e número.");
      return;
    }
    wait(true);
    try {
      const view = await request<PairingState>("ai/wa/start", { mode, phone });
      if (!mounted.current) {
        void stop(view.id).catch(() => {});
        return;
      }
      ticket.current = view.id;
      set(view);
    } catch (e) {
      fail(message(e));
    } finally {
      wait(false);
    }
  }
  async function cancel() {
    if (!id) return;
    ticket.current = "";
    set(undefined);
    wait(true);
    try {
      await stop(id);
      tell("Operação interrompida. Se você já confirmou no celular, confira os aparelhos conectados.");
      latest.current();
    } catch (e) {
      fail(message(e));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="wa-pairing">
      {error && (
        <p role="alert" className="inline-error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="muted">
          {notice}
        </p>
      )}
      {active ? (
        <div className="wa-progress">
          <div className="actions">
            <LoaderCircle size={18} />
            <strong role="status">
              {active.state === "checking"
                ? "Verificando a sessão…"
                : active.state === "syncing"
                  ? "Sincronizando mensagens…"
                  : active.image || active.code
                    ? "Confirme no celular"
                    : "Aguardando o WhatsApp…"}
            </strong>
          </div>
          {active.state === "waiting" && !connected && (
            <>
              {active.image && (
                <img src={active.image} alt="QR Code para conectar o WhatsApp" width={280} height={280} />
              )}
              {active.code && <strong className="wa-code">{active.code}</strong>}
              <p>
                No WhatsApp, abra <b>Aparelhos conectados</b> e toque em <b>Conectar um aparelho</b>.{" "}
                {active.mode === "qr"
                  ? "Escaneie o QR Code."
                  : "Escolha a opção de conectar com o número de telefone e digite o código."}
              </p>
              <small>Não compartilhe o código. Após confirmar, aguarde a sincronização inicial.</small>
            </>
          )}
          <div className="actions">
            <button type="button" className="btn small" onClick={cancel}>
              Cancelar operação
            </button>
          </div>
        </div>
      ) : connected ? (
        <>
          <p className="muted">
            Atualize o histórico local uma vez. Escolha depois quais conversas importar para a obra.
          </p>
          <div className="actions">
            <button type="button" className="btn" disabled={starting} onClick={() => begin("sync")}>
              <RefreshCw />
              Sincronizar agora
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="muted">
            Ao conectar, o WhatsApp vincula este servidor como aparelho e o wacli guarda a sessão e o histórico recente
            nele. Nenhuma mensagem será enviada.
          </p>
          <div className="actions">
            <button
              type="button"
              className={phoneMode ? "btn" : "btn primary"}
              disabled={starting}
              onClick={() => {
                choose(false);
                void begin("qr");
              }}
            >
              <QrCode />
              Gerar QR Code
            </button>
            <button
              type="button"
              className="btn"
              aria-pressed={phoneMode}
              disabled={starting}
              onClick={() => {
                choose(!phoneMode);
                fail("");
              }}
            >
              <Smartphone />
              Usar telefone
            </button>
          </div>
          {phoneMode && (
            <form
              className="wa-number"
              onSubmit={(e) => {
                e.preventDefault();
                const phone = String(new FormData(e.currentTarget).get("phone") ?? "")
                  .replace(/^\+/, "")
                  .replace(/[\s().-]/g, "");
                void begin("phone", phone);
              }}
            >
              <Field label="Telefone com código do país e DDD">
                <input
                  name="phone"
                  type="tel"
                  placeholder="+55 (11) 90000-0000"
                  autoComplete="off"
                  required
                  maxLength={28}
                />
              </Field>
              <button type="submit" className="btn primary" disabled={starting}>
                Solicitar código
              </button>
            </form>
          )}
        </>
      )}
    </div>
  );
}
