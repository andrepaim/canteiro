import { z } from "zod";
import { day, isoDate, label, shift } from "../domain/common.ts";
import type { Alert, Context, Project } from "../domain/types.ts";

const detail = z.string().trim().min(1).max(4000);
const files = z.array(label).max(20).default([]);
const note = z.object({
  day: isoDate,
  text: detail,
  files,
  published: z.boolean(),
  next: z.string().trim().max(2000).default(""),
  phaseId: z.string().max(100).default(""),
});
const problem = z.object({
  title: label,
  detail,
  owner: z.string().trim().max(180).default(""),
  due: z.union([isoDate, z.literal("")]).default(""),
  files,
});
const warranty = z.object({
  title: label,
  provider: label,
  until: isoDate,
  reminder: z.union([isoDate, z.literal("")]).default(""),
  files,
  published: z.boolean(),
});
const acceptance = z.object({ day: isoDate, evidence: detail, files });
type Identified = { id: string };
export type Site = {
  notes: (z.infer<typeof note> & Identified)[];
  issues: (z.infer<typeof problem> &
    Identified & { day: string; resolution: string; resolved: string; aftercare: boolean })[];
  warranties: (z.infer<typeof warranty> & Identified)[];
  handoverDay: string;
  acceptance: z.infer<typeof acceptance> | null;
};
export function empty(): Site {
  return { notes: [], issues: [], warranties: [], handoverDay: "", acceptance: null };
}
export function seed(ctx: Context): void {
  const { project: p, today } = ctx;
  if (p.status === "Entregue") {
    p.site.handoverDay = p.end;
    p.site.acceptance = { day: p.end, evidence: "Vistoria concluída com o cliente.", files: [] };
    return;
  }
  for (const [days, text, next, published] of [
    [
      0,
      "Conferência dos pontos de água da cozinha. A equipe concluiu a passagem das tubulações.",
      "Conferir a pressão antes de fechar a parede.",
      true,
    ],
    [-2, "Visita à loja de revestimentos. Falta confirmar o acabamento do piso.", "Pedir a amostra à loja.", false],
    [
      -4,
      "A alvenaria da área de serviço está concluída. A frente de trabalho foi liberada para as instalações.",
      "Iniciar a hidráulica.",
      true,
    ],
  ] as const)
    apply(ctx, "site.note", { day: shift(today, days), text, next, published });
  apply(ctx, "site.issue", {
    title: "Definir acabamento do piso",
    owner: p.client,
    due: shift(today, 1),
    detail: "Aguardando a escolha entre acetinado e natural para liberar a compra.",
  });
}
function checkFiles(project: Project, ids: string[]) {
  if (ids.some((id) => !project.files.some((file) => file.id === id)))
    throw Error("Arquivo não encontrado nesta obra.");
}
export function issue(ctx: Context, title: string, detail: string) {
  apply(ctx, "site.issue", { title, detail });
}
export function apply(ctx: Context, type: string, data: unknown): void {
  const { project: p, today, id } = ctx;
  const s = p.site;
  switch (type) {
    case "site.note": {
      const entry = note.parse(data);
      checkFiles(p, entry.files);
      if (entry.day > today) throw Error("O registro deve ser de hoje ou de um dia anterior.");
      s.notes.push({ ...entry, id: id() });
      break;
    }
    case "site.publish": {
      const v = z.object({ id: label, published: z.boolean() }).parse(data);
      const entry = [...s.notes, ...s.warranties].find((x) => x.id === v.id);
      if (!entry) throw Error("Registro não encontrado.");
      entry.published = v.published;
      break;
    }
    case "site.issue": {
      const spec = problem.parse(data);
      checkFiles(p, spec.files);
      s.issues.push({
        ...spec,
        id: id(),
        day: today,
        resolution: "",
        resolved: "",
        aftercare: p.status === "Entregue",
      });
      break;
    }
    case "site.resolve": {
      const v = z.object({ id: label, resolution: detail }).parse(data);
      const row = s.issues.find((x) => x.id === v.id && !x.resolved);
      if (!row) throw Error("Pendência indisponível.");
      row.resolution = v.resolution;
      row.resolved = today;
      break;
    }
    case "site.warranty": {
      const v = warranty.parse(data);
      checkFiles(p, v.files);
      if (v.reminder && v.reminder > v.until) throw Error("A revisão deve ocorrer até o vencimento.");
      s.warranties.push({ ...v, id: id() });
      break;
    }
    case "site.handover": {
      const v = acceptance.parse(data);
      checkFiles(p, v.files);
      if (v.day > today || v.day < p.start) throw Error("Confira a data da entrega.");
      if (s.handoverDay || s.issues.some((i) => !i.resolved))
        throw Error("Confira as pendências e o estado da entrega.");
      s.handoverDay = v.day;
      s.acceptance = v;
      p.status = "Entregue";
      break;
    }
    default:
      throw Error("Operação de obra desconhecida.");
  }
}
export function shareable(project: Project): string[] {
  return [
    ...new Set([...project.site.notes, ...project.site.warranties].filter((x) => x.published).flatMap((x) => x.files)),
  ];
}
export function alerts(p: Project, today: string): Alert[] {
  const items: Alert[] = p.site.issues
    .filter((x) => !x.resolved)
    .map((x) => ({
      title: x.title,
      detail: [x.owner, x.due ? day(x.due) : ""].filter(Boolean).join(" · ") || x.detail,
      page: "handover",
      tone: x.due && x.due < today ? "danger" : "warn",
    }));
  for (const f of p.inbox.followups ?? []) {
    if (!f.done && f.due && f.due <= today)
      items.push({
        title: f.title,
        detail: [f.category, f.owner, day(f.due)].filter(Boolean).join(" · "),
        page: "inbox",
        tone: "warn",
      });
  }
  for (const w of p.site.warranties) {
    if (w.reminder && w.reminder <= today && today <= w.until)
      items.push({ title: "Revisão de " + w.title, detail: w.provider, page: "handover", tone: "warn" });
    if (w.until >= today && w.until <= shift(today, 30))
      items.push({ title: "Garantia perto do fim", detail: w.title, page: "handover", tone: "info" });
  }
  return items;
}
