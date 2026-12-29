import type { Key } from "./i18n";
import { RETURN_REASONS, toLatin } from "./order";

export type OrderStatus = "requested" | "placed" | "delivered" | "part_delivered" | "cancelled";

export type DealerOrderLine = {
  product_id: number;
  sku: string;
  product_name: string;
  qty: number;
  unit_price: number;
  delivered_qty: number | null;
  pending_qty?: number;
};

export type DeliveryInfo = {
  order_id: number;
  delivered_at: string;
  collected_amount: number | null;
  entered_by: string | null;
  source_tag: string;
};

export type OrderReturn = {
  id: number;
  day: string;
  product_id: number;
  sku: string;
  product_name: string;
  qty: number;
  reason: string;
  note: string | null;
  entered_role: string;
  source_tag: string;
};

export type DealerOrder = {
  id: number;
  order_no: string;
  order_day: string;
  delivery_day: string;
  status: OrderStatus;
  dealer_id: number | null;
  salesman_id: number | null; // null: the shop ordered itself
  salesman_name: string | null;
  shop_id: number;
  shop_name: string | null;
  shop_owner: string | null;
  shop_phone: string | null;
  shop_picture?: string | null;
  taken_at?: string | null;
  route_id: number | null;
  route_name: string | null;
  market_name: string | null;
  ordered_qty: number;
  delivered_qty: number;
  ordered_total_value: number;
  delivered_total_value: number;
  collected_amount: number | null;
  delivery: DeliveryInfo | null;
  lines: DealerOrderLine[];
  returns: OrderReturn[];
  source_tag: string;
  channel?: "shop_app" | "salesman" | "dealer";
  confirmed_how?: "app" | "verbal" | "phone" | null; // how the shop agreed; null: nobody recorded it
  rest_open?: boolean; // goods are missing and still come
  trips?: Trip[];
  events?: { ts: string; status: string; actor_role: string; reason: string | null }[];
  pending_qty?: number; pending_total_value?: number; cancelled_qty?: number; cancelled_total_value?: number;
  photos?: { id: string; type: string }[];
  credit_limit?: number | null;
  shop_owed?: number; // only for an order that waits for the answer
};

/** One try to deliver. */
export type Trip = {
  at: string; outcome: "delivered" | "failed"; reason: string | null; lines: { product_id: number; delivered: number; returned: number }[];
  amount_collected: number | null; method: string | null; salesman: string | null; lon?: number | null; lat?: number | null;
};

/** What a delivery form needs; `qty` of a line is what is still to bring. */
export type ToDeliver = Pick<DealerOrder, "id" | "order_no" | "lines">;

/** The order with only the pieces that no trip brought or took back. */
export function openPart(o: DealerOrder): ToDeliver {
  const gone = (id: number) => (o.trips ?? []).flatMap((t) => t.lines).filter((l) => l.product_id === id).reduce((n, l) => n + l.delivered + l.returned, 0);
  return { id: o.id, order_no: o.order_no, lines: o.lines.map((l) => ({ ...l, qty: l.qty - gone(l.product_id) })).filter((l) => l.qty > 0) };
}

export type DealerOrdersResponse = {
  orders: DealerOrder[];
  return_reasons: string[];
};

export type DeliveryDraftLine = {
  product_id: number;
  delivered_qty: number;
  returned_qty: number;
  return_reason: string;
  return_note: string;
};

export type DeliveryDraft = {
  lines: Record<number, DeliveryDraftLine>;
  collected_amount: string;
  promised_day?: string; // when the shop will pay the rest
  next_day?: string; // when the missing goods come; empty: the day is not known yet, they stay pending
  close_rest?: boolean; // the missing goods will not come
  method?: PayMethod;
};

export const PAY_METHODS = ["cash", "bkash", "nagad", "rocket", "bank"] as const;
export type PayMethod = (typeof PAY_METHODS)[number];
export const payKey = (m: PayMethod): Key => `pay_${m}`;

export type DeliveryIssue =
  | { kind: "exceeds_ordered"; product_name: string; delivered: number; returned: number; ordered: number }
  | { kind: "negative_qty"; product_name: string }
  | { kind: "missing_reason"; product_name: string }
  | { kind: "invalid_reason"; product_name: string; reason: string }
  | { kind: "nothing" }
  | { kind: "invalid_amount" };

const MAX_QTY = 100_000;
const REASON_MAP = new Map<string, Key>(RETURN_REASONS);

/** Default delivered_qty to ordered qty, returned_qty to 0, collected amount blank (optional). */
export function initDeliveryDraft(order: ToDeliver): DeliveryDraft {
  const lines: Record<number, DeliveryDraftLine> = {};
  for (const l of order.lines) {
    lines[l.product_id] = {
      product_id: l.product_id,
      delivered_qty: l.qty,
      returned_qty: 0,
      return_reason: "",
      return_note: "",
    };
  }
  return { lines, collected_amount: "" };
}

export const parseNonNegInt = (raw: string, max = MAX_QTY): number =>
  /^\s*\d+\s*$/.test(raw) ? Math.min(Number(raw), max) : 0;

export function parseAmount(raw: string): number | null | "invalid" {
  const s = toLatin(raw).trim(); // a Bangla keyboard types Bengali digits
  if (!s) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return "invalid";
  return Number(s);
}

function lineEntry(orderLine: DealerOrderLine, draft: DeliveryDraft): DeliveryDraftLine {
  return (
    draft.lines[orderLine.product_id] ?? {
      product_id: orderLine.product_id,
      delivered_qty: orderLine.qty,
      returned_qty: 0,
      return_reason: "",
      return_note: "",
    }
  );
}

export function validateDeliveryDraft(
  order: ToDeliver,
  draft: DeliveryDraft,
  allowedReasons: readonly string[],
): DeliveryIssue[] {
  const issues: DeliveryIssue[] = [];
  for (const ol of order.lines) {
    const entry = lineEntry(ol, draft);
    if (entry.delivered_qty < 0 || entry.returned_qty < 0) {
      issues.push({ kind: "negative_qty", product_name: ol.product_name });
      continue;
    }
    if (entry.delivered_qty + entry.returned_qty > ol.qty) {
      issues.push({
        kind: "exceeds_ordered",
        product_name: ol.product_name,
        delivered: entry.delivered_qty,
        returned: entry.returned_qty,
        ordered: ol.qty,
      });
    }
    if (entry.returned_qty > 0) {
      const reason = entry.return_reason.trim();
      if (!reason) {
        issues.push({ kind: "missing_reason", product_name: ol.product_name });
      } else if (!allowedReasons.includes(reason)) {
        issues.push({ kind: "invalid_reason", product_name: ol.product_name, reason });
      }
    }
  }
  if (order.lines.every((l) => { const e = lineEntry(l, draft); return !e.delivered_qty && !e.returned_qty; })) issues.push({ kind: "nothing" });
  if (parseAmount(draft.collected_amount) === "invalid") {
    issues.push({ kind: "invalid_amount" });
  }
  return issues;
}

export function previewStatus(order: ToDeliver, draft: DeliveryDraft): "delivered" | "part_delivered" {
  const allFull = order.lines.every((ol) => {
    const entry = lineEntry(ol, draft);
    return entry.delivered_qty === ol.qty && entry.returned_qty === 0;
  });
  return allFull ? "delivered" : "part_delivered";
}

export function secondaryTotal(order: ToDeliver, draft: DeliveryDraft) {
  let deliveredQty = 0;
  let returnedQty = 0;
  let deliveredValue = 0;
  for (const ol of order.lines) {
    const entry = lineEntry(ol, draft);
    deliveredQty += entry.delivered_qty;
    returnedQty += entry.returned_qty;
    deliveredValue += entry.delivered_qty * ol.unit_price;
  }
  return {
    deliveredQty,
    returnedQty,
    deliveredValue: Math.round(deliveredValue * 100) / 100,
  };
}

/** The money the shop still owes for this delivery; 0 when it is fully paid, or when no amount is entered (then it is unknown). */
export function unpaid(order: ToDeliver, draft: DeliveryDraft): number {
  const amt = parseAmount(draft.collected_amount);
  return typeof amt === "number" ? Math.max(0, Math.round((secondaryTotal(order, draft).deliveredValue - amt) * 100) / 100) : 0;
}

export function buildDeliveryPayload(order: ToDeliver, draft: DeliveryDraft) {
  const amt = parseAmount(draft.collected_amount);
  return {
    collected_amount: amt === "invalid" ? null : amt,
    ...(draft.promised_day && unpaid(order, draft) > 0 ? { promised_day: draft.promised_day } : {}),
    ...(missing(order, draft) > 0 ? (draft.close_rest ? { close_rest: true } : draft.next_day ? { next_day: draft.next_day } : {}) : {}),
    ...(amt && amt !== "invalid" && draft.method && draft.method !== "cash" ? { method: draft.method } : {}),
    lines: order.lines.map((ol) => {
      const entry = lineEntry(ol, draft);
      const hasReturn = entry.returned_qty > 0;
      const note = entry.return_note.trim();
      return {
        product_id: ol.product_id,
        delivered_qty: entry.delivered_qty,
        returned_qty: entry.returned_qty,
        return_reason: hasReturn ? entry.return_reason.trim() : null,
        return_note: hasReturn && note ? note : null,
      };
    }),
  };
}

/** Pieces that are neither delivered nor refused. */
export const missing = (order: ToDeliver, draft: DeliveryDraft): number =>
  order.lines.reduce((n, l) => { const e = lineEntry(l, draft); return n + Math.max(0, l.qty - e.delivered_qty - e.returned_qty); }, 0);

/** Their value at the price of the order. */
export const missingValue = (order: ToDeliver, draft: DeliveryDraft): number =>
  Math.round(100 * order.lines.reduce((n, l) => { const e = lineEntry(l, draft); return n + Math.max(0, l.qty - e.delivered_qty - e.returned_qty) * l.unit_price; }, 0)) / 100;

export const reasonLabelKey = (reason: string): Key | null => REASON_MAP.get(reason) ?? null;

export function orderStatusKey(status: OrderStatus): Key {
  switch (status) {
    case "requested":
      return "statusRequested";
    case "placed":
      return "statusPlaced";
    case "delivered":
      return "statusDelivered";
    case "part_delivered":
      return "statusPartDelivered";
    case "cancelled":
      return "statusCancelled";
  }
}
