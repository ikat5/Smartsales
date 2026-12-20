import { num, pct } from "./format";

export type AdjustmentKind = "opening" | "damaged" | "count";

export type LedgerSummaryRow = {
  product_id: number;
  sku: string;
  product: string;
  opening: number;
  produced: number;
  delivered: number;
  damaged: number;
  returned: number | null;
  closing: number;
  delivery_rate_pct: number | null;
  source_tag: string;
};

export type LedgerDailyRow = {
  day: string;
  product_id: number;
  sku: string;
  product: string;
  opening: number;
  produced: number;
  sold: number;
  damaged: number;
  returned: number | null;
  closing: number;
  count_reset: boolean;
  source_tag: string;
};

export type LedgerTotals = {
  opening: number;
  produced: number;
  delivered: number;
  damaged: number;
  returned: number;
  closing: number;
  delivery_rate_pct: number | null;
  source_tag?: string;
};

export type LedgerWarning = {
  product_id: number;
  sku: string;
  name: string;
  returned_pieces: number;
  message: string;
};

export type LedgerProduct = {
  id: number;
  sku: string;
  name: string;
  case_size: number | null;
};

export type LedgerResponse = {
  date_from: string;
  date_to: string;
  summary: LedgerSummaryRow[];
  daily: LedgerDailyRow[];
  totals: LedgerTotals;
  warnings: LedgerWarning[];
  products: LedgerProduct[];
};

export type StockAdjustment = {
  id: number;
  day: string;
  product_id: number;
  sku: string;
  product: string;
  kind: AdjustmentKind;
  cartons: number;
  note: string | null;
  source_tag: string;
};

export type AdjustmentsResponse = {
  items: StockAdjustment[];
  products: LedgerProduct[];
};

export const ADJUSTMENT_KINDS: { value: AdjustmentKind; label: string }[] = [
  { value: "opening", label: "Opening stock" },
  { value: "damaged", label: "Damaged stock" },
  { value: "count", label: "Physical stock count (resets closing)" },
];

export function ledgerPath(params: { date_from?: string; date_to?: string; q?: string; format?: "json" | "csv" }): string {
  const sp = new URLSearchParams();
  if (params.date_from) sp.set("date_from", params.date_from);
  if (params.date_to) sp.set("date_to", params.date_to);
  const q = params.q?.trim();
  if (q) sp.set("q", q);
  if (params.format) sp.set("format", params.format);
  const qs = sp.toString();
  return qs ? `/factory/stock/ledger?${qs}` : "/factory/stock/ledger";
}

export function ledgerCsvFilename(dateFrom?: string, dateTo?: string): string {
  return dateFrom && dateTo ? `company-stock_${dateFrom}_${dateTo}.csv` : "company-stock.csv";
}

export const formatCartons = (v: number | null | undefined): string => num(v, 2);

export const formatDeliveryRate = (v: number | null | undefined): string => pct(v, 1);

export function ledgerSummaryText(totals: LedgerTotals): string {
  const closing = `${formatCartons(totals.closing)} cartons closing stock`;
  if (totals.delivery_rate_pct == null) {
    return `No production recorded in this period; ${formatCartons(totals.delivered)} cartons delivered and ${closing}.`;
  }
  return `${formatCartons(totals.produced)} cartons produced, ${formatCartons(totals.delivered)} cartons delivered (${formatDeliveryRate(totals.delivery_rate_pct)} delivery rate), ${closing}.`;
}

export function validateAdjustmentForm(input: {
  day: string;
  product_id: number;
  kind: string;
  cartons: string;
}): string | null {
  if (!input.day || !/^\d{4}-\d{2}-\d{2}$/.test(input.day)) return "Choose a valid date.";
  if (!input.product_id || input.product_id <= 0) return "Select a product.";
  if (!["opening", "damaged", "count"].includes(input.kind)) return "Select a valid adjustment type.";
  const raw = input.cartons.trim();
  if (!raw) return "Enter cartons (0 or more).";
  const val = Number(raw);
  if (!Number.isFinite(val) || val < 0) return "Cartons must be a number of 0 or more.";
  return null;
}

export function filterDailyByProduct(daily: LedgerDailyRow[], productId: number): LedgerDailyRow[] {
  if (!productId) return daily;
  return daily.filter((row) => row.product_id === productId);
}
