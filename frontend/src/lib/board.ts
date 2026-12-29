import type { DealerOrder, OrderStatus } from "./delivery";
import { bdt } from "./format";

export const BOARD_ORDER: OrderStatus[] = ["requested", "placed", "part_delivered", "delivered", "cancelled"];

/** Orders grouped by status, every status present (empty array when none), each column sorted by delivery_day then order_no. */
export function groupOrders(orders: DealerOrder[]): Record<OrderStatus, DealerOrder[]> {
  const g: Record<OrderStatus, DealerOrder[]> = { requested: [], placed: [], part_delivered: [], delivered: [], cancelled: [] };
  for (const o of orders) g[o.status].push(o);
  for (const s of BOARD_ORDER) g[s].sort((a, b) => a.delivery_day.localeCompare(b.delivery_day) || a.order_no.localeCompare(b.order_no));
  return g;
}

export type TimelineEvent = { key: "placed" | "due" | "delivered" | "part_delivered" | "returned" | "failed" | "moved" | "cancelled"; at: string; detail?: string };

/** Placed (order_day, by salesman_name), due (delivery_day), delivered or part delivered (delivery.delivered_at, by entered_by, collected), one per return; oldest first. */
export function orderTimeline(o: DealerOrder): TimelineEvent[] {
  const ev: TimelineEvent[] = [
    { key: "placed", at: o.order_day, detail: o.salesman_name ?? undefined },
    { key: "due", at: o.delivery_day },
  ];
  if (o.trips?.length) {
    o.trips.forEach((t, i) => ev.push({
      key: t.outcome === "failed" ? "failed" : i === o.trips!.length - 1 ? (o.status === "part_delivered" ? "part_delivered" : "delivered") : "part_delivered",
      at: t.at,
      detail: [t.salesman, t.amount_collected != null ? bdt(t.amount_collected) : null, t.reason].filter(Boolean).join(" · ") || undefined,
    }));
  } else if (o.delivery) {
    const d = o.delivery;
    ev.push({
      key: o.status === "part_delivered" ? "part_delivered" : "delivered",
      at: d.delivered_at,
      detail: [d.entered_by, d.collected_amount != null ? bdt(d.collected_amount) : null].filter(Boolean).join(" · ") || undefined,
    });
  }
  for (const e of o.events ?? []) if (e.status === "moved" || e.status === "cancelled") ev.push({ key: e.status, at: e.ts, detail: e.reason ?? undefined });
  for (const r of o.returns) ev.push({ key: "returned", at: r.day, detail: `${r.product_name} × ${r.qty}` });
  // Compare by calendar day only (a delivery has a time, due and return dates do not); the sort is stable, so same-day events keep the order above.
  return ev.sort((a, b) => a.at.slice(0, 10).localeCompare(b.at.slice(0, 10)));
}

export function totals(orders: DealerOrder[]): { ordered: number; delivered: number; collected: number } {
  return orders.reduce(
    (t, o) => ({ ordered: t.ordered + o.ordered_total_value, delivered: t.delivered + o.delivered_total_value, collected: t.collected + (o.collected_amount ?? 0) }),
    { ordered: 0, delivered: 0, collected: 0 },
  );
}
