import type { Key } from "./i18n";
import { RETURN_REASONS } from "./order";

export type OrderStatus = "requested" | "placed" | "delivered" | "part_delivered" | "cancelled";

export type DealerOrderLine = {
  product_id: number;
  sku: string;
  product_name: string;
  qty: number;
  unit_price: number;
  delivered_qty: number | null;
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
};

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
};

export type DeliveryIssue =
  | { kind: "exceeds_ordered"; product_name: string; delivered: number; returned: number; ordered: number }
  | { kind: "negative_qty"; product_name: string }
  | { kind: "missing_reason"; product_name: string }
  | { kind: "invalid_reason"; product_name: string; reason: string }
  | { kind: "invalid_amount" };

const MAX_QTY = 100_000;
const REASON_MAP = new Map<string, Key>(RETURN_REASONS);

/** Default delivered_qty to ordered qty, returned_qty to 0, collected amount blank (optional). */
export function initDeliveryDraft(order: DealerOrder): DeliveryDraft {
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
  const s = raw.trim();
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
  order: DealerOrder,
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
  if (parseAmount(draft.collected_amount) === "invalid") {
    issues.push({ kind: "invalid_amount" });
  }
  return issues;
}

export function previewStatus(order: DealerOrder, draft: DeliveryDraft): "delivered" | "part_delivered" {
  const allFull = order.lines.every((ol) => {
    const entry = lineEntry(ol, draft);
    return entry.delivered_qty === ol.qty && entry.returned_qty === 0;
  });
  return allFull ? "delivered" : "part_delivered";
}

export function secondaryTotal(order: DealerOrder, draft: DeliveryDraft) {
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

export function buildDeliveryPayload(order: DealerOrder, draft: DeliveryDraft) {
  const amt = parseAmount(draft.collected_amount);
  return {
    collected_amount: amt === "invalid" ? null : amt,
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
