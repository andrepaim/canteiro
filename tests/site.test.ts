import { expect, it } from "vitest";
import type { Context } from "../src/domain/types.ts";
import { apply, empty, issue, shareable } from "../src/site/model.ts";

function context() {
  let n = 0;
  return {
    id: () => String(++n),
    today: "2026-01-01",
    project: { status: "Em andamento", site: empty(), files: [{ id: "picture" }, { id: "other" }] },
  } as unknown as Context;
}
it("keeps private diary entries and their files away from the client", () => {
  const ctx = context();
  apply(ctx, "site.note", { day: ctx.today, text: "Custo privado", files: ["other"], published: false });
  apply(ctx, "site.note", { day: ctx.today, text: "Entrega", files: ["picture"], published: true });
  expect(shareable(ctx.project)).toEqual(["picture"]);
  expect(() => apply(ctx, "site.note", { day: ctx.today, text: "X", files: ["fora"], published: true })).toThrow();
  apply(ctx, "site.publish", { id: "2", published: false });
  expect(shareable(ctx.project)).toEqual([]);
});
it("requires resolution of outstanding defects and an acceptance record before handover", () => {
  const ctx = context();
  issue(ctx, "Porta", "Trocar maçaneta");
  const receipt = { day: ctx.today, evidence: "Termo assinado", files: [] };
  expect(() => apply(ctx, "site.handover", receipt)).toThrow();
  apply(ctx, "site.resolve", { id: "1", resolution: "Feito" });
  expect(() => apply(ctx, "site.handover", { ...receipt, evidence: " " })).toThrow();
  apply(ctx, "site.handover", receipt);
  expect(ctx.project.status).toBe("Entregue");
  expect(ctx.project.site.handoverDay).toBe(ctx.today);
  expect(() => apply(ctx, "site.handover", receipt)).toThrow();
  issue(ctx, "Retorno", "Ajuste");
  expect(ctx.project.site.issues.at(-1)?.aftercare).toBe(true);
});
