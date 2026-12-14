import { z } from "zod";
import { centavos } from "../../vendor/work-ledger/src/core/money.ts";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export const brl = (value: number) => currency.format(centavos(value) / 100);
export const cents = z.number().int().min(0).max(999_999_999_999);
export const isoDate = z.iso
  .date()
  .refine((value) => value >= "1900-01-01" && value <= "2199-12-31", "Data fora do período permitido.");
export const label = z.string().trim().min(1).max(180);
export function money(text: string): number {
  const input = text.trim().replace(/^R\$\s*/, "");
  if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$|^\d+\.\d{1,2}$/.test(input))
    throw Error("Confira o valor em reais.");
  const decimal = input.includes(",") || /\.\d{3}$/.test(input) ? input.replaceAll(".", "").replace(",", ".") : input;
  const [whole, fraction = ""] = decimal.split(".");
  return cents.parse(Number(whole) * 100 + Number(fraction.padEnd(2, "0")));
}
export const day = (date: string) => (date ? date.split("-").reverse().join("/") : "—");
export const shift = (date: string, days: number) =>
  new Date(Date.parse(date + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
export const distance = (start: string, end: string) => Math.round((Date.parse(end) - Date.parse(start)) / 86400000);
