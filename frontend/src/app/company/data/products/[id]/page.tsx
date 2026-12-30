"use client";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { orderLink } from "@/components/DataPages";
import { DataFilterBar, DataTable } from "@/components/DataTable";
import { ChartFrame, axis, grid, tooltip } from "@/components/kit/chart-frame";
import { StatusPill } from "@/components/kit/status-pill";
import { Card, Empty, ErrorBox, Loading, Page, Stat, Table } from "@/components/ui";
import { useChartTheme } from "@/lib/chartTheme";
import { withFilters, type DataFilters, type DataRow } from "@/lib/dataTables";
import { bdt, longDate, num, pct, shortDate } from "@/lib/format";
import { useApi } from "@/lib/useApi";

type Week = { week_start: string; ordered: number; ordered_value: number; delivered: number; delivered_value: number; returned: number; returned_value: number };
type Product = DataRow & {
  prices: { from_day: string; old_ptr: number | null; ptr: number; planned: boolean }[]; weeks: Week[];
  campaigns: { id: number; name: string; from_day: string; to_day: string; discount_pct: number | null; price: number | null; offer: string | null }[];
  stocks: { id: number; dealer: string; stock: number; stock_value: number | null; since: string; stockout: boolean; stockout_days: number }[];
};

export default function DataProduct() {
  const ct = useChartTheme(), { id } = useParams<{ id: string }>();
  const [filters, setFilters] = useState<DataFilters>({});
  const { data: p, error, reload } = useApi<Product>(withFilters(`/data/products/${id}`, { date_from: filters.date_from, date_to: filters.date_to }));
  const n = (k: string) => (p![k] == null ? null : Number(p![k]));
  const qty = (k: string, label: string) => <Stat label={label} value={`${num(n(k))} pcs`} sub={bdt(n(`${k}_value`))} />;
  return (
    <Page title={p ? String(p.name) : "Product"} back={{ href: "/company/data/products", label: "Products" }} ready={!!p}
      intro={p ? [p.sku, p.brand, p.category, p.subcategory, p.pack_type, p.status === "stopped" && "no longer sold"].filter(Boolean).join(" · ") : undefined}>
      {error ? <ErrorBox error={error} onRetry={reload} /> : !p ? <Loading what="Loading the product" /> : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6" data-testid="product-cards">
            {qty("ordered", "Ordered")}{qty("delivered", "Delivered")}{qty("cancelled", "Cancelled")}{qty("refused", "Refused at the door")}{qty("returned", "Given back")}{qty("open_qty", "Still open")}
            <Stat label="Orders" value={num(n("orders"))} sub={n("avg_order_qty") == null ? undefined : `${num(n("avg_order_qty"), 1)} pcs each`} />
            <Stat label="Shops" value={num(n("shops"))} />
            <Stat label="Dealers" value={num(n("dealers"))} />
            <Stat label="Average price" value={bdt(n("avg_price"))} sub={`now ${bdt(n("ptr"))}, MRP ${bdt(n("mrp"))}`} />
            <Stat label="Stock at dealers" value={n("stock") == null ? "Not known" : `${num(n("stock"))} pcs`} sub={n("stock") == null ? undefined : `${bdt(n("stock_value"))} at today’s price${n("dealers_out") ? `, dealers without stock: ${num(n("dealers_out"))}` : ""}`} />
            <Stat label="Launched" value={p.launched_on ? longDate(String(p.launched_on)) : "Not known"} sub={n("age_days") == null ? "Upload a product file with it" : `${num(n("age_days"))} days ago`} />
          </div>
          <ChartFrame title="Pieces per week" tag={p.source_tag} source="Orders and deliveries" height="h-60" legend={[{ color: ct.main, label: "Ordered" }, { color: ct.second, label: "Delivered" }]} alt="Pieces ordered and delivered in each of the last weeks with an order or a delivery"
            empty={p.weeks.length ? undefined : "Nobody ordered this product yet."} note="Each number stands in the week it happened. The last 53 weeks with any movement."
            table={{ head: ["Week from", "Ordered", "Delivered", "Given back"], align: ["left", "right", "right", "right"], rows: p.weeks.map((w) => [shortDate(w.week_start), `${num(w.ordered)} · ${bdt(w.ordered_value)}`, `${num(w.delivered)} · ${bdt(w.delivered_value)}`, `${num(w.returned)} · ${bdt(w.returned_value)}`]) }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={p.weeks}>
                <CartesianGrid {...grid(ct)} />
                <XAxis dataKey="week_start" tickFormatter={shortDate} minTickGap={24} {...axis(ct)} />
                <YAxis width={44} {...axis(ct)} />
                <Tooltip {...tooltip(ct)} cursor={{ fill: ct.mainFill }} labelFormatter={(v) => shortDate(String(v))} formatter={(v, k) => [`${num(Number(v))} pcs`, k === "ordered" ? "Ordered" : "Delivered"]} />
                <Bar dataKey="ordered" fill={ct.main} isAnimationActive={false} />
                <Bar dataKey="delivered" fill={ct.second} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </ChartFrame>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Price changes">
              {p.prices.length ? <Table testId="product-prices" head={["From", "Before", "After", ""]} align={["left", "right", "right", "left"]} rows={p.prices.map((x) => [longDate(x.from_day), bdt(x.old_ptr), bdt(x.ptr), x.planned ? "planned" : ""])} /> : <p className="text-sm text-ink-2">The trade price was never changed here.</p>}
            </Card>
            <Card title="Discounts and campaigns">
              {p.campaigns.length ? <Table head={["Campaign", "Days", "Offer"]} rows={p.campaigns.map((x) => [x.name, `${shortDate(x.from_day)} to ${shortDate(x.to_day)}`, [x.discount_pct != null && pct(Number(x.discount_pct)), x.price != null && bdt(Number(x.price)), x.offer].filter(Boolean).join(", ") || "–"])} /> : <p className="text-sm text-ink-2">No campaign for this product is written down.</p>}
            </Card>
          </div>
          <Card title="Stock at the dealers now">
            {p.stocks.length ? <Table testId="product-stock" head={["Dealer", "Pieces", "Since", "Days without stock so far", ""]} align={["left", "right", "left", "right", "left"]} rows={p.stocks.map((s) => [s.dealer, `${num(s.stock)} · ${bdt(s.stock_value)}`, longDate(s.since), num(s.stockout_days), s.stockout ? <StatusPill key="s" status="problem" label="No stock" /> : ""])} />
              : <Empty title="Stock not known">No dealer keeps the stock of this product in the app.</Empty>}
          </Card>
          <h2 className="font-display text-lg font-bold text-ink">Orders of this product</h2>
          <DataFilterBar value={filters} onChange={setFilters} hide={["product_id"]} />
          <DataTable name="lines" title="Order lines" filters={{ ...filters, product_id: id }} href={orderLink} />
          <DataTable name="shops" title="Shops that ordered it" filters={{ ...filters, product_id: id }} href={(r) => `/company/data/shops/${r.id}`} limit={20} />
          <DataTable name="stock" title="Stock after each change" filters={{ product_id: id, dealer_id: filters.dealer_id, date_from: filters.date_from, date_to: filters.date_to }} limit={20} empty="No dealer keeps the stock of this product in the app." />
        </>
      )}
    </Page>
  );
}
