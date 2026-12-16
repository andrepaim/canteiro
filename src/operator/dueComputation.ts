import { z } from "zod";
import { dueBills, dueDate, dueTasks, throughOptions } from "../application/assistant/queries.ts";
import { brl, day } from "../domain/common.ts";
import { accounts } from "../finance/accounting.ts";
import { type Computed, computation } from "./computationTypes.ts";

const schema = z.strictObject({
  through: z.enum(throughOptions),
});

export const dueComputation = computation(schema, ({ scope: { p, today }, reads, sections }, args) => {
  const through = dueDate(today, args.through);
  const tasks = sections.includes("tasks"),
    bills = sections.includes("bills");
  const rows: Computed["rows"] = [];
  // Select before computing. In a tasks-only view even the number of open
  // accounts (or the presence of any account) must remain undisclosed.
  if (tasks)
    for (const task of dueTasks(p.planning.tasks, through)) {
      const name = reads.clean(task.name).slice(0, 240);
      rows.push({
        page: "schedule",
        line: `${day(task.end)} · ${name} (${task.progress}%)`,
        facts: { section: "tasks", name, due: task.end, progress: task.progress },
      });
    }
  if (bills)
    for (const bill of dueBills(accounts(p), through)) {
      const name = reads.clean(bill.name).slice(0, 240);
      rows.push({
        page: "finance",
        line: `${day(bill.due)} · ${name} · ${bill.direction === "in" ? "a receber" : "a pagar"} ${brl(bill.open)}`,
        facts: { section: "bills", name, due: bill.due, direction: bill.direction, openCentavos: bill.open },
      });
    }
  const suffix = tasks && bills ? "" : tasks ? " · Somente tarefas" : " · Somente contas";
  return {
    title: "Até " + day(through) + " · inclui atrasos" + suffix,
    page: tasks ? "schedule" : "finance",
    rows,
    summary: { through, sections, complete: tasks && bills },
  };
});
