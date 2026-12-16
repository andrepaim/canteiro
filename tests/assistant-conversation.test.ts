import { expect, it } from "vitest";
import { routeQuestion } from "../src/application/assistant/conversation.ts";
import { shortcuts } from "../src/application/assistant/intents.ts";

it("answers typed shortcuts and simple follow-ups without a provider", () => {
  for (const { label, intent } of shortcuts) expect(routeQuestion(label, "Outra pergunta")).toEqual({ intent });
  expect(routeQuestion("E amanhã?", "O que vence hoje?")).toEqual({
    intent: { operation: "due", through: "tomorrow" },
  });
  expect(routeQuestion("Quais materiais estão pendentes?").intent).toBeDefined();
});

it("routes comparisons with only the relevant previous question", () => {
  const previous = "O que vence até sexta?";
  expect(routeQuestion("Compare isso com a previsão de caixa em 30 dias.", previous)).toEqual({ context: previous });
  expect(routeQuestion("Qual o avanço e quanto falta receber?", previous)).toEqual({});
  expect(routeQuestion("Simule um atraso de três dias", previous)).toEqual({});
  expect(routeQuestion("Compare isso com o caixa")).toEqual({});
  expect(routeQuestion("Choveu ontem?", previous)).toEqual({});
});
