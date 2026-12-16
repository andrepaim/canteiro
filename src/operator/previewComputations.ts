import { z } from "zod";
import { brl, cents, day, isoDate } from "../domain/common.ts";
import { portal } from "../domain/portal.ts";
import { historicalPrices, projectTiming } from "../finance/insights.ts";
import { estimate, localDraft } from "../inbox/local.ts";
import { briefingSchema, draftSchema } from "../inbox/schema.ts";
import {
  compareMaterials,
  localEnquiry,
  localScope,
  scheduleBenchmark,
  similarProjects,
  weekly,
} from "../intelligence/insights.ts";
import { diaryDraft, previewDelay } from "../intelligence/operations.ts";
import { type Computation, type ComputeContext, type Computed, computation as preview } from "./computationTypes.ts";

const noArgs = z.strictObject({});
const pricing = z.strictObject({ markup: briefingSchema.shape.markup.default(25) });

// Only the owner-supplied brief is eligible. Never accept a plan or estimated total
// from the model. The owner gets the editable draft, Pi gets its compact projection.
function pricedPlan({ scope: { goal } }: ComputeContext, { markup }: z.output<typeof pricing>): Computed {
  const draft = draftSchema.parse(localDraft(goal));
  const { phases, workers, materials } = draft.plan;
  const costCentavos = cents.parse(estimate(draft.plan));
  const priceCentavos = cents.parse(estimate(draft.plan, markup));
  const days = phases.reduce((sum, phase) => sum + phase.days, 0);
  if (days > 3650) throw Error("O plano excede 3.650 dias.");
  const summary = { days, costCentavos, markup, priceCentavos };
  return {
    title: "Prévia do plano · preços ilustrativos",
    page: "assistant",
    plan: draft,
    description: goal,
    markup,
    summary,
    rows: [
      {
        line: `${days} dias · custo de ${brl(costCentavos)} · ${brl(priceCentavos)} com acréscimo de ${markup}%`,
        facts: summary,
      },
      ...phases.map(({ name, days }) => ({
        line: `${name} · ${days} ${days === 1 ? "dia" : "dias"}`,
        facts: { phase: name, days },
      })),
      ...materials.map(({ name, quantity, unit, unitCost }) => ({
        line: `${name} · ${quantity.toLocaleString("pt-BR")} ${unit} × ${brl(unitCost)}`,
        facts: { material: name, quantity, unit, unitCentavos: unitCost },
      })),
      ...workers.map(({ name, days, dailyRate }) => ({
        line: `${name} · ${days} ${days === 1 ? "diária" : "diárias"} de ${brl(dailyRate)}`,
        facts: { role: name, days, dailyCentavos: dailyRate },
      })),
      ...draft.assumptions.map((assumption) => ({ line: assumption, facts: { assumption } })),
      ...draft.questions.map((question) => ({ line: question, facts: { question } })),
    ],
  };
}

// A diary or report may contain a long paragraph. Keep the entire authorized text
// available through the computation pager without an oversized individual row.
function textRows(text: string, clean: (value: string) => string) {
  return text
    .split("\n")
    .flatMap((line) =>
      (clean(line).match(/.{1,300}/gu) ?? []).map((chunk) => ({ line: chunk, facts: { text: chunk } })),
    );
}

const delay = z.strictObject({ taskId: z.string().regex(/^R\d+$/), end: isoDate });
const diary = z.strictObject({ date: isoDate.optional() });
const schedule = z.strictObject({ days: z.array(z.int().min(1).max(3650)).min(1).max(20).optional() });

export const previewComputations: Record<string, Computation> = {
  draftPlan: preview(noArgs, (ctx) => pricedPlan(ctx, { markup: 25 })),
  estimatePlan: preview(pricing, pricedPlan),
  delayPreview: preview(delay, ({ scope: { p, w }, reads, targets, enabled }, { taskId, end }) => {
    const id = reads.resolve(taskId, "task");
    const compare = enabled("team.read") && enabled("portfolio.read") && targets.length > 0;
    const { changed, collisions, alternatives } = previewDelay(
      p,
      { ...w, projects: compare ? [p, ...targets] : [p] },
      id,
      end,
    );
    const rows = changed.map(({ name, previous, start, end, absorbed }) => ({
      line: `${reads.clean(name)} · fim de ${day(previous.end)} para ${day(end)}`,
      facts: { task: reads.clean(name), previousEnd: previous.end, start, end, absorbedDays: absorbed },
    }));
    return {
      title: "Prévia de atraso",
      page: "schedule",
      delay: { taskId: id, end },
      rows: compare
        ? [
            ...rows,
            {
              line: `Conflitos de equipe nas obras selecionadas · ${collisions.length}`,
              facts: { conflicts: collisions.length },
            },
            ...alternatives.map(({ name, start }) => ({
              line: `${reads.clean(name)} · início alternativo em ${day(start)}`,
              facts: { task: reads.clean(name), alternativeStart: start },
            })),
          ]
        : rows,
    };
  }),
  diaryPreview: preview(diary, ({ scope: { p, today }, reads }, { date = today }) => {
    if (date > today) throw Error("Informe uma data até hoje.");
    const { text, next } = diaryDraft(
      {
        ...p,
        files: [],
        inbox: { ...p.inbox, messages: [] },
        planning: { ...p.planning, workers: p.planning.workers.map((w) => ({ ...w, name: w.role })) },
      },
      date,
    );
    return {
      title: "Prévia privada do diário · " + day(date),
      page: "diary",
      diaryDate: date,
      summary: { date },
      rows: textRows(
        [text || "Sem registros confirmados.", next && "Próximos passos · " + next].join("\n"),
        reads.clean,
      ),
    };
  }),
  weeklyReport: preview(noArgs, ({ scope: { p, today }, reads }) => {
    const view = portal(p, "");
    const report = weekly({ ...view, name: "Obra selecionada" }, today);
    return { title: "Diário semanal · área do cliente", page: "reports", rows: textRows(report, reads.clean) };
  }),
  scopePreview: preview(noArgs, ({ scope: { p, goal }, reads }) => {
    const { actions, questions } = localScope(p, goal);
    return {
      title: "Prévia de escopo",
      page: "changes",
      rows: [
        ...actions.flatMap(({ kind, name }) => textRows(kind + " · " + name, reads.clean)),
        ...questions.flatMap((question) => textRows(question, reads.clean)),
      ],
    };
  }),
  enquiryPreview: preview(noArgs, ({ scope: { goal }, reads }) => {
    const lead = localEnquiry(goal);
    // Keep the actual contact details in the owner's enquiry editor.
    const supplied = { client: !!lead.client, address: !!lead.address };
    return {
      title: "Prévia de pedido de orçamento",
      page: "portfolio",
      rows: [
        {
          line: `Cliente ${lead.client ? "informado" : "a confirmar"} · endereço ${lead.address ? "informado" : "a confirmar"}`,
          facts: supplied,
        },
        ...lead.questions.flatMap((question) => textRows(question, reads.clean)),
      ],
    };
  }),
  similarProjects: preview(noArgs, ({ scope: { w, goal }, targets }) => {
    const { client, address, name } = localEnquiry(goal);
    const matches = similarProjects({ ...w, projects: targets }, client, address, name);
    return {
      title: "Pedidos semelhantes · obras selecionadas",
      page: "portfolio",
      rows: matches.map((p) => {
        const destination = targets.indexOf(p) + 1;
        return { line: `Possível coincidência · obra selecionada ${destination}`, facts: { destination } };
      }),
    };
  }),
  priceComparison: preview(noArgs, ({ scope: { p }, reads, targets }) => {
    // Material pricing is independent of worker logs and financial totals.
    const prices = historicalPrices(
      targets
        .filter((t) => t.status === "Entregue")
        .map((t) => ({
          ...t,
          planning: { ...t.planning, workers: [] },
        })),
    );
    const items = compareMaterials({ ...p, planning: { ...p.planning, suppliers: [] } }, prices);
    return {
      title: "Materiais · preços nas obras selecionadas",
      page: "budget",
      rows: items.map(({ m, ref, price, delta, line, mismatch, source }) => ({
        line: `${reads.clean(m.name)} (${reads.clean(m.unit)}) · ${price === undefined ? "preço a confirmar" : source + " " + brl(price)} · ${ref ? "mediana histórica " + brl(ref.median) : "sem amostra comparável"}`,
        facts: {
          material: reads.clean(m.name),
          unit: reads.clean(m.unit),
          priceCentavos: price ?? null,
          source: price === undefined ? undefined : source,
          medianCentavos: ref?.median ?? null,
          sample: ref?.sample ?? 0,
          mismatch,
          deltaCentavos: line?.costUnknown ? null : (delta ?? null),
        },
      })),
    };
  }),
  scheduleBenchmark: preview(schedule, ({ scope: { goal }, targets }, { days }) => {
    const durations = days ?? draftSchema.parse(localDraft(goal)).plan.phases.map((phase) => phase.days);
    const sample = targets.filter((p) => p.status === "Entregue").map(projectTiming);
    const estimate = scheduleBenchmark(sample, durations);
    return {
      title: "Prazos · obras selecionadas",
      page: "schedule",
      rows: estimate
        ? [
            {
              line: `${estimate.sample} ${estimate.sample === 1 ? "obra" : "obras"} · ${estimate.actual} dias realizados de ${estimate.planned} previstos`,
              facts: estimate,
            },
            ...estimate.suggested.map((suggested, i) => ({
              line: `Etapa ${i + 1} · de ${durations[i]} para ${suggested} ${suggested === 1 ? "dia" : "dias"}`,
              facts: { phase: i + 1, initialDays: durations[i], suggestedDays: suggested },
            })),
          ]
        : [{ line: "Sem amostra concluída nas obras selecionadas.", facts: { sample: 0 } }],
    };
  }),
};
