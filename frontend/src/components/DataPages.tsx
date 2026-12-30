"use client";
import { useParams } from "next/navigation";
import { useState } from "react";
import { DataFilterBar, DataTable } from "./DataTable";
import { Card, Empty, ErrorBox, Loading, Page, Stat, Toggle } from "./ui";
import { dataCell, tablePath, valueOf, type DataFilters, type DataPage, type DataRow } from "@/lib/dataTables";
import { bdt, num } from "@/lib/format";
import { useApi } from "@/lib/useApi";

export type PartyKind = "shops" | "dealers" | "salesmen";
const PARTY = {
  shops: { title: "Shops", one: "Shop", key: "shop_id", intro: "Every shop that ordered, with its place, its dealer, and what it ordered and got." },
  dealers: { title: "Dealers", one: "Dealer", key: "dealer_id", intro: "What each dealer received, what shops ordered from them, what they delivered, and when they had no stock." },
  salesmen: { title: "Salesmen", one: "Salesman", key: "salesman_id", intro: "Visits with and without an order, and what the salesman's orders became." },
} as const;

export const orderLink = (r: DataRow) => (r.order_id ? `/company/data/orders/${r.order_id}` : null);

export function PartyList({ kind }: { kind: PartyKind }) {
  const p = PARTY[kind];
  const [filters, setFilters] = useState<DataFilters>({});
  return (
    <Page title={p.title} intro={p.intro}>
      <DataFilterBar value={filters} onChange={setFilters} />
      <DataTable name={kind} title={p.title} filters={filters} href={(r) => `/company/data/${kind}/${r.id}`} />
    </Page>
  );
}

const TABS: Record<PartyKind, { value: string; label: string }[]> = {
  shops: [{ value: "products", label: "Products" }, { value: "lines", label: "Orders" }, { value: "visits", label: "Visits" }],
  dealers: [{ value: "products", label: "Products" }, { value: "lines", label: "Orders" }, { value: "stock", label: "Stock history" }, { value: "shops", label: "Shops" }],
  salesmen: [{ value: "products", label: "Products" }, { value: "visits", label: "Visits" }, { value: "lines", label: "Orders" }, { value: "shops", label: "Shops" }],
};

/** One shop, dealer or salesman: who it is, the sums, and the same tables limited to it. */
export function PartyDetail({ kind }: { kind: PartyKind }) {
  const p = PARTY[kind], { id } = useParams<{ id: string }>();
  const [filters, setFilters] = useState<DataFilters>({});
  const [tab, setTab] = useState("products");
  const mine = { ...filters, [p.key]: id };
  const { data, error, reload } = useApi<DataPage>(tablePath(kind, mine, { limit: 1 }));
  const r = data?.rows[0];
  const facts = data?.columns.filter((c) => !["money", "pct"].includes(c.kind) && !["name", "orders", "ordered", "delivered", "cancelled", "refused", "open_qty", "returned", "avg_order_qty"].includes(c.key)) ?? [];
  const qty = (k: string, label: string) => <Stat label={label} value={`${num(Number(r![k]))} pcs`} sub={bdt(Number(r![`${k}_value`]))} />;
  return (
    <Page title={r ? String(r.name) : p.one} back={{ href: `/company/data/${kind}`, label: p.title }} ready={!!data}>
      <DataFilterBar value={filters} onChange={setFilters} hide={kind === "shops" ? ["shop_id", "district", "upazila", "union", "locality", "shop_type", "tier"] : [p.key]} />
      {error ? <ErrorBox error={error} onRetry={reload} /> : !data ? <Loading what={`Loading the ${p.one.toLowerCase()}`} /> : !r ? <Empty title="No orders here">Nothing was ordered in these days, or this {p.one.toLowerCase()} is not on your list.</Empty> : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {qty("ordered", "Ordered")}{qty("delivered", "Delivered")}{qty("cancelled", "Cancelled")}{qty("returned", "Given back")}{qty("open_qty", "Still open")}
            <Stat label="Orders" value={num(Number(r.orders))} sub={r.avg_order_qty == null ? undefined : `${num(Number(r.avg_order_qty), 1)} pcs each`} />
          </div>
          <Card title="Details" aside={kind === "dealers" && "Stock and received goods at today’s trade price"}>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3 lg:grid-cols-4" data-testid="party-facts">
              {facts.map((c) => <div key={c.key} className="min-w-0"><dt className="text-ink-3">{c.label}</dt><dd className="break-words text-ink">{[dataCell(c, r[c.key]), valueOf(c.key, r)].filter(Boolean).join(" · ")}</dd></div>)}
            </dl>
          </Card>
          <div className="max-w-full overflow-x-auto"><Toggle value={tab} onChange={setTab} options={TABS[kind]} label="Show" testId="party-tabs" /></div>
          {tab === "products" && <DataTable name="products" title="Products" filters={mine} href={(x) => `/company/data/products/${x.id}`} />}
          {tab === "lines" && <DataTable name="lines" title="Order lines" filters={mine} href={orderLink} />}
          {tab === "visits" && <DataTable name="visits" title="Visits" filters={mine} />}
          {tab === "stock" && <DataTable name="stock" title="Stock after each change" filters={mine} empty="This dealer keeps no stock in the app, so the stock is not known." />}
          {tab === "shops" && <DataTable name="shops" title="Shops" filters={mine} href={(x) => `/company/data/shops/${x.id}`} />}
        </>
      )}
    </Page>
  );
}
