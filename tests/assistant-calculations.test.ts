import { expect, it } from "vitest";
import { identify, shortcuts } from "../src/application/assistant/intents.ts";
import { calculate } from "../src/application/assistant/owner.ts";
import { present } from "../src/application/assistant/present.ts";
import { advances, dueBills, dueDate, dueTasks } from "../src/application/assistant/queries.ts";
import { answer } from "../src/inbox/local.ts";
import { fixture } from "./fixture.ts";

it("uses explicit shortcuts and retains free-text question precedence", () => {
  const { project, workspace, today } = fixture(true);
  expect(shortcuts.map((s) => s.intent.operation)).toEqual([
    "due",
    "advances",
    "financialPosition",
    "cashForecast",
    "alerts",
    "progress",
  ]);
  for (const { label, intent } of shortcuts) {
    expect(identify(label)).toEqual(intent);
    const facts = calculate(intent, project, workspace, today);
    expect(present(facts)).toEqual(answer(label, project, workspace, today));
    expect(answer(intent, project, workspace, today)).toEqual(present(facts));
  }
  expect(identify("CAIXA até terça")).toEqual({ operation: "due", through: "tuesday" });
  expect(identify("vencimentos em 30 dias")).toEqual({ operation: "cashForecast" });
  expect(identify("capital da EMPRESA")).toEqual({ operation: "advances", scope: "company" });
  expect(identify("capital da obra")).toEqual({ operation: "advances", scope: "project" });
  expect(identify("pagamento dos materiais")).toEqual({ operation: "financialPosition" });
  expect(identify("problemas na entrega")).toEqual({ operation: "alerts" });
  expect(identify("tarefas de entrega")).toEqual({ operation: "materials" });
  expect(identify("andamento da equipe")).toEqual({ operation: "progress" });
  expect(identify("🏠")).toEqual({ operation: "unknown" });
});

it("selects each deadline section independently and never sorts source records in place", () => {
  const through = dueDate("2026-09-02", "friday");
  expect(through).toBe("2026-09-04");
  const tasks = [
    { end: through, progress: 75 },
    { end: "2026-09-05", progress: 10 },
    { end: "2026-09-01", progress: 90 },
    { end: through, progress: 100 },
  ];
  const bills = [
    { due: through, open: 125000 },
    { due: through, open: 0 },
    { due: "", open: 500 },
    { due: "2026-09-05", open: 300 },
  ];
  const before = structuredClone({ tasks, bills });
  expect(dueTasks(tasks, through)).toEqual([before.tasks[2], before.tasks[0]]);
  expect(dueBills(bills, through)).toEqual([{ due: "2026-09-04", open: 125000 }]);
  expect({ tasks, bills }).toEqual(before);
  expect(dueDate("2026-12-31", "week")).toBe("2027-01-06");
  expect(dueDate("2026-12-31", "tomorrow")).toBe("2027-01-01");
  expect(dueDate("2026-12-31", "today")).toBe("2026-12-31");
  expect(dueDate("2026-09-04", "friday")).toBe("2026-09-04");
  expect(dueDate("2026-09-05", "friday")).toBe("2026-09-11");
});

it("keeps company sums explicit and returns integer forecast facts before localization", () => {
  const { project, workspace, today } = fixture(true);
  workspace.projects.push({ ...structuredClone(project), id: "second", name: "Obra B" });
  expect(advances([project])).toEqual({
    total: 260000,
    projects: [{ id: project.id, name: "Reforma em Pinheiros", advanced: 260000 }],
  });
  const local = calculate({ operation: "advances", scope: "company" }, project, workspace, today);
  expect(local).toMatchObject({ total: 520000 });
  expect(present(local).page).toBe("portfolio");
  expect(calculate({ operation: "cashForecast" }, project, workspace, today)).toEqual({
    operation: "cashForecast",
    incoming: 4168142,
    outgoing: 3686800,
    net: 481342,
  });
  expect(calculate({ operation: "financialPosition" }, project, workspace, today)).toMatchObject({
    totals: { actual: 4620000, paid: 4224200, received: 5210856, margin: 28.1 },
  });
  expect(calculate({ operation: "materials" }, project, workspace, today)).toMatchObject({
    materials: expect.arrayContaining([
      expect.objectContaining({ name: "Argamassa AC III", quantity: 120, received: 120 }),
    ]),
  });
  expect(calculate({ operation: "progress" }, project, workspace, today)).toMatchObject({ progress: 42 });
});
