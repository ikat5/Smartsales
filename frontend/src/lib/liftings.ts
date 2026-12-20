export type LiftingRow = {
  product_id: number; sku: string; name: string; case_size: number | null; ptr: number | null;
  cartons: number | null; amount: number | null;
};
/** What the user typed for one product. `amount` is null until they edit it; then the typed amount wins. */
export type Entry = { cartons: string; amount: string | null };
export type LineOut = { product_id: number; cartons: number; amount?: number };

const money = (n: number) => Math.round(n * 100) / 100;
const num = (s: string) => (s.trim() === "" ? NaN : Number(s));

/** Cartons x pieces per carton x trade price; null when the product has no price (the amount must be typed). */
export const priceOf = (r: LiftingRow, cartons: number): number | null =>
  r.case_size && r.ptr ? money(cartons * r.case_size * r.ptr) : null;

/** A saved line: its amount counts as edited only when it differs from the price rule. */
export function entryOf(r: LiftingRow): Entry {
  if (r.cartons == null) return { cartons: "", amount: null };
  const same = r.amount != null && priceOf(r, r.cartons) === r.amount;
  return { cartons: String(r.cartons), amount: same || r.amount == null ? null : String(r.amount) };
}

/** The amount shown for a row: the typed one, else the price rule, else nothing. */
export function amountOf(r: LiftingRow, e: Entry): number | null {
  if (e.amount !== null && e.amount.trim() !== "") return num(e.amount);
  const c = num(e.cartons);
  return c > 0 ? priceOf(r, c) : null;
}

/** The lines to save, or the first thing to fix. Rows with empty cartons are not part of the lifting. */
export function payload(rows: LiftingRow[], entries: Record<number, Entry>): { lines: LineOut[] } | { error: string } {
  const lines: LineOut[] = [];
  for (const r of rows) {
    const e = entries[r.product_id];
    if (!e || e.cartons.trim() === "") continue;
    const cartons = num(e.cartons);
    if (!(cartons > 0)) return { error: `${r.name}: cartons must be more than zero.` };
    const amount = amountOf(r, e);
    if (amount === null || Number.isNaN(amount) || amount < 0) {
      return { error: `${r.name}: ${amount === null ? "has no price, enter the amount." : "the amount must be a number, zero or more."}` };
    }
    lines.push({ product_id: r.product_id, cartons, ...(e.amount !== null && e.amount.trim() !== "" ? { amount } : {}) });
  }
  return { lines };
}

/** Total of the amounts of the rows that have cartons (the primary sale of the day). */
export const totalOf = (rows: LiftingRow[], entries: Record<number, Entry>) =>
  money(rows.reduce((s, r) => s + (num(entries[r.product_id]?.cartons ?? "") > 0 ? amountOf(r, entries[r.product_id]) ?? 0 : 0), 0));
