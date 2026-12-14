import { expect, test } from "@playwright/test";

test("concilia um débito dividido com mensagem e estorna as duas partes", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByLabel("Trocar obra").first()).toBeAttached();
  const projectId = await page.evaluate(async () => {
    let state = await (await fetch("/api/workspace")).json();
    const day = state.today;
    let id = "";
    async function command(type: string, data: unknown) {
      const result = await fetch("/api/command", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: id,
          key: crypto.randomUUID(),
          revision: state.workspace.revision,
          type,
          data,
        }),
      });
      if (!result.ok) throw Error(`Falha na preparação da obra de teste ${type} ${result.status}`);
      state = await result.json();
      id = state.selected;
    }
    await command("project.new", {
      name: "Conciliação do Galpão",
      client: "Cliente de teste",
      address: "",
      description: "",
      status: "Em andamento",
      start: day,
      end: day,
    });
    const party = "Materiais da Vila";
    for (const [name, amount] of [
      ["Tinta azul", 5000],
      ["Fita adesiva", 3000],
    ])
      await command("finance.bill.add", { name, party, amount, due: day });
    const ref = "saldo:exemplo-80";
    const origin = "Saldo";
    await command("ai.triage", {
      messages: [
        { origin: "WhatsApp", ref: "wa:teste", author: party, day, text: "Recebemos R$ 80,00 pelas duas compras." },
      ],
      items: [
        {
          origin,
          ref,
          author: party,
          day,
          text: "Pagamento de teste",
          suggestion: {
            kind: "payment",
            direction: "out",
            amount: 8000,
            day,
            party,
            memo: "Duas compras",
            sourceId: ref,
          },
        },
      ],
      replace: [],
    });
    return id;
  });
  await page.goto(`/#obra/${projectId}/finance`);
  await page.reload();
  await page.setViewportSize({ width: 375, height: 840 });
  await page.getByRole("button", { name: "Conferir movimento" }).click();
  const modal = page.getByRole("dialog");
  await expect(modal.getByLabel("Valor 1")).toHaveValue("50,00");
  await expect(modal.getByLabel("Valor 2")).toHaveValue("30,00");
  const save = modal.getByRole("button", { name: "Confirmar conciliação" });
  await modal.getByLabel("Valor 1").fill("49,99");
  await expect(save).toBeDisabled();
  await modal.getByLabel("Valor 1").fill("50,00");
  await modal.getByLabel(/WhatsApp.*Materiais da Vila/).check();
  expect(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await save.click();
  await expect(modal).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: "Extrato", exact: true }).click();
  await page
    .getByText(/Conciliação · 2 contas/)
    .first()
    .click();
  await expect(page.getByText(/pelas duas compras/).first()).toBeVisible();
  await page.getByRole("button", { name: "Estornar", exact: true }).first().click();
  await expect(modal).toContainText("todas as 2 partes");
  await modal.getByLabel("Motivo").fill("Correção de teste");
  await modal.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(page.getByText(/Estorno em/)).toHaveCount(2);
});
