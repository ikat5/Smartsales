// Morning goods: what the dealer gives, what the salesman counts. The server checks everything again.
export type GivenLine = { product_id: number; name: string; qty: number; counted: number | null; price?: number | null; amount?: number | null };
export type Given = { id: number; salesman_id: number; day: string; given_at: string; confirmed_at: string | null; note: string | null; state: "waits" | "confirmed" | "differs" | "settled"; lines: GivenLine[]; extra?: boolean; amount?: number };
export type NeedLine = { product_id: number; name: string; need: number; have: number; suggested: number; short: number; price?: number | null; amount?: number | null };
export type StockDay = { product_id: number; name: string; picture: string | null; opening: number; received: number; given: number; back: number; delivered: number; returned: number; closing: number; opening_amount: number | null; closing_amount: number | null };
export type BackLine = { kind: "unsold" | "shop"; salesman: string | null; shop: string | null; name: string; qty: number; reason: string | null; condition: string | null; status: "asked" | "with_salesman" | "waiting" | "verified" | "rejected"; amount: number | null };
export type Morning = { day: string; past?: boolean; tracked: boolean; salesmen: { id: number; name: string; market?: string | null; shops: number; lines: NeedLine[]; given: Given[]; given_amount?: number }[]; stock?: StockDay[]; back?: BackLine[] };
export type Tips = {
  late: { id: number; name: string; phone: string | null; owed: number; broken: number; promises: number; oldest_days: number }[];
  out: { id: number; name: string; phone: string | null; products: { product_id: number; name: string; qty: number; gap_days: number; since_days: number }[] }[];
};
export type Books = { accounts: { account: string; debit: number; credit: number }[]; debit: number; credit: number; balanced: boolean; shops_owe: number; unknown: number };

/** The lines to send: the suggestion with the dealer's changes; a product at 0 is left out. */
export const giveLines = (lines: Pick<NeedLine, "product_id" | "suggested">[], changed: Record<number, number>) => {
  const all = new Map(lines.map((l) => [l.product_id, l.suggested]));
  for (const [p, q] of Object.entries(changed)) all.set(Number(p), q);
  return [...all].filter(([, q]) => q > 0).map(([product_id, qty]) => ({ product_id, qty }));
};
/** The salesman's count, first all that was given. `differs` asks for a reason. */
export function countGiven(g: Pick<Given, "lines">, changed: Record<number, number>) {
  const lines = g.lines.map((l) => ({ product_id: l.product_id, qty: changed[l.product_id] ?? l.qty }));
  return { lines, differs: lines.some((l, i) => l.qty !== g.lines[i].qty) };
}
/** What the lines are worth at today's trade price; a product without a price counts as nothing. */
export const worth = (lines: { product_id: number; qty: number }[], price: Map<number, number | null | undefined>) => Math.round(lines.reduce((n, l) => n + l.qty * 100 * (price.get(l.product_id) ?? 0), 0)) / 100;
