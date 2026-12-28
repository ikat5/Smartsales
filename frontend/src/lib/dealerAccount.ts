// The dealers' accounts with the company: the shapes of /trade/receivables and /trade/dealers/{id}/account, and the payment form.
import { parseAmount, type PayMethod } from "./delivery";

export type Policy = { count_requests: boolean; count_approved: boolean; block: boolean };
export type Credit = { limit: number | null; requested: number; approved: number; exposure: number; room: number | null };
export const AGES = ["d0_30", "d31_60", "d61_90", "older"] as const;
export type Ages = Record<(typeof AGES)[number], number>;
export type Entry = {
  kind: "delivery" | "payment" | "refund" | "opening" | "credit" | "reversal"; id: number | null; day: string; method: string | null; reference: string | null; note: string | null; reversed: boolean;
  debit: number; credit: number; balance: number; open: number | null; allocations: { day: string; amount: number | string }[]; invoice: string | null; challans: string[]; unpriced: number;
};
export type DealerAccount = { dealer: { id: number; code: string; name: string }; balance: number; advance: number; policy: Policy; credit: Credit; ages: Ages; unpriced: number; entries: Entry[] };
export type Receivables = {
  day: string; total: number; policy: Policy; books: { accounts: { account: string; debit: number; credit: number }[]; debit: number; credit: number; balanced: boolean };
  dealers: { id: number; code: string; name: string; active: boolean; sent: number; paid: number; balance: number; advance: number; credit: Credit; ages: Ages }[];
};

export const openInvoices = (a: DealerAccount) => a.entries.filter((e) => e.kind === "delivery" && (e.open ?? 0) > 0).reverse(); // the oldest first
export const canTakeBack = (e: Entry) => e.kind !== "delivery" && e.kind !== "reversal" && !e.reversed;

export type PayForm = { day: string; amount: string; method: PayMethod; reference: string; note: string; to: Record<string, string> };
/** The payment to send, or the first thing to fix. The server checks everything again. */
export function payment(f: PayForm): { error: string } | { json: Record<string, unknown> } {
  const amount = parseAmount(f.amount);
  if (typeof amount !== "number" || amount <= 0) return { error: "Enter the amount, with at most 2 decimals." };
  if (f.method !== "cash" && !f.reference.trim()) return { error: "Enter the transaction number." };
  const typed = Object.entries(f.to).filter(([, v]) => v.trim()).map(([day, v]) => ({ day, amount: parseAmount(v) }));
  if (typed.some((x) => typeof x.amount !== "number" || x.amount <= 0)) return { error: "An amount for an invoice is not a number." };
  if (Math.round(typed.reduce((s, x) => s + Number(x.amount), 0) * 100) > Math.round(amount * 100)) return { error: "The invoices get more than the payment." };
  return { json: { day: f.day, amount, method: f.method, reference: f.reference.trim() || null, note: f.note.trim() || null, allocations: typed } };
}
