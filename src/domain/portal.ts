import { clientFinance } from "../finance/model.ts";
import { phases, progress } from "../planning/model.ts";
import { shareable } from "../site/model.ts";
import type { Project } from "./types.ts";

/** Whitelist the report. Never serialize an owner project to a guest. */
export function portal(p: Project, business: string) {
  const permitted = new Set(shareable(p));
  return {
    business,
    name: p.name,
    client: p.client,
    status: p.status,
    start: p.start,
    end: p.end,
    handover: p.site.handoverDay,
    progress: progress(p),
    phases: phases(p).map(({ name, start, end, progress }) => ({ name, start, end, progress })),
    finance: clientFinance(p),
    notes: p.site.notes
      .filter((n) => n.published)
      .map(({ day, text, files, next }) => ({ day, text, files, next }))
      .sort((a, b) => b.day.localeCompare(a.day)),
    warranties: p.site.warranties
      .filter((w) => w.published)
      .map(({ title, provider, until, reminder, files }) => ({ title, provider, until, reminder, files })),
    files: p.files.filter((f) => permitted.has(f.id)).map(({ id, name, mime }) => ({ id, name, mime })),
  };
}
export type Portal = ReturnType<typeof portal>;
