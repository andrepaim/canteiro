import { z } from "zod";
import { jobTimeZone } from "../../vendor/work-ledger/src/core/days.ts";
import { cents, isoDate, label } from "../domain/common.ts";
import type { Page } from "../domain/types.ts";
import { calculationGrants } from "./calculationGrants.ts";
import { permittedSections } from "./computationAccess.ts";

const minute = z.iso.time({ precision: -1 });
export const ruleSchema = z.strictObject({
  mode: z.enum(["off", "read", "review", "auto"]),
  scheduled: z.boolean().optional(),
  expires: isoDate.optional(),
  startTime: minute.optional(),
  endTime: minute.optional(),
  dailyLimit: z.int().min(1).max(1000).optional(),
  amountLimit: cents.refine((v) => v > 0).optional(),
  dailyAmount: cents.refine((v) => v > 0).optional(),
  maxQuantity: z.number().positive().max(1_000_000).optional(),
  allowCompletion: z.boolean().optional(),
  sources: z
    .array(z.enum(["WhatsApp", "Saldo", "Arquivo"]))
    .max(3)
    .optional(),
  filters: z.array(label).max(100).optional(),
});
export type Rule = z.output<typeof ruleSchema>;
export type Rules = Record<string, Rule>;
export type RuleField = Exclude<keyof Rule, "mode">;
export type Capability = {
  key: string;
  label: string;
  page: Page;
  level: "read" | "review" | "auto" | "human" | "internal";
  command?: string;
  requires: string[];
  calculation?: { operation: string; sections?: Record<string, string[]> };
  description?: string;
  quantityLabel?: string;
  filterLabel?: string;
  fields: RuleField[];
};
export type Operation = { key: string; data: Record<string, unknown>; evidence: string[] };

const pages: Record<Page, string> = {
  portfolio: "Obra selecionada",
  summary: "Resumo da obra",
  plan: "Ambientes e serviços",
  schedule: "Cronograma",
  team: "Equipe",
  materials: "Materiais",
  budget: "Orçamento",
  finance: "Financeiro",
  changes: "Alterações",
  diary: "Diário de obra",
  handover: "Entrega",
  inbox: "Caixa de entrada",
  assistant: "Assistente",
  reports: "Área do cliente",
  history: "Histórico",
  documents: "Arquivos",
  connections: "Integrações",
  settings: "Configurações",
};
export const capabilities: Capability[] = [];
const base: RuleField[] = ["scheduled", "expires", "startTime", "endTime"];
function read(page: Page, key: string, name: string) {
  capabilities.push({ page, key, label: `Consultar ${name}`, level: "read", requires: [], fields: base });
}
for (const page of Object.keys(pages) as Page[]) read(page, `${page}.read`, pages[page]);
read("materials", "suppliers.read", "fornecedores");
read("materials", "orders.read", "pedidos");
read("materials", "quotes.read", "cotações");
read("team", "workers.read", "profissionais");
read("finance", "bills.read", "contas");
read("finance", "payments.read", "pagamentos");
read("finance", "saldo.read", "movimentos do Saldo");
read("inbox", "messages.read", "mensagens do WhatsApp");
read("inbox", "followups.read", "providências");
read("plan", "tasks.read", "tarefas");
read("plan", "phases.read", "etapas");
read("handover", "issues.read", "pendências");
read("handover", "warranties.read", "garantias");

function auto(
  page: Page,
  key: string,
  command: string | undefined,
  name: string,
  requires: string[],
  description: string,
  filterLabel?: string,
  quantityLabel?: string,
  money = false,
) {
  const fields: RuleField[] = [...base, "dailyLimit", "sources"];
  if (money) fields.push("amountLimit", "dailyAmount");
  if (filterLabel) fields.push("filters");
  if (quantityLabel) fields.push("maxQuantity");
  if (key === "task.progress.increase") fields.push("allowCompletion");
  capabilities.push({
    page,
    key,
    command,
    label: name,
    level: "auto",
    fields,
    requires,
    description,
    filterLabel,
    quantityLabel,
  });
}

auto(
  "materials",
  "supplier.create",
  "plan.supplier.save",
  "Cadastrar fornecedor",
  ["suppliers.read"],
  "Nome e contato verificados, sem duplicata nem vínculo de conta.",
);
auto(
  "materials",
  "material.create",
  "plan.material.save",
  "Cadastrar material",
  ["materials.read"],
  "Lote novo com unidade, quantidade e custo comprovados.",
  "Unidades",
  "Quantidade máxima",
  true,
);
auto(
  "team",
  "worker.create",
  "plan.worker.save",
  "Cadastrar profissional",
  ["workers.read"],
  "Sem contratação, duplicata ou vínculo de conta.",
  "Funções",
  "Quantidade prevista máxima",
  true,
);
auto(
  "materials",
  "quote.record",
  "plan.quote.answer",
  "Registrar cotação",
  ["quotes.read", "suppliers.read"],
  "Resposta inicial a um único pedido de cotação com preço comprovado.",
  "Fornecedores",
  undefined,
  true,
);
auto(
  "materials",
  "delivery.full",
  "plan.material.move",
  "Registrar entrega total",
  ["orders.read", "suppliers.read"],
  "Fornecedor identificado, um pedido e quantidade igual ao saldo.",
  "Fornecedores",
  "Quantidade máxima",
  true,
);
auto(
  "materials",
  "delivery.partial",
  "plan.material.move",
  "Registrar entrega parcial",
  ["orders.read", "suppliers.read"],
  "Fornecedor identificado, um pedido e quantidade menor que o saldo.",
  "Fornecedores",
  "Quantidade máxima",
  true,
);
auto(
  "team",
  "work.day",
  "plan.worker.log",
  "Registrar diária",
  ["workers.read"],
  "Diária comprovada, sem duplicidade, com a tarifa vigente.",
  "Profissionais",
  "Máximo de diárias por lançamento",
  true,
);
auto(
  "handover",
  "issue.create",
  "site.issue",
  "Registrar pendência",
  ["issues.read"],
  "Relato datado sem duplicata ou publicação.",
);
auto(
  "handover",
  "warranty.create",
  "site.warranty",
  "Registrar garantia privada",
  ["warranties.read", "documents.read"],
  "Documento com fornecedor e vencimento, sem publicação.",
  "Fornecedores",
);
auto(
  "finance",
  "expense.create",
  "finance.bill.add",
  "Registrar despesa",
  ["bills.read", "documents.read"],
  "Comprovante único. O valor deve ficar estritamente abaixo do limite. Sem baixa automática.",
  "Fornecedores",
  undefined,
  true,
);
for (const [direction, name] of [
  ["in", "entrada"],
  ["out", "saída"],
]) {
  auto(
    "finance",
    `reconcile.${direction}`,
    "finance.reconcile",
    `Conciliar ${name} do Saldo`,
    ["saldo.read", "bills.read", "payments.read"],
    "Um movimento efetivado, uma única conta e correspondência exata. Sem divisão.",
    "Contrapartes",
    undefined,
    true,
  );
}
auto(
  "documents",
  "file.archive",
  undefined,
  "Arquivar anexo privado",
  ["documents.read", "messages.read"],
  "Anexo autorizado e inédito, sem publicação.",
  "Categorias",
  "Tamanho máximo em KiB",
);
auto(
  "finance",
  "invoice.link",
  "finance.invoice.link",
  "Vincular nota fiscal",
  ["documents.read", "bills.read"],
  "Nota fiscal ainda livre, uma conta com fornecedor e valor exatos.",
  "Fornecedores",
  undefined,
  true,
);
auto(
  "assistant",
  "plan.draft",
  undefined,
  "Importar plano como rascunho",
  ["documents.read"],
  "Somente rascunho privado, sem alterar o cronograma.",
  undefined,
  "Máximo de páginas",
);
auto(
  "documents",
  "contract.draft",
  undefined,
  "Importar contrato como rascunho",
  ["documents.read"],
  "Somente rascunho privado com páginas autorizadas. Aplicar exige aprovação.",
  undefined,
  "Máximo de páginas",
);
auto(
  "changes",
  "amendment.draft",
  "finance.change.add",
  "Criar aditivo em rascunho",
  ["changes.read", "documents.read"],
  "Contrato vigente e valores comprovados, sem publicação.",
  undefined,
  "Máximo de dias",
  true,
);
auto(
  "plan",
  "task.create",
  "plan.task.save",
  "Criar tarefa",
  ["tasks.read", "phases.read"],
  "Etapa existente, sem dependências, avanço ou atribuição.",
  "Etapas",
  "Duração máxima em dias",
);
auto(
  "plan",
  "task.update",
  "plan.task.save",
  "Editar tarefa",
  ["tasks.read", "phases.read"],
  "Nome e datas de tarefa não iniciada. Atrasos exigem permissão própria.",
  "Etapas",
  "Deslocamento máximo em dias",
);
auto(
  "schedule",
  "task.delay",
  "plan.task.delay",
  "Registrar atraso",
  ["tasks.read", "schedule.read"],
  "Sem ultrapassar o prazo da obra, deslocar sucessoras ou gerar conflito.",
  "Etapas",
  "Atraso máximo em dias",
);
auto(
  "plan",
  "task.progress.increase",
  "plan.task.progress",
  "Aumentar avanço",
  ["tasks.read"],
  "Percentual explícito e tarefa desbloqueada. Confira o impacto na área do cliente.",
  "Remetentes",
  "Aumento máximo em pontos percentuais",
);
auto(
  "diary",
  "diary.private",
  "site.note",
  "Criar registro privado",
  [],
  "Texto de campo sem anexos, mantido privado.",
  undefined,
  "Dias anteriores ao registro",
);
auto(
  "inbox",
  "followup.create",
  undefined,
  "Criar providência",
  ["followups.read"],
  "Pendência privada comprovada e ainda não registrada.",
  "Categorias",
);
auto(
  "inbox",
  "reminder.create",
  undefined,
  "Criar lembrete",
  ["followups.read"],
  "Providência com vencimento expresso e sem aviso externo.",
  undefined,
  "Antecedência máxima em dias",
);

function review(page: Page, key: string, name: string, command: string | undefined = key) {
  capabilities.push({
    key,
    label: name,
    page,
    level: "review",
    command: command || undefined,
    fields: base,
    requires: [],
  });
}
review("portfolio", "project.new", "Criar obra");
review("portfolio", "project.edit", "Editar obra");
for (const [type, name] of [
  ["room", "ambiente"],
  ["phase", "etapa"],
  ["service", "serviço"],
]) {
  for (const [intent, action] of [
    ["create", "Criar"],
    ["edit", "Editar"],
  ]) {
    review("plan", `${type}.${intent}`, `${action} ${name}`, `plan.${type}.save`);
  }
}
review("plan", "task.progress.decrease", "Reduzir avanço", "plan.task.progress");
review("plan", "task.assign", "Alterar alocação da tarefa", "plan.task.save");
review("plan", "task.dependencies", "Alterar dependências", "plan.task.save");
review("team", "worker.edit", "Editar profissional", "plan.worker.save");
review("team", "worker.hire", "Confirmar contratação", "plan.worker.save");
review("team", "work.other", "Registrar outras medições", "plan.worker.log");
review("materials", "supplier.edit", "Editar fornecedor", "plan.supplier.save");
review("materials", "material.edit", "Editar material", "plan.material.save");
review("materials", "quote.edit", "Revisar cotação", "plan.quote.answer");
review("materials", "plan.quote.request", "Registrar solicitação de cotação");
review("materials", "plan.order.create", "Registrar pedido");
review("materials", "plan.order.reschedule", "Reagendar entrega");
review("materials", "material.consume", "Registrar consumo", "plan.material.move");
review("materials", "material.return", "Registrar devolução", "plan.material.move");
review("budget", "finance.line.add", "Criar item do orçamento");
review("budget", "finance.line.edit", "Editar item do orçamento");
review("budget", "finance.line.remove", "Remover item do orçamento");
review("budget", "finance.import", "Importar custos");
review("budget", "proposal.draft", "Preparar proposta", "");
review("finance", "finance.bill.incurred", "Marcar despesa realizada");
review("finance", "finance.bill.cancel", "Cancelar despesa");
review("finance", "finance.milestone", "Criar parcela");
review("finance", "finance.milestone.cancel", "Cancelar parcela");
review("finance", "payment.in", "Registrar recebimento", "finance.payment");
review("finance", "payment.out", "Registrar pagamento", "finance.payment");
review("finance", "reconcile.split", "Dividir lançamento", "finance.reconcile");
review("finance", "finance.reverse", "Estornar baixa");
review("finance", "finance.transfer", "Transferir lançamento para outra obra");
review("finance", "automation.move", "Mover movimento na fila");
review("changes", "finance.change.edit", "Editar aditivo");
review("diary", "diary.attach", "Registrar diário com anexos", "site.note");
review("diary", "site.publish", "Publicar registro");
review("diary", "site.unpublish", "Remover publicação", "site.publish");
review("handover", "site.resolve", "Resolver pendência");
review("inbox", "ai.import", "Importar seleção");
review("inbox", "ai.triage", "Aplicar triagem");
review("inbox", "ai.reclassify", "Reclassificar sugestão");
review("inbox", "ai.finish", "Concluir providência");
review("inbox", "automation.dismiss", "Dispensar anexo");
review("inbox", "automation.skip", "Ignorar item da fila");
review("assistant", "ai.plan", "Aplicar plano");
capabilities.push({
  page: "documents",
  key: "contract.apply",
  label: "Encaminhar contrato para aplicação",
  description: "Abre o rascunho selecionado para conferência. Só o responsável aplica as alterações.",
  level: "review",
  fields: ["expires", "startTime", "endTime"],
  requires: ["documents.read"],
});

function human(page: Page, key: string, name: string, command = key) {
  capabilities.push({
    page,
    key,
    label: name,
    level: "human",
    command: command || undefined,
    requires: [],
    fields: [],
  });
}
human("budget", "finance.propose", "Publicar proposta");
human("budget", "finance.approve", "Aprovar proposta");
human("budget", "finance.reject", "Recusar proposta");
human("budget", "contract.accept", "Registrar contrato assinado", "");
human("changes", "finance.change.publish", "Publicar aditivo");
human("changes", "finance.change.decide", "Decidir aditivo");
human("handover", "site.handover", "Entregar obra");
human("inbox", "ai.confirm", "Confirmar sugestão");
human("inbox", "ai.reject", "Recusar sugestão");
human("reports", "portal.share", "Administrar link do cliente", "");
human("reports", "portal.decide", "Responder como cliente", "");
human("documents", "file.upload", "Enviar arquivo local", "");
human("connections", "connection.bind", "Vincular conversa");
human("connections", "connection.remove", "Desvincular conversa");
human("connections", "connection.account", "Selecionar conta");
human("connections", "automation.rules", "Configurar fontes");
human("connections", "automation.reset", "Reiniciar coleta");
human("connections", "operator.settings", "Gerenciar permissões", "");
human("settings", "automation.defaults", "Alterar padrões de automação");
human("settings", "workspace.edit", "Editar dados da empresa");
for (const [key, name] of [
  ["agent.collect", "Coleta agendada"],
  ["agent.expire", "Expiração de evidências"],
  ["agent.audit", "Registro de decisões"],
]) {
  capabilities.push({ page: "settings", key, label: name, level: "internal", requires: [], fields: [] });
}

capabilities.push(...calculationGrants);
const registry = new Map(capabilities.map((c) => [c.key, c]));
export function validateRule(key: string, input: unknown): Rule {
  const rule = ruleSchema.parse(input);
  const cap = registry.get(key);
  if (
    !cap ||
    cap.level === "human" ||
    cap.level === "internal" ||
    !(rule.mode === "off" || rule.mode === cap.level || (rule.mode === "review" && cap.level === "auto")) ||
    Object.keys(rule).some((k) => k !== "mode" && !cap.fields.includes(k as RuleField))
  )
    throw Error("Permissão indisponível.");
  if (
    (rule.startTime === undefined) !== (rule.endTime === undefined) ||
    (rule.startTime !== undefined && rule.startTime === rule.endTime)
  )
    throw Error("Informe o início e o fim em horários diferentes.");
  if (rule.mode === "auto") {
    for (const k of cap.fields) {
      if (["dailyLimit", "amountLimit", "dailyAmount", "maxQuantity"].includes(k) && rule[k] === undefined)
        throw Error("Informe os limites da ação.");
    }
    if (
      (key === "work.day" && (rule.maxQuantity ?? 0) > 1) ||
      (key === "task.progress.increase" && (rule.maxQuantity ?? 0) > 100)
    )
      throw Error("Quantidade acima do limite permitido.");
  }
  return rule;
}
export function permission(key: string, rules: Rules, today: string, scheduled = false): Rule["mode"] {
  const rule = Object.hasOwn(rules, key) ? rules[key] : undefined;
  if (!rule || rule.mode === "off" || (rule.expires && rule.expires < today) || (scheduled && !rule.scheduled))
    return "off";
  try {
    validateRule(key, rule);
  } catch {
    return "off";
  }
  const cap = registry.get(key);
  if (!cap || cap.requires.some((k) => permission(k, rules, today, scheduled) !== "read")) return "off";
  const sections = cap.calculation?.sections;
  if (sections && !permittedSections(sections, (k) => permission(k, rules, today, scheduled) === "read").length)
    return "off";
  return rule.mode;
}

const clock = new Intl.DateTimeFormat("pt-BR", {
  timeZone: jobTimeZone,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
// Evaluate against a caller-supplied instant on both server and UI. Closing time
// is exclusive. Overnight intervals cross the local day, never the expiry date.
export function effectiveRules(rules: Rules, time: number): Rules {
  if (!Number.isFinite(time)) return {};
  const now = clock.format(time);
  return Object.fromEntries(
    Object.entries(rules).filter(([, rule]) => {
      const { startTime: start, endTime: end } = rule;
      if (start === undefined && end === undefined) return true;
      if (!start || !end || start === end) return false;
      return start < end ? start <= now && now < end : start <= now || now < end;
    }),
  );
}
