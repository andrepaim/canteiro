import { shift } from "../domain/common.ts";
import type { Context } from "../domain/types.ts";
import { saveTask } from "./calendar.ts";
import { applyResources, saveMaterial, saveWorker } from "./resources.ts";
import type { Task, Worker } from "./rules.ts";

export function seed(ctx: Context): void {
  const { project: p, id } = ctx;
  const delivered = p.status === "Entregue";
  const d = (n: number) => shift(p.start, n);
  const plan = p.planning;
  const [kitchen, living, laundry] = ["Cozinha", "Sala de estar", "Área de serviço"].map((name) => ({
    name,
    id: id(),
  }));
  plan.rooms.push(kitchen, living, laundry);
  const windows = [
    ["Demolição", 0, 7],
    ["Alvenaria", 8, 21],
    ["Hidráulica", 22, 37],
    ["Elétrica", 24, 40],
    ["Revestimentos", 41, 69],
    ["Acabamento", 58, 84],
  ] as const;
  const phases = windows.map(([name, a, b]) => ({ id: id(), name, start: d(a), end: d(b) }));
  plan.phases.push(...phases);
  const friday = 35 + ((5 - new Date(d(35)).getUTCDay() + 7) % 7);
  function hire(
    name: string,
    role: string,
    phase: number,
    rate: number,
    quantity: number,
    due: number,
    start: number,
    worked: number,
  ) {
    const daily = quantity > 1;
    const w = saveWorker(ctx, {
      name,
      role,
      phaseId: phases[phase].id,
      kind: daily ? "Equipe" : "Terceirizado",
      basis: daily ? "Diária" : "Empreitada",
      unit: daily ? "dia" : "empreitada",
      rate: rate * 100,
      quantity,
      due: d(due),
      hired: delivered || phase !== 5,
    });
    const count = delivered ? quantity : worked;
    for (let i = 0; i < count; i++) {
      const day = d(start + i + Math.floor(i / 6));
      applyResources({ ...ctx, today: day }, "plan.worker.log", {
        workerId: w.id,
        day,
        quantity: daily ? 1 : count,
        note: daily ? "" : "Medição de serviço",
      });
    }
    return w;
  }
  const mason = hire("Rafael Martins", "Pedreiro", 1, 450, 42, friday, 0, 26);
  const plumber = hire("Água Clara Instalações", "Instalação hidráulica", 2, 12500, 1, 42, 34, 0.6);
  const electrician = hire("Lúcia Fernandes", "Eletricista", 3, 380, 15, 43, 24, 7);
  const painter = hire("Cor & Cal", "Pintura e acabamento", 5, 9200, 1, 84, 83, 0);
  function work(
    i: number,
    roomId: string,
    scope: string,
    name: string,
    w: Worker,
    a: number,
    b: number,
    progress: number,
    previous?: Task,
  ): Task {
    const phaseId = phases[i].id;
    const service = { name: scope, id: id(), roomId, phaseId };
    plan.services.push(service);
    return saveTask(ctx, {
      name,
      phaseId,
      serviceId: service.id,
      roomId,
      workerId: w.id,
      start: d(a),
      end: d(b),
      progress: delivered ? 100 : progress,
      dependencies: previous ? [previous.id] : [],
    });
  }
  const protect = work(0, living.id, "Preparação", "Proteger pisos e esquadrias", mason, 0, 2, 100);
  const removal = work(0, kitchen.id, "Desmontagem", "Remover bancadas e revestimentos", mason, 3, 7, 100, protect);
  const wall = work(1, kitchen.id, "Vedação", "Levantar meia parede", mason, 8, 13, 100, removal);
  const plaster = work(1, laundry.id, "Regularização", "Nivelar paredes e contrapiso", mason, 14, 21, 100, wall);
  const plumbing = work(2, kitchen.id, "Rede de água", "Passar água e esgoto", plumber, 22, 29, 100, plaster);
  const test = work(2, laundry.id, "Inspeção", "Testar estanqueidade da rede", plumber, 30, 37, 50, plumbing);
  const circuits = work(3, living.id, "Infraestrutura", "Distribuir circuitos", electrician, 24, 30, 100, plaster);
  const lights = work(3, kitchen.id, "Iluminação", "Instalar pontos de luz", electrician, 31, 40, 57, circuits);
  const floor = work(4, kitchen.id, "Pisos", "Assentar porcelanato", mason, 41, 54, 0, test);
  const tiling = work(4, laundry.id, "Paredes", "Aplicar azulejos e rejunte", mason, 55, 69, 0, floor);
  work(5, living.id, "Pintura", "Pintar paredes e teto", painter, 58, 69, 0, lights);
  work(5, "", "Arremate", "Finalizar rodapés e retoques", painter, 70, 84, 0, tiling);

  const suppliers = ["Casa do Construtor", "Depósito Vila Nova", "Piso & Pedra", "Elétrica Oeste"].map((name) => ({
    name,
    id: id(),
    contact: "",
  }));
  plan.suppliers.push(...suppliers);
  function purchase(
    name: string,
    unit: string,
    quantity: number,
    price: number,
    phase: number,
    vendor: number,
    expected: number,
    received: number,
    used: number,
  ) {
    const m = saveMaterial(ctx, {
      name,
      unit,
      quantity,
      unitCost: price * 100,
      phaseId: phases[phase].id,
      reimbursable: phase === 0,
    });
    const when = d(Math.max(0, expected - 8));
    const send = (type: string, input: Record<string, unknown>, today = when) =>
      applyResources({ ...ctx, today }, `plan.${type}`, { materialId: m.id, ...input });
    for (const v of [vendor, (vendor + 1) % suppliers.length]) {
      send("quote.request", { supplierId: suppliers[v].id });
      const q = m.quotes.at(-1);
      send("quote.answer", {
        quoteId: q?.id,
        unitCost: Math.round(price * (v === vendor ? 100 : 108)),
        expected: d(expected),
      });
    }
    if (!delivered && phase === 5) return;
    send("order.create", { quoteId: m.quotes[0].id, expected: d(expected), due: d(expected + 10) });
    if (delivered || received)
      send(
        "material.move",
        { kind: "Recebimento", quantity: delivered ? quantity : received, day: d(expected) },
        d(expected),
      );
    if (delivered || used)
      send(
        "material.move",
        { kind: "Consumo", quantity: delivered ? quantity : used, day: d(expected + 1) },
        d(expected + 1),
      );
  }
  purchase("Caçamba de entulho", "un", 4, 650, 0, 0, 1, 4, 4);
  purchase("Argamassa AC III", "saco", 120, 37.5, 1, 1, 9, 120, 80);
  purchase("Bloco cerâmico", "un", 1100, 5, 1, 1, 8, 1100, 1060);
  purchase("Tubos e conexões", "lote", 1, 6900, 2, 1, 22, 1, 1);
  purchase("Cabo flexível", "rolo", 12, 620, 3, 3, 23, 12, 6);
  purchase("Porcelanato acetinado", "m²", 110, 137, 4, 2, 34, 0, 0);
  purchase("Tinta acrílica", "lata", 18, 445, 5, 0, delivered ? 57 : 43, 0, 0);
}
