import type { Project, Workspace } from "../../domain/types.ts";
import { accounts } from "../../finance/accounting.ts";
import { materials, tasks } from "../../planning/model.ts";
import type { Intent } from "./intents.ts";
import {
  advances,
  cashForecast,
  dueBills,
  dueDate,
  dueTasks,
  financeAlerts,
  financialPosition,
  planningAlerts,
  progress,
  receivedQuantity,
  siteAlerts,
} from "./queries.ts";

// This adapter is for an authenticated owner with the whole workspace in hand.
// Operator tools call individual queries only after constructing their scoped inputs.
export function calculate(intent: Intent, p: Project, workspace: Workspace, today: string) {
  const { operation } = intent;
  switch (operation) {
    case "due": {
      const through = dueDate(today, intent.through);
      return {
        operation,
        through,
        tasks: dueTasks(tasks(p), through).map(({ id, name, end, progress, owner }) => ({
          id,
          name,
          end,
          progress,
          owner,
        })),
        bills: dueBills(accounts(p), through).map(({ id, name, due, direction, open }) => ({
          id,
          name,
          due,
          direction,
          open,
        })),
      };
    }
    case "cashForecast":
      return { operation, ...cashForecast(p, today) };
    case "advances":
      return { operation, ...advances(intent.scope === "company" ? workspace.projects : [p]) };
    case "financialPosition":
      return { operation, totals: financialPosition(p) };
    case "alerts":
      return {
        operation,
        alerts: [
          ...planningAlerts(p, workspace, today),
          ...financeAlerts(p, workspace, today),
          ...siteAlerts(p, today),
        ],
      };
    case "materials":
      return {
        operation,
        materials: materials(p).map((m) => ({
          id: m.id,
          name: m.name,
          quantity: m.quantity,
          unit: m.unit,
          expected: m.order?.expected,
          received: receivedQuantity(m),
        })),
      };
    case "progress":
      return {
        operation,
        progress: progress(p),
        tasks: tasks(p).map(({ id, name, end, progress, owner }) => ({ id, name, end, progress, owner })),
      };
    case "unknown":
      return { operation };
  }
}
export type Facts = ReturnType<typeof calculate>;
