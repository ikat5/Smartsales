export type CashEntry = {
  id: number; day: string; dealer_id: number; dealer_code: string; dealer: string;
  cash_in: number; cash_out: number; note: string | null; source_tag: string;
};
export type CashBook = { entries: CashEntry[]; cash_in: number; cash_out: number };
export type DailyRow = { day: string; lifted: number; cartons: number; sales: number; cash_in: number; cash_out: number };

export const taka = (n: number) => n.toLocaleString("en-BD", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const amount = (s: string) => (s.trim() === "" ? 0 : Number(s));

/** The cash entry to save, or the first thing to fix. A blank amount is 0; at least one must be above 0. */
export function cashPayload(dealerId: string, day: string, cashIn: string, cashOut: string, note: string): { error: string } | { json: Record<string, string | number> } {
  if (!dealerId) return { error: "Pick a dealer." };
  if (!day) return { error: "Pick a date." };
  const [i, o] = [amount(cashIn), amount(cashOut)];
  for (const [what, v, s] of [["Cash in", i, cashIn], ["Cash out", o, cashOut]] as const) {
    if (!Number.isFinite(v) || v < 0 || !/^\d*\.?\d{0,2}$/.test(s.trim())) return { error: `${what} must be a number, zero or more, with at most 2 decimals.` };
  }
  if (i <= 0 && o <= 0) return { error: "Enter cash in or cash out." };
  return { json: { dealer_id: Number(dealerId), day, cash_in: i, cash_out: o, ...(note.trim() ? { note: note.trim() } : {}) } };
}
