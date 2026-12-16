import { z } from "zod";
import { applyAutomation, clearReviewed, defaultsSchema, moveTransaction } from "../automation/model.ts";
import { bind } from "../connections/model.ts";
import * as finance from "../finance/model.ts";
import * as inbox from "../inbox/model.ts";
import * as planning from "../planning/model.ts";
import * as site from "../site/model.ts";
import { cents, isoDate, label, shift } from "./common.ts";
import type { Alert, Context, Project, Workspace } from "./types.ts";

const spec = z
  .object({
    name: label,
    client: label,
    address: z.string().trim().max(350),
    start: isoDate,
    end: isoDate,
    description: z.string().trim().max(4000),
    status: z.enum(["Orçamento", "Em andamento", "Pausada"]),
  })
  .refine((p) => p.end >= p.start, "O término não pode vir antes do início.");
function blank(id: string, today: string): Project {
  return {
    id,
    name: "Reforma em Pinheiros",
    client: "Helena Duarte",
    address: "Rua das Acácias, Pinheiros, São Paulo",
    start: shift(today, -35),
    end: shift(today, 49),
    description: "Renovação de apartamento · Cozinha, sala e área de serviço.",
    status: "Em andamento",
    planning: planning.empty(),
    finance: finance.empty(),
    site: site.empty(),
    inbox: inbox.empty(),
    files: [],
  };
}
export function createWorkspace(today: string, id: () => string, seed = false, single = false): Workspace {
  const workspace: Workspace = {
    business: seed ? "Prumo Reformas" : "Minha empresa",
    opening: seed ? 3250000 : 0,
    revision: 0,
    projects: [],
  };
  if (!seed && !single) return workspace;
  const current = blank(id(), today);
  workspace.projects.push(current);
  if (seed) {
    if (!single) {
      const previous = blank(id(), today);
      Object.assign(previous, {
        name: "Apartamento Vila Mariana",
        address: "Vila Mariana, São Paulo",
        client: "Rafael Lima",
        start: shift(today, -216),
        end: shift(today, -131),
        status: "Entregue",
      });
      workspace.projects.push(previous);
    }
    for (const project of workspace.projects) {
      const ref = project.status === "Entregue" ? shift(project.start, 35) : today;
      const ctx: Context = { workspace, project, id, today: ref, now: ref + "T12:00:00.000Z", actor: "owner" };
      planning.seed(ctx);
      finance.seed(ctx);
      site.seed(ctx);
      if (project.status !== "Entregue") inbox.seed(ctx);
    }
  }
  return workspace;
}
export function alerts(p: Project, w: Workspace, today: string): Alert[] {
  const items = [...planning.alerts(p, w, today), ...finance.alerts(p, w, today), ...site.alerts(p, today)];
  const count = inbox.pending(p);
  if (count)
    items.push({ title: "Conferir novas sugestões", detail: count + " para revisar", page: "inbox", tone: "info" });
  const order = { danger: 0, warn: 1, info: 2 };
  return items.sort((a, b) => order[a.tone] - order[b.tone]);
}
export function getProject(w: Workspace, id: string): Project {
  const p = w.projects.find((p) => p.id === id);
  if (!p) throw Error("Obra não encontrada.");
  return p;
}
function withdrawQuote(p: Project) {
  for (const q of p.finance.proposals) if (q.status === "Aguardando") q.status = "Substituída";
}
export function applyOwner(
  workspace: Workspace,
  projectId: string,
  type: string,
  data: unknown,
  clock: Pick<Context, "id" | "today" | "now">,
): string {
  if (type === "automation.defaults") {
    workspace.defaults = defaultsSchema.parse(data);
    return projectId;
  }
  if (type === "workspace.edit") {
    const input = z.object({ business: label, opening: cents }).parse(data);
    if (workspace.business !== input.business) for (const p of workspace.projects) withdrawQuote(p);
    Object.assign(workspace, input);
    return projectId;
  }
  if (type === "project.new") {
    const p = { ...blank(clock.id(), clock.today), ...spec.parse(data) };
    workspace.projects.unshift(p);
    return p.id;
  }
  const project = getProject(workspace, projectId);
  const ctx: Context = { ...clock, project, workspace, actor: "owner" };
  if (type === "project.edit") {
    const shape = spec.parse(data);
    if (project.site.handoverDay && shape.start > project.site.handoverDay)
      throw Error("A obra não pode começar depois da entrega.");
    if ((["name", "client", "address", "start", "end"] as const).some((field) => shape[field] !== project[field]))
      withdrawQuote(project);
    if (project.connections && project.client !== shape.client)
      project.connections.chats = project.connections.chats.filter((c) => c.person !== "client");
    Object.assign(project, shape, { status: project.site.handoverDay ? "Entregue" : shape.status });
  } else if (type.startsWith("plan.")) planning.apply(ctx, type, data);
  else if (type.startsWith("finance.")) finance.apply(ctx, type, data);
  else if (type.startsWith("site.")) {
    if (type === "site.handover" && planning.tasks(project).some((t) => t.progress < 100))
      throw Error("Conclua todas as tarefas antes da entrega.");
    site.apply(ctx, type, data);
  } else if (type === "automation.move") moveTransaction(workspace, project, data);
  else if (type.startsWith("automation.")) applyAutomation(project, type, data);
  else if (type.startsWith("connection.")) bind(project, type, data);
  else if (type.startsWith("ai.")) inbox.apply(ctx, type, data);
  else throw Error("Comando desconhecido.");
  if (type === "finance.propose") delete project.draftProposal;
  if (type === "ai.import" || type === "ai.triage") clearReviewed(workspace, project);
  return project.id;
}
