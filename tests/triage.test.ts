import { existsSync, writeFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { analyze } from "../src/intelligence/analyze.ts";
import { fromMessage } from "../src/intelligence/intake.ts";
import { apply, replaceable } from "../src/intelligence/model.ts";
import { evidence } from "../src/intelligence/schema.ts";
import { transcribe } from "../src/intelligence/voice.ts";
import type { Run } from "../vendor/work-ledger/src/connectors/run.ts";
import type { Message } from "../vendor/work-ledger/src/core/conversation.ts";
import { fixture } from "./fixture.ts";

const action = {
  row: "R2",
  supporting: ["R1"],
  related: null,
  uncertain: true,
  rationale: "Medida a verificar.",
  proposal: { kind: "issue", title: "Medir parede", detail: "Verificar a área para cotação." },
};
function sample() {
  const ctx = fixture();
  const author = "Pessoa de Teste";
  const items = ["Precisamos de um orçamento.", "Medir a parede antes.", "Boa tarde!"].map((text, i) =>
    fromMessage(ctx.project, {
      origin: "WhatsApp",
      ref: "privada-" + i,
      day: ctx.today,
      author,
      text,
      source: {
        owner: i === 1,
        thread: "grupo-secreto",
        at: ctx.today + "T13:00:0" + i + "Z",
        reply: i === 1 ? "privada-0" : undefined,
        transcript: i === 1,
        media: i === 1 ? "audio" : undefined,
      },
    }),
  );
  const plan = vi.fn(async (_body: string) => ({
    status: "completed",
    output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ rows: [action] }) }] }],
  }));
  const run = () => analyze(ctx.project, ctx.today, items, { plan, model: "teste" }, "triage");
  return { ctx, items, plan, run };
}
describe("triagem contextual", () => {
  it("agrupa mensagens cronologicamente e identifica transcrições e respostas sem revelar os IDs", async () => {
    const { items, plan, run } = sample();
    items.reverse();
    const results = await run();
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      text: items[1].text,
      ref: items[1].ref,
      supporting: [items[2].ref],
      suggestion: action.proposal,
    });
    const body = plan.mock.calls[0][0];
    expect(body).not.toMatch(/grupo-secreto|privada-|Pessoa de Teste/);
    expect(JSON.parse(JSON.parse(body).input[0].content[0].text).rows[1]).toMatchObject({
      thread: "G1",
      reply: "R1",
      transcript: true,
      owner: true,
    });
  });
  it("permite zero ações e recusa evidências inventadas, repetidas ou de outra conversa", async () => {
    const { items, plan, run } = sample();
    const answer = (rows: unknown[]) =>
      plan.mockResolvedValueOnce({
        status: "completed",
        output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ rows }) }] }],
      });
    answer([]);
    expect(await run()).toEqual([]);
    for (const rows of [
      [action, action],
      [{ ...action, row: "R9" }],
      [{ ...action, supporting: ["R2"] }],
      [{ ...action, supporting: ["R7"] }],
    ]) {
      answer(rows);
      await expect(run()).rejects.toThrow("prévia local");
    }
    if (items[0].source) items[0].source.thread = "outra";
    await expect(run()).rejects.toThrow("prévia local");
  });
  it("substitui pendências, preserva decisões e impede troca de evidência", async () => {
    const { ctx, items, run } = sample();
    const messages = items.map(evidence);
    apply(ctx, "ai.import", { items });
    const entries = ctx.project.inbox.entries;
    apply(ctx, "ai.reject", { id: entries[0].id });
    const reviewed = await run();
    const payload = { messages, items: reviewed, replace: replaceable(ctx.project, messages).map((e) => e.id) };
    expect(payload.replace).toHaveLength(2);
    for (const change of [
      { replace: [entries[0].id] },
      { items: [{ ...reviewed[0], text: "Outra" }] },
      { messages: messages.slice(1) },
    ])
      expect(() => apply(ctx, "ai.triage", { ...payload, ...change })).toThrow();
    apply(ctx, "ai.triage", payload);
    expect(ctx.project.inbox.entries).toHaveLength(2);
    expect(ctx.project.inbox.entries[1].status).toBe("Recusada");
    expect(ctx.project.inbox.messages).toEqual(messages);
    apply(ctx, "ai.triage", { messages: [{ ...messages[0], text: "Texto alterado" }], items: [], replace: [] });
    expect(ctx.project.inbox.messages).toEqual(messages);
    expect(() => apply(ctx, "ai.triage", { ...payload, replace: [] })).toThrow();
    apply(ctx, "ai.triage", { ...payload, items: [], replace: [ctx.project.inbox.entries[0].id] });
    expect(ctx.project.inbox.entries).toEqual([entries[0]]);
  });
  it("não converte um áudio indisponível em ocorrência nem apaga a transcrição anterior", async () => {
    const { ctx, items, plan, run } = sample();
    apply(ctx, "ai.triage", { messages: items.map(evidence), items: [], replace: [] });
    const text = items[1].text;
    items[1].text = "Áudio sem transcrição";
    if (items[1].source) Object.assign(items[1].source, { missing: true, transcript: false });
    await expect(run()).rejects.toThrow();
    expect(plan).not.toHaveBeenCalled();
    expect(() => apply(ctx, "ai.import", { items: [items[1]] })).toThrow();
    apply(ctx, "ai.triage", { messages: items.map(evidence), items: [], replace: [] });
    expect(ctx.project.inbox.messages?.[1].text).toBe(text);
  });
});
it("baixa apenas os áudios em modo leitura, ignora mídias ausentes e apaga temporários mesmo após falha", async () => {
  const messages: Message[] = ["voz", "ausente", "texto"].map((message) => ({
    source: "wacli",
    conversation: "grupo",
    message,
    fromOwner: false,
    sender: undefined,
    senderName: undefined,
    quotes: undefined,
    at: "2026-01-01T00:00:00Z",
    text: undefined,
    edited: false,
    forwarded: false,
    attachment:
      message === "texto"
        ? undefined
        : { kind: "audio", onMachine: false, mimeType: "audio/ogg", fileName: undefined, caption: undefined },
  }));
  const run: Run = async (args) => {
    expect(args.slice(0, 4)).toEqual(["--json", "--read-only", "media", "download"]);
    const id = args[args.indexOf("--id") + 1];
    expect(id).not.toBe("texto");
    if (id === "ausente") return { ok: false, refusal: "no-answer" };
    const path = args[args.indexOf("--output") + 1];
    writeFileSync(path, "OggS");
    const data = { id, path, chat: "grupo", bytes: 4, mime_type: "audio/ogg", read_only: true, recorded: false };
    return { ok: true, value: { exitCode: 0, stderr: "", stdout: JSON.stringify({ success: true, data }) } };
  };
  let path = "";
  const decode = async (files: string[]) => {
    expect(files).toHaveLength(1);
    path = files[0];
    expect(existsSync(path)).toBe(true);
    return ["Transcrição"];
  };
  expect(await transcribe(run, messages, decode)).toEqual(new Map([["voz", "Transcrição"]]));
  expect(existsSync(path)).toBe(false);
  await expect(
    transcribe(run, messages, async (files) => {
      await decode(files);
      throw Error("privado");
    }),
  ).rejects.toThrow("transcrição local");
  expect(existsSync(path)).toBe(false);
});
