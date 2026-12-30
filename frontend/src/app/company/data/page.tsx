"use client";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { DataFilterBar } from "@/components/DataTable";
import { ChartFrame, axis, grid, tooltip } from "@/components/kit/chart-frame";
import { Card, ErrorBox, LinkButton, Loading, Page, Stat, Table } from "@/components/ui";
import { useChartTheme } from "@/lib/chartTheme";
import { withFilters, type DataFilters } from "@/lib/dataTables";
import { bdt, num, pct, shortDate, stamp } from "@/lib/format";
import { useApi } from "@/lib/useApi";

type Sums = Record<"ordered" | "delivered" | "refused" | "cancelled" | "returned" | "open_qty", number> & Record<"ordered_value" | "delivered_value" | "refused_value" | "cancelled_value" | "returned_value" | "open_qty_value", number>;
type Overview = Sums & { orders: number; items: number; shops: number; products: number; dealers: number; salesmen: number; by_salesman: number; step: "day" | "week"; source_tag: string; series: (Sums & { day: string })[]; top: { id: number; name: string; ordered: number; ordered_value: number | null; delivered: number; delivered_value: number | null }[] };
type Quality = { success_pct: number | null; missing: number; invalid: number; events: { last_done: string | null; waiting: number; failed: number } };

export default function DataOverview() {
  const ct = useChartTheme();
  const [filters, setFilters] = useState<DataFilters>({});
  const { data: d, error, reload } = useApi<Overview>(withFilters("/data/overview", filters));
  const { data: q } = useApi<Quality>(withFilters("/data/quality", filters));
  const pieces = (k: keyof Sums) => <Stat label={{ ordered: "Ordered", delivered: "Delivered", refused: "Refused at the door", cancelled: "Cancelled", returned: "Given back later", open_qty: "Still open" }[k as string]!} value={`${num(d![k])} pcs`} sub={bdt(d![`${k}_value` as keyof Sums])} />;
  const legend = [{ color: ct.main, label: "Ordered" }, { color: ct.second, label: "Delivered" }];
  return (
    <Page title="Data Management · ডেটা ম্যানেজমেন্ট" intro="Every order is copied by itself, with the shop, the prices, the stock, the weather and the calendar of its day. Nobody types anything here." ready={!!d}>
      <DataFilterBar value={filters} onChange={setFilters} />
      {error ? <ErrorBox error={error} onRetry={reload} /> : !d ? <Loading what="Loading the overview" /> : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6" data-testid="data-cards">
            {(["ordered", "delivered", "cancelled", "refused", "returned", "open_qty"] as const).map((k) => <div key={k}>{pieces(k)}</div>)}
            <Stat label="Orders" value={num(d.orders)} sub={`${num(d.by_salesman)} by salesmen`} />
            <Stat label="Order lines" value={num(d.items)} />
            <Stat label="Shops" value={num(d.shops)} />
            <Stat label="Products" value={num(d.products)} />
            <Stat label="Dealers" value={num(d.dealers)} />
            <Stat label="Salesmen" value={num(d.salesmen)} />
            <Stat label="Complete" value={q?.success_pct == null ? "–" : pct(q.success_pct)} sub="of all orders" />
            <Stat label="Details missing" value={num(q?.missing)} sub="see Data quality" />
            <Stat label="Work waiting" value={num(q?.events.waiting)} sub={q?.events.failed ? `${num(q.events.failed)} failed` : "none failed"} />
            <Stat label="Last collected" value={q?.events.last_done ? stamp(q.events.last_done) : "–"} />
          </div>
          <ChartFrame title="Pieces ordered and delivered" tag={d.source_tag} source="Orders" legend={legend} testId="data-chart" alt={`Pieces ordered and delivered per ${d.step}: ${num(d.ordered)} ordered, ${num(d.delivered)} delivered.`}
            answer={d.orders ? `Of ${num(d.ordered)} pieces ordered, ${num(d.delivered)} were delivered.` : undefined} empty={d.series.length ? undefined : "No orders for these filters."}
            note={`By the ${d.step === "day" ? "day" : "week"} the order was placed.`}
            table={{ head: [d.step === "day" ? "Day" : "Week from", "Ordered", "Delivered", "Cancelled"], align: ["left", "right", "right", "right"], rows: d.series.map((s) => [shortDate(s.day), `${num(s.ordered)} · ${bdt(s.ordered_value)}`, `${num(s.delivered)} · ${bdt(s.delivered_value)}`, `${num(s.cancelled)} · ${bdt(s.cancelled_value)}`]) }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={d.series}>
                <CartesianGrid {...grid(ct)} />
                <XAxis dataKey="day" tickFormatter={shortDate} minTickGap={24} {...axis(ct)} />
                <YAxis width={44} {...axis(ct)} />
                <Tooltip {...tooltip(ct)} cursor={{ fill: ct.mainFill }} labelFormatter={(v) => shortDate(String(v))} formatter={(v, n) => [`${num(Number(v))} pcs`, n === "ordered" ? "Ordered" : "Delivered"]} />
                <Bar dataKey="ordered" fill={ct.main} isAnimationActive={false} />
                <Bar dataKey="delivered" fill={ct.second} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </ChartFrame>
          {!!d.top.length && (
            <Card title="Most ordered products" aside={<LinkButton href="/company/data/products" kind="secondary">All products</LinkButton>}>
              <Table testId="data-top" head={["Product", "Ordered", "Delivered"]} align={["left", "right", "right"]} rows={d.top.map((t) => [t.name, `${num(t.ordered)} · ${bdt(t.ordered_value)}`, `${num(t.delivered)} · ${bdt(t.delivered_value)}`])} />
            </Card>
          )}
        </>
      )}
    </Page>
  );
}
