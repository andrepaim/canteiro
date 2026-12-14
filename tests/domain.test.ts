import fc from "fast-check";
import { expect, it } from "vitest";
import { brl, cents, day, distance, isoDate, label, money, shift } from "../src/domain/common.ts";
import { portal } from "../src/domain/portal.ts";
import { applyOwner } from "../src/domain/workspace.ts";
import { apply } from "../src/site/model.ts";
import { fixture } from "./fixture.ts";

it("accepts exact currency, rejects ambiguity, and round trips centavos", () => {
  fc.assert(fc.property(fc.integer({ min: 0, max: 999999999999 }), (n) => money(brl(n)) === n));
  expect(brl(101)).toMatch(/^R\$\s1,01$/);
  for (const [input, value] of [
    ["  R$   1.000,05 ", 100005],
    ["1.000", 100000],
    [" 1 ", 100],
    ["000,1", 10],
    ["1.23", 123],
    ["123.1", 12310],
    ["1,09", 109],
    ["0,00", 0],
    ["1.200.000", 120000000],
    ["9999,05", 999905],
    ["9.999.999.999,99", 999999999999],
  ] as const)
    expect(money(input)).toBe(value);
  for (const text of [
    "R$",
    "R$R$1",
    "1R$",
    "-1",
    "+1",
    "",
    ",2",
    ".5",
    "1.2,3",
    "1000.000",
    "1,000",
    "1,1,2",
    "1.00.000",
    "4a2",
    "2,0e1",
    "1.0.00",
    "10.000.000.000,00",
    "1,",
    "2.",
    "1 2",
    "1..000",
    "3.0000",
  ])
    expect(() => money(text), text).toThrow();
  for (const x of [-1, 0.5, 1e12, Infinity]) expect(cents.safeParse(x).success).toBe(false);
  expect(() => money("abc")).toThrow("Confira o valor em reais.");
});
it("keeps Gregorian calendar days across leap days and years", () => {
  expect(day("")).toBe("—");
  expect(day("2024-02-29")).toBe("29/02/2024");
  expect(shift("2024-02-28", 2)).toBe("2024-03-01");
  expect(shift("2024-01-01", -1)).toBe("2023-12-31");
  expect(distance("2024-02-28", "2024-03-01")).toBe(2);
  for (const date of ["1900-01-01", "2199-12-31"]) expect(isoDate.parse(date)).toBe(date);
  for (const date of ["1899-12-31", "2200-01-01"])
    expect(() => isoDate.parse(date)).toThrow(/Data fora do período permitido/);
  expect(isoDate.safeParse("2026-02-29").success).toBe(false);
  expect(label.parse(" abc ")).toBe("abc");
  expect(() => label.parse("  ")).toThrow();
  expect(label.parse("a".repeat(180))).toHaveLength(180);
  expect(() => label.parse("a".repeat(181))).toThrow();
});
it("serializes only the explicit public projection, including selected attachments and guarantees", () => {
  const ctx = fixture(true),
    p = ctx.project;
  p.files = ["hidden", "public"].map((id) => ({ id, name: id + ".jpg", mime: "image/jpeg", size: 87, day: ctx.today }));
  for (const published of [true, false]) {
    apply(ctx, "site.warranty", {
      published,
      title: "Manual",
      provider: "Equipe",
      until: "2027-01-01",
      reminder: "2026-12-01",
      files: [published ? "public" : "hidden"],
    });
  }
  p.site.notes.reverse();
  const report = portal(p, "Empresa");
  expect(report).toMatchObject({
    business: "Empresa",
    name: p.name,
    client: p.client,
    status: p.status,
    start: p.start,
    end: p.end,
    handover: "",
    progress: 42,
    finance: { price: 13027140 },
  });
  expect(report.phases[0]).toEqual({ name: "Demolição", start: p.start, end: shift(p.start, 7), progress: 100 });
  expect(report.notes).toEqual(
    p.site.notes
      .filter((n) => n.published)
      .reverse()
      .map(({ day, text, next, files }) => ({ day, text, next, files })),
  );
  expect(report.warranties).toEqual([
    { title: "Manual", provider: "Equipe", until: "2027-01-01", reminder: "2026-12-01", files: ["public"] },
  ]);
  expect(report.files).toEqual([{ id: "public", name: "public.jpg", mime: "image/jpeg" }]);
});
it("withdraws a stale quote when the project or business heading changes", () => {
  const ctx = fixture();
  const apply = (type: string, data: unknown) => applyOwner(ctx.workspace, ctx.project.id, type, data, ctx);
  apply("finance.line.add", {
    name: "Pintura",
    mode: "fixed",
    quantity: 1,
    unit: "sala",
    unitCost: 200,
    unitPrice: 300,
  });
  const propose = () => apply("finance.propose", { terms: "Na entrega", due: ctx.project.end });
  propose();
  apply("project.edit", { ...ctx.project, name: "Nova obra" });
  expect(ctx.project.finance.proposals.at(-1)?.status).toBe("Substituída");
  propose();
  apply("workspace.edit", { business: "Empresa 2", opening: 0 });
  expect(ctx.project.finance.proposals.at(-1)?.status).toBe("Substituída");
  ctx.project.site.handoverDay = ctx.today;
  expect(() => apply("project.edit", { ...ctx.project, start: shift(ctx.today, 1) })).toThrow(/depois da entrega/);
});
