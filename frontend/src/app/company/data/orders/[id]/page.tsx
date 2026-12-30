"use client";
import { useParams } from "next/navigation";
import { TagBadge } from "@/components/Tag";
import { Card, ErrorBox, Loading, Page, Table } from "@/components/ui";
import { words, type DataRow } from "@/lib/dataTables";
import { bdt, longDate, num, stamp } from "@/lib/format";
import { useApi } from "@/lib/useApi";

type Order = DataRow & {
  order_no: string; status: string; history: { ts: string; status: string; actor_role: string; reason: string | null }[]; lines: (DataRow & Record<string, number | null> & { product: string; sku: string })[];
  trips: { at: string; outcome: string; reason: string | null; entered_role: string; delivered: number; delivered_value: number | null; returned: number; returned_value: number | null }[];
  stock_moves: { at: string; kind: string; src: string; dst: string; qty: number; qty_value: number | null; product: string }[]; cancelled: { ts: string; reason: string | null } | null;
  work: { id: number; at: string; kind: string; status: string; tries: number; repeats: number; error: string | null; done_at: string | null }[];
};
const ROLE: Record<string, string> = { sr: "salesman", shop: "shop owner", dealer: "dealer", company_user: "company" };
const PLACE: Record<string, string> = { sr: "salesman", sr_ret: "salesman (returns)", dealer: "store", shop: "shop", company: "company", damaged: "damaged goods", lost: "lost", count: "count" };

export default function DataOrder() {
  const { id } = useParams<{ id: string }>();
  const { data: o, error, reload } = useApi<Order>(`/data/orders/${id}`);
  const day = (k: string) => (o![k] ? longDate(String(o![k])) : "–"), at = (k: string) => (o![k] ? stamp(String(o![k])) : "–"), say = (k: string) => (o![k] == null ? "–" : String(o![k]));
  const w = o?.lines[0];
  const pieces = (l: Order["lines"][number], k: string) => (l[k] == null ? "–" : <span key={k}>{num(l[k])}<span className="block text-xs text-ink-3">{l.unit_price == null ? "" : bdt(l[`${k}_value`])}</span></span>);
  return (
    <Page title={o ? `Order ${o.order_no}` : "Order"} back={{ href: "/company/data/orders", label: "Order lines" }} ready={!!o} intro={o ? words(o.status) : undefined}>
      {error ? <ErrorBox error={error} onRetry={reload} /> : !o ? <Loading what="Loading the order" /> : (
        <>
          <Card title="As it was placed" aside={<TagBadge tag={o.source_tag} source="Order" />}>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3 lg:grid-cols-4" data-testid="order-facts">
              {([["Placed at", at("placed_at")], ["Came through", words(say("channel"))], ["Shop", say("shop_name")], ["Shop type and tier", `${say("shop_type")}, ${say("shop_tier")}`], ["Dealer", say("dealer")], ["Salesman", say("salesman")], ["Route", say("route")],
                ["Place", [o.locality, o.union, o.upazila, o.district].filter(Boolean).join(", ") || "–"], ["Position of the shop", o.lat == null ? "Not known" : `${Number(o.lat).toFixed(5)}, ${Number(o.lon).toFixed(5)}`],
                ["Km from the dealer (straight)", o.dealer_km == null ? "–" : num(Number(o.dealer_km), 1)], ["Agreed delivery day", day("first_delivery_day")], ["Delivery day now", day("delivery_day")], ["Last change", at("updated_at")], ["Completed", at("completed_at")],
                ["Cancelled", o.cancelled ? `${stamp(o.cancelled.ts)}${o.cancelled.reason ? `: ${o.cancelled.reason}` : ""}` : "–"],
                ["Weather that day", w?.tavg_c == null ? "Not known" : `${num(w.tavg_c as number, 1)} °C, ${num(w.rain_mm as number, 1)} mm rain`], ["Season", w?.season ? words(String(w.season)) : "–"], ["Copy", o.late ? "Made later, from the records" : "Made with the order"]] as [string, string][])
                .map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-ink-3">{k}</dt><dd className="break-words text-ink">{v}</dd></div>)}
            </dl>
          </Card>
          <Card title="Products">
            <Table testId="order-lines" head={["Product", "Ordered", "Accepted", "Sent", "Delivered", "Refused", "Cancelled", "Still open", "Price", "MRP", "Dealer stock before"]} align={["left", ...Array(10).fill("right")]}
              rows={o.lines.map((l) => [l.product, ...["ordered", "approved", "dispatched", "delivered", "refused", "cancelled", "open_qty"].map((k) => pieces(l, k)), bdt(l.unit_price as number), bdt(l.mrp as number), l.dealer_stock == null ? "Not known" : pieces(l, "dealer_stock")])} />
          </Card>
          <Card title="History"><Table testId="order-history" head={["When", "What", "Who", "Why"]} rows={o.history.map((e) => [stamp(e.ts), words(e.status), ROLE[e.actor_role] ?? e.actor_role, e.reason ?? "–"])} /></Card>
          {!!o.trips.length && <Card title="Deliveries"><Table head={["When", "Result", "Pieces delivered", "Pieces refused", "By", "Note"]} align={["left", "left", "right", "right", "left", "left"]}
            rows={o.trips.map((t) => [stamp(t.at), words(t.outcome), `${num(t.delivered)} · ${bdt(t.delivered_value)}`, `${num(t.returned)} · ${bdt(t.returned_value)}`, ROLE[t.entered_role] ?? t.entered_role, t.reason ?? "–"])} /></Card>}
          {!!o.stock_moves.length && <Card title="Stock moves"><Table head={["When", "Product", "From", "To", "Pieces"]} align={["left", "left", "left", "left", "right"]} rows={o.stock_moves.map((m) => [stamp(m.at), m.product, PLACE[m.src] ?? m.src, PLACE[m.dst] ?? m.dst, `${num(m.qty)} · ${bdt(m.qty_value)}`])} /></Card>}
          <Card title="Collection"><Table head={["When", "What happened", "Status", "Tries", "Error"]} align={["left", "left", "left", "right", "left"]} rows={o.work.map((e) => [stamp(e.at), words(e.kind), words(e.status), num(e.tries), e.error ?? "–"])} /></Card>
        </>
      )}
    </Page>
  );
}
