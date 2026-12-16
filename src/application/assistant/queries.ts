import { shift } from "../../domain/common.ts";
import type { Project } from "../../domain/types.ts";
import { summary as financialPosition } from "../../finance/accounting.ts";
import { total } from "../../finance/contracts.ts";
import { alerts as financeAlerts, forecast } from "../../finance/insights.ts";
import { progress } from "../../planning/calendar.ts";
import { alerts as planningAlerts } from "../../planning/model.ts";
import { inventory } from "../../planning/resources.ts";
import type { Material } from "../../planning/rules.ts";
import { alerts as siteAlerts } from "../../site/model.ts";
import { type Through, throughOptions } from "./intents.ts";

export { financeAlerts, financialPosition, planningAlerts, progress, siteAlerts, type Through, throughOptions };

export function dueDate(today: string, through: Through) {
  switch (through) {
    case "today":
      return today;
    case "tomorrow":
      return shift(today, 1);
    case "week":
      return shift(today, 6);
    default: {
      const period = throughOptions.indexOf(through);
      if (period < 0) throw Error("Prazo inválido.");
      return shift(today, (period - new Date(`${today}T12:00:00Z`).getUTCDay() + 7) % 7);
    }
  }
}

// Select only the rows provided by the calling adapter. In particular, a task-only
// question never needs any account data, even to decide whether a section is empty.
export function dueTasks<T extends { progress: number; end: string }>(rows: readonly T[], end: string): T[] {
  return rows.filter((t) => t.progress < 100 && t.end <= end).sort((a, b) => a.end.localeCompare(b.end));
}
export function dueBills<T extends { due: string; open: number }>(rows: readonly T[], end: string): T[] {
  return rows.filter((c) => c.due && c.due <= end && c.open > 0);
}

export function cashForecast(project: Project, today: string) {
  const { incoming, outgoing } = forecast(project, today, 30);
  return { incoming, outgoing, net: incoming - outgoing };
}

export function advances(selected: readonly Project[]) {
  const projects = selected.map((p) => ({ id: p.id, name: p.name, advanced: financialPosition(p).advanced }));
  return { projects, total: total(projects.map((p) => p.advanced)) };
}

export function receivedQuantity(material: Material) {
  return inventory(material).delivered;
}
