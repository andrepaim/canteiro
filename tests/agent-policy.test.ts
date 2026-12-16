import { expect, it } from "vitest";
import { scheduledAllowed } from "../src/agent/schedule.ts";
import { blankRules, initial } from "../src/automation/model.ts";
import { fixture } from "./fixture.ts";

it("só despacha com autorização, obra ativa e fontes completas e recentes", () => {
  const { project: p, workspace: w, now } = fixture();
  const time = Date.parse(now);
  const allowed = (offset = 0) => scheduledAllowed(w, p, time + offset);
  expect(allowed()).toBe(false);
  p.automation = {};
  expect(allowed()).toBe(false);
  const rules = { ...blankRules(w), ai: true, interval: 60 as const, account: "1", chats: ["group"] };
  const sources = ["Banco", "Conversa"].map((name) => ({ name, syncedAt: now, rows: 1 }));
  const state = { rules, sources, attempted: now, lastRead: now, queue: [] };
  p.automation = state;
  expect(allowed()).toBe(true);
  w.defaults = { ...initial };
  expect(allowed()).toBe(true);
  expect(allowed(-1)).toBe(false);
  const max = 48 * 3600000;
  expect(allowed(max)).toBe(true);
  expect(allowed(max + 1)).toBe(false);
  for (const status of ["Pausada", "Entregue"] as const) {
    p.status = status;
    expect(allowed()).toBe(false);
  }
  p.status = "Em andamento";
  w.defaults.paused = true;
  expect(allowed()).toBe(false);
  w.defaults.paused = false;
  for (const change of [
    { rules: { ...rules, interval: 0 as const } },
    { rules: { ...rules, ai: false } },
    { sources: undefined },
    { rules: { ...rules, chats: [], account: "" }, sources: [] },
    { sources: sources.slice(0, 1) },
    { sources: [...sources, sources[0]] },
    { lastError: "Incompleta" },
    { attempted: undefined },
    { lastRead: undefined },
    { attempted: "", lastRead: "" },
    { sources: [sources[0], { ...sources[1], syncedAt: "Sem confirmação" }] },
    { sources: [{ ...sources[0], syncedAt: new Date(time - max - 1).toISOString() }, sources[1]] },
    { sources: [sources[0], { ...sources[1], syncedAt: new Date(time + 1).toISOString() }] },
    { lastRead: "2025-02-02", attempted: "2025-02-02" },
  ]) {
    p.automation = { ...state, ...change };
    expect(allowed(), JSON.stringify(change)).toBe(false);
  }
  p.automation = { ...state, queue: undefined, rules: { ...rules, account: "" }, sources: [sources[1]] };
  expect(allowed()).toBe(true);
  p.automation = { ...state, rules: { ...rules, chats: [] }, sources: [sources[0]] };
  expect(allowed()).toBe(true);
  w.projects.push({ ...p, id: "other", connections: { account: { id: rules.account, name: "Banco" }, chats: [] } });
  expect(allowed()).toBe(false);
});
