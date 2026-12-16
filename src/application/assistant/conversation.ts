import { type Intent, identify, normalized } from "./intents.ts";

// Simple questions keep their existing selectors, even if an account is linked.
// A mention of Friday inside a comparison is not itself a request for a due list.
export function routeQuestion(text: string, previous?: string): { intent?: Intent; context?: string } {
  const q = normalized(text);
  const intent = identify(text);
  const followUp =
    /\b(isso|isto|essas?|esses?|esses dados|deles?|delas?|disso|desse|dessa|nisso|anterior|mesm[oa]s?)\b/.test(q);
  const complex =
    /\b(compar\w*|simul\w*|explic\w*|analise|resum\w*|detalh\w*|crie|gere|elabore|registre|adicione|prepare|sugira|monte|por que|como posso|e se|qual seria|plano|diario|relatorio|contrato|cenario|historico)\b/.test(
      q,
    );
  const topics = q.split(/\?|;|\be\b|\bcom\b/).map((part) => identify(part).operation);
  const multiple = new Set(topics.filter((topic) => topic !== "unknown")).size > 1;
  const refersBack = followUp || /^(e |compare com |agora |por que\??$)/.test(q);
  if (complex || multiple || followUp || intent.operation === "unknown")
    return { context: refersBack ? previous : undefined };
  return { intent };
}
