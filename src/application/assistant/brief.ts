import type { BriefPlan } from "../../domain/types.ts";
import type { Draft } from "../../inbox/schema.ts";
import { normalized } from "./intents.ts";

export function estimate(plan: BriefPlan, markup = 0) {
  const adjusted = (v: number) => Math.round((v * (100 + markup)) / 100);
  return (
    plan.materials.reduce(
      (sum, m) => sum + Math.round((Math.round(m.quantity * 1000) * adjusted(m.unitCost)) / 1000),
      0,
    ) + plan.workers.reduce((sum, w) => sum + w.days * adjusted(w.dailyRate), 0)
  );
}

export function localDraft(description: string): Draft {
  const text = normalized(description);
  const match = text.match(/(\d+(?:[.,]\d+)?)\s*(?:m²|m2|metros? quadrados?)/);
  const area = match ? Number(match[1].replace(",", ".")) : 20;
  if (!Number.isFinite(area) || area <= 0 || area > 10000)
    throw Error("Para o cálculo local use uma área entre 0 e 10.000 m².");
  const plan: BriefPlan = { phases: [], workers: [], materials: [] };
  const add = (
    name: string,
    days: number,
    tasks: string[],
    role: string,
    rate: number,
    material: string,
    unit: string,
    quantity: number,
    unitCost: number,
  ) => {
    plan.phases.push({ name, days, tasks });
    plan.workers.push({ name: role, days, dailyRate: rate });
    plan.materials.push({ name: material, unit, quantity, unitCost });
  };
  const room = text.match(/cozinha|banheiro|lavabo|quarto|sala|varanda|lavanderia/)?.[0];
  const first = room ? `Preparação • ${room}` : "Preparação";
  add(
    first,
    1,
    ["Conferir medidas e escopo", "Proteger áreas de circulação"],
    "Ajudante",
    18000,
    "Lona de proteção",
    "m²",
    Math.ceil(area),
    450,
  );
  if (/demol|retira|remov|quebrar|troca/.test(text))
    add(
      "Remoção",
      Math.ceil(area / 12),
      ["Retirar acabamentos existentes", "Separar e retirar entulho"],
      "Pedreiro",
      28000,
      "Saco para entulho",
      "un",
      Math.ceil(area * 2),
      320,
    );
  if (/hidraul|tubula|encan|pia\b|chuveir|torneir/.test(text))
    add(
      "Hidráulica",
      2,
      ["Conferir pontos hidráulicos", "Instalar e testar conexões"],
      "Encanador",
      33000,
      "Conexões hidráulicas",
      "kit",
      1,
      18500,
    );
  if (/eletric|tomada|luz|ilumina|fiacao/.test(text))
    add(
      "Elétrica",
      2,
      ["Definir pontos elétricos", "Instalar e testar os pontos"],
      "Eletricista",
      35000,
      "Tomada com espelho",
      "un",
      Number(text.match(/(\d{1,3})\s*tomadas?/)?.[1]) || 4,
      2700,
    );
  const floor = /porcelanato|revest|piso|azulej|ceramic/.test(text);
  if (floor)
    add(
      "Revestimento",
      Math.ceil(area / 7),
      ["Preparar a base", "Assentar e rejuntar"],
      "Azulejista",
      31000,
      text.includes("porcelanato") ? "Porcelanato" : "Revestimento cerâmico",
      "m²",
      Math.ceil(area * 1.1 - 1e-9),
      7900,
    );
  const paint = /pint|tinta|massa corrida/.test(text);
  if (paint)
    add(
      "Pintura",
      Math.ceil(area / 15),
      ["Corrigir e lixar a superfície", "Aplicar duas demãos"],
      "Pintor",
      26000,
      "Tinta acrílica 3,6 L",
      "lata",
      Math.ceil(area / 18),
      12500,
    );
  const generic = plan.phases.length === 1;
  if (generic)
    add(
      "Execução",
      Math.ceil(area / 8),
      [description.trim().slice(0, 160), "Conferir acabamento"],
      "Oficial",
      28000,
      "Insumos a especificar",
      "lote",
      1,
      0,
    );
  plan.phases.push({ name: "Entrega", days: 1, tasks: ["Fazer limpeza final", "Vistoriar com o cliente"] });
  return {
    plan,
    assumptions: [
      (match ? "Primeira área informada" : "Sem medida, usei uma área provisória") +
        " de " +
        area.toLocaleString("pt-BR") +
        " m² para cada superfície. Etapas em sequência, sem considerar folgas.",
      "Preços e produtividades ilustrativos. Uma pessoa por função. Frete, impostos e limpeza final sem custo adicional previsto.",
      ...(floor ? ["Revestimento com 10% de sobra, arredondado para cima."] : []),
      ...(paint ? ["Uma lata para cada 18 m² de pintura em duas demãos."] : []),
    ],
    questions: [
      ...(generic ? ["Quais serviços e insumos formam o escopo?"] : []),
      "Quais as medidas de cada superfície e o padrão de acabamento?",
      "Quem fornece os materiais e quais os valores cotados?",
      "Há restrições de horário, prazo de entrega ou necessidade de projeto técnico?",
    ],
  };
}
