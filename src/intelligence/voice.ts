import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { z } from "zod";
import type { Run } from "../../vendor/work-ledger/src/connectors/run.ts";
import { fetchAttachment } from "../../vendor/work-ledger/src/connectors/wacli.ts";
import type { Message } from "../../vendor/work-ledger/src/core/conversation.ts";

const python = () =>
  process.env.CANTEIRO_VOICE_PYTHON || join(homedir(), ".local/share/canteiro/whisper-env/bin/python");
export const voiceInstalled = () => existsSync(python());
const worker = fileURLToPath(new URL("../../scripts/transcribe.py", import.meta.url));
async function recognize(files: string[]) {
  const { stdout } = await promisify(execFile)(python(), ["-I", worker, ...files], {
    timeout: 600000,
    maxBuffer: 2_000_000,
    env: {
      HOME: homedir(),
      PATH: process.env.PATH,
      LANG: "C.UTF-8",
      HF_HOME: process.env.HF_HOME,
      CANTEIRO_VOICE_MODEL: process.env.CANTEIRO_VOICE_MODEL,
    },
  });
  return z.array(z.string().trim().min(1).max(4000).nullable()).length(files.length).parse(JSON.parse(stdout));
}
export async function transcribe(run: Run, messages: readonly Message[], decode = recognize) {
  const audio = messages.filter((m) => m.attachment?.kind === "audio");
  const result = new Map<string, string>();
  if (!audio.length) return result;
  if (audio.length > 30) throw Error("Selecione até 30 áudios por vez. Reduza o período.");
  if (decode === recognize && !voiceInstalled()) throw Error("Instale a transcrição local com npm run setup:voice.");
  const dir = await mkdtemp(join(tmpdir(), "canteiro-voice-"));
  try {
    const accepted: { id: string; path: string }[] = [];
    for (const message of audio) {
      const file = await fetchAttachment(run, message, dir);
      if (!file.ok || file.value.bytes > 12 * 1024 * 1024) continue;
      const path = join(dir, file.value.hash);
      accepted.push({ id: message.message, path });
    }
    if (accepted.length) {
      const texts = await decode(accepted.map((a) => a.path));
      texts.forEach((t, i) => {
        if (t) result.set(accepted[i].id, t);
      });
    }
    return result;
  } catch {
    throw Error("Falha na transcrição local. Confira o modelo do Whisper ou leia apenas os textos.");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function localAudio(file: { bytes: Buffer; mime: string }) {
  if (!voiceInstalled()) throw Error("Instale a transcrição local com npm run setup:voice.");
  if (!file.mime.startsWith("audio/") || !file.bytes.length || file.bytes.length > 12 * 1024 * 1024)
    throw Error("Selecione um áudio de até 12 MB.");
  const dir = await mkdtemp(join(tmpdir(), "canteiro-voice-"));
  try {
    const path = join(dir, "audio");
    await writeFile(path, file.bytes, { mode: 0o600 });
    const [transcript] = await recognize([path]);
    if (!transcript) throw Error();
    return { transcript };
  } catch {
    throw Error("Confira o modelo local e use uma gravação audível de até 10 minutos.");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
