"use client";
import { Fragment, useState } from "react";
import { api, download, waitForJob } from "@/lib/api";
import { clearCache, useApi } from "@/lib/useApi";
import { useProduct } from "@/lib/product";
import { bdt, longDate, num } from "@/lib/format";
import { Num } from "@/components/Tag";
import { StatusPill } from "@/components/kit/status-pill";
import { Figure } from "@/components/kit/figure";
import type { Status } from "@/lib/status";
import { Button, Card, DASH, ErrorBox, LinkButton, Loading, NeedsAnalysis, Notice, Page, Stat, Toggle, inputCls } from "@/components/ui";

type Item = {
  shop_id: number; shop_name: string | null; tier: string; upazila: string | null; product_id: number; sku: string; product: string;
  status: string; action: string; why: string[]; has_stock: boolean; on_hand: number | null; on_order: number; forecast_week: number;
  min: number; reorder_point: number; max: number; replenish: number; replenish_value: number; stockout_risk: number | null;
  stockout_date: string | null; days_left: number | null; cover_weeks: number | null; excess: number; excess_value: number;
  holding_cost_month: number; lead_days: number; review_days: number; tag: string;
};
type ShopRow = {
  shop_id: number; name: string | null; tier: string; upazila: string | null; lines: number; with_count: number; out_of_stock: number;
  at_risk: number; reorder: number; overstock: number; replenish_units: number; replenish_value: number; excess_value: number;
  holding_cost_month: number; add_lines: number; remove_lines: number; assortment: string; assortment_why: string;
};
type Assort = { shop_id: number; shop_name: string | null; product_id: number; sku: string; product: string; change: "add" | "remove"; expected_week: number; expected_value_month: number; start_qty: number; why: string[]; tag: string };
type Transfer = { product_id: number; sku: string; from_shop: number; from_name: string | null; to_shop: number; to_name: string | null; qty: number; km: number; value: number };
type Paged<T> = { tag: string; items: T[]; total: number; page: number; page_size: number };
type Totals = Record<"out_of_stock" | "at_risk" | "reorder" | "overstock" | "slow" | "no_stock_count" | "transfers" | "add_lines" | "remove_lines" | "replenish_units" | "replenish_value" | "excess_value" | "holding_cost_month" | "transfer_units", number>;
type Summary = {
  tag: string;
  summary: {
    as_of: string; last_sales_week: string; stock_count_week: string | null; shops: number; shops_with_stock: number; items: number;
    stock_status: "ok" | "missing"; holding_pct_year: number; lead_times: string; stock_tag: string | null; finished_at: string; totals: Totals;
  };
  shops: Paged<ShopRow>;
};
type ListOut = Paged<Item | Assort> & { transfers?: Transfer[]; shops?: Paged<ShopRow> };
type Tab = "risk" | "over" | "range" | "shops" | "all";

// A stock status is colour, icon and word through StatusPill; lines with no status (advice, no count) are a plain grey word.
const STATUS: Record<string, [string, Status | null]> = {
  out_of_stock: ["Out of stock", "problem"], at_risk: ["At risk", "watch"], reorder: ["Reorder", "watch"], ok: ["OK", "good"],
  overstock: ["Too much", "watch"], slow: ["Stopped selling", "watch"], no_stock_count: ["No count", null], not_needed: ["Not needed", null],
};
const RANGE: Record<string, [string, Status | null]> = { expand: ["Expand", null], reduce: ["Reduce", null], swap: ["Swap", null], keep: ["Keep", null] };
const CHANGE: Record<string, [string, Status | null]> = { add: ["Add", null], remove: ["Drop", null] };
const Pill = ({ m, k }: { m: Record<string, [string, Status | null]>; k: string }) => {
  const [word, status] = m[k] ?? [k, null];
  return status ? <StatusPill status={status} label={word} /> : <span className="inline-block whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-[13px] font-medium text-slate-700">{word}</span>;
};
const PAGE = 25;
const shopLabel = (name: string | null, id: number) => name || `Shop ${id}`;

/** Table rows that open to show the reasons behind each recommendation. */
function WhyTable<T>({ head, rows, cells, why, testId }: { head: string[]; rows: T[]; cells: (r: T) => React.ReactNode[]; why: (r: T) => string[]; testId: string }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="overflow-x-auto" data-testid={testId}>
      <table className="min-w-full text-sm tabular-nums">
        <thead>
          <tr className="border-b border-slate-200 text-left text-[13px] text-slate-600">
            {head.map((h) => <th key={h} className="whitespace-nowrap px-2 py-2 font-medium">{h}</th>)}
            <th className="px-2 py-2" />
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <Fragment key={i}>
              <tr className="cursor-pointer border-b border-slate-100 align-top hover:bg-slate-50" onClick={() => setOpen(open === i ? null : i)} data-testid="why-row">
                {cells(r).map((c, j) => <td key={j} className="px-2 py-2">{c}</td>)}
                <td className="whitespace-nowrap px-2 py-2"><button type="button" aria-expanded={open === i} className="min-h-11 px-1 text-sm font-medium text-brand-700 underline-offset-2 hover:underline">{open === i ? "Hide" : "Why?"}</button></td>
              </tr>
              {open === i && (
                <tr className="border-b border-slate-100 bg-teal-50/50">
                  <td colSpan={head.length + 1} className="px-3 py-2">
                    <ul className="list-disc space-y-1 pl-5 text-[13px] text-slate-700" data-testid="why">
                      {why(r).map((w, k) => <li key={k}>{w}</li>)}
                    </ul>
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="py-6 text-center text-sm text-slate-500">Nothing here.</p>}
    </div>
  );
}

function Pager({ page, total, set }: { page: number; total: number; set: (p: number) => void }) {
  const last = Math.max(1, Math.ceil(total / PAGE));
  if (last === 1) return null;
  return (
    <div className="mt-3 flex items-center justify-end gap-2 text-sm text-slate-600">
      <Button kind="secondary" disabled={page <= 1} onClick={() => set(page - 1)}>Previous</Button>
      <span>Page {page} of {last}</span>
      <Button kind="secondary" disabled={page >= last} onClick={() => set(page + 1)}>Next</Button>
    </div>
  );
}

export default function InventoryPage() {
  const [tab, setTab] = useState<Tab>("risk");
  const [q, setQ] = useState("");
  const [product, setProduct] = useProduct();
  const [page, setPage] = useState(1);
  const [shop, setShop] = useState<number | null>(null);
  const [run, setRun] = useState<string | null>(null);
  const products = useApi<{ id: number; sku: string; name: string }[]>("/products").data;
  const sum = useApi<Summary>("/engines/inventory?page_size=1");
  const qs = q ? `&q=${encodeURIComponent(q)}` : "";
  const f = `page=${page}&page_size=${PAGE}${qs}${product ? `&product_id=${product}` : ""}`;
  const path = {
    risk: `/engines/inventory/stockout-risk?${f}`, over: `/engines/inventory/overstock?${f}`, range: `/engines/inventory/assortment?${f}`,
    all: `/engines/inventory/items?${f}`, shops: `/engines/inventory?sort=urgent&page=${page}&page_size=${PAGE}${qs}`,
  }[tab];
  const list = useApi<ListOut>(sum.data ? path : null);
  const detail = useApi<{ shop: ShopRow; items: Item[]; assortment: Assort[]; transfers: Transfer[] }>(shop ? `/engines/inventory/shops/${shop}` : null);

  const head = { title: "Shop stock & range", back: DASH, icon: "box" as const };
  if (sum.notFound) return <Page {...head}><NeedsAnalysis what="stock results" /></Page>;
  if (sum.error) return <Page {...head}><ErrorBox error={sum.error} onRetry={sum.reload} /></Page>;
  if (!sum.data) return <Page {...head} ready={false}><Loading what="Loading stock results" /></Page>;
  const s = sum.data.summary, t = s.totals, tag = sum.data.tag;
  const src = "Inventory engine: demand forecast + delivery plan + shop stock counts";
  const go = (x: Tab) => { setTab(x); setPage(1); };
  // After a new stock count: recalculate only this analysis (the forecast is reused).
  const recalc = async () => {
    setRun("Recalculating…");
    try {
      const { job_id } = await api<{ job_id: string }>("/engines/inventory/run", { method: "POST", json: {} });
      const j = await waitForJob(job_id);
      if (j.status !== "succeeded") throw new Error(j.error || "The recalculation failed.");
      clearCache();
      sum.reload();
      list.reload();
      setRun("Updated.");
    } catch (x) {
      setRun((x as Error).message);
    }
  };
  const items = (list.data?.items ?? []) as Item[];
  const shopBtn = (id: number, name: string | null) => (
    <button type="button" className="text-left font-medium text-teal-800 hover:underline" onClick={(e) => { e.stopPropagation(); setShop(id); }}>{shopLabel(name, id)}</button>
  );
  const stockCell = (r: Item) => (r.has_stock
    ? <span>{num(r.on_hand)}{r.on_order ? <span className="text-slate-500"> +{num(r.on_order)}</span> : null}</span>
    : <span className="text-slate-400">–</span>);
  const sku = (r: { sku: string; product: string }) => <span title={r.product}>{r.sku}</span>;
  const act = (r: Item) => <span className="text-slate-700">{r.action}</span>;

  return (
    <Page
      {...head}
      ready={!!list.data}
      intro={<>For every shop and product: how much stock to keep, what will run out and when, what is too much, and which products to add or drop. Built on the demand forecast (no second forecast). Plan for the week of {longDate(s.as_of)}.</>}
      summary={s.stock_status === "missing" ? (
        <p>No shop stock counts yet, so the page shows <b>how much each shop should keep</b> but not what will run out. Upload a <b>stock</b> file (week, shop, product, units on hand, units on order) on the Data page.</p>
      ) : (
        <>
          <p><b>{num(t.out_of_stock)}</b> product lines are out of stock and <b>{num(t.at_risk)}</b> are likely to run out before a delivery ordered today can arrive. Sending <Num tag={tag} source={src}>{num(t.replenish_units)} units ({bdt(t.replenish_value)})</Num> brings every shop up to its recommended level.</p>
          <p><b>{num(t.overstock + t.slow)}</b> lines hold too much stock, worth <Num tag={tag} source={src}>{bdt(t.excess_value)}</Num>, which costs about <Num tag="estimated" source={`Holding cost ${s.holding_pct_year}% a year: loan rate + storage + shrinkage (estimates)`}>{bdt(t.holding_cost_month)} a month</Num> to hold.{t.transfers ? <> {num(t.transfers)} moves between nearby shops would use {num(t.transfer_units)} of those units.</> : null}</p>
          <p>Product range: <b>{num(t.add_lines)}</b> lines to add where similar shops sell them, <b>{num(t.remove_lines)}</b> to drop because they stopped selling.</p>
        </>
      )}
    >
      {s.stock_status === "missing" && (
        <Notice kind="warn">
          <span className="flex flex-wrap items-center gap-3">Stock counts are missing. <LinkButton href="/company/upload" kind="secondary">Upload stock counts</LinkButton></span>
        </Notice>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="inv-stats">
        <Stat label="Out of stock" value={<Num tag={tag} source={src}><Figure value={t.out_of_stock} unit="count" /></Num>} sub="product lines" />
        <Stat label="Likely to run out" value={<Num tag={tag} source={src}><Figure value={t.at_risk} unit="count" /></Num>} sub={`+ ${num(t.reorder)} at the reorder point`} />
        <Stat label="Too much stock" value={<Num tag={tag} source={src}><Figure value={t.excess_value} unit="bdt" /></Num>} sub={`${num(t.overstock + t.slow)} lines`} />
        <Stat label="Holding cost" value={<Num tag="estimated" source="Excess stock value × holding % a year / 12"><Figure value={t.holding_cost_month} unit="bdt" /></Num>} sub="per month" />
      </div>

      <Card
        title="Recommendations"
        aside={<span>Stock counted {s.stock_count_week ? `in the week of ${longDate(s.stock_count_week)}` : "– none yet"} · {num(s.shops_with_stock)} of {num(s.shops)} shops · lead times from {s.lead_times}</span>}
      >
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <Toggle label="Stock view" value={tab} onChange={go} testId="inv-tabs" options={[
            { value: "risk", label: "Will run out" }, { value: "over", label: "Too much" }, { value: "range", label: "Add / drop products" },
            { value: "shops", label: "By shop" }, { value: "all", label: "All lines" }]} />
          <div className="w-full sm:w-56"><input className={inputCls} placeholder="Search shop or product" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Search shop or product" /></div>
          {tab !== "shops" && (
            <div className="w-full sm:w-56"><select className={inputCls} value={product} onChange={(e) => { setProduct(Number(e.target.value) || 0); setPage(1); }} aria-label="Product">
              <option value="0">All products</option>
              {(products ?? []).map((p) => <option key={p.id} value={p.id}>{p.sku} · {p.name}</option>)}
            </select></div>
          )}
          <Button kind="secondary" testId="inv-recalc" disabled={run === "Recalculating…"} onClick={recalc}>Recalculate with the latest stock count</Button>
          {run && <span className="self-center text-sm text-slate-600" data-testid="inv-recalc-status">{run}</span>}
          <Button kind="secondary" testId="inv-export" onClick={() => download("/engines/inventory/export.csv", "shop_stock_plan.csv")}>Download order list (CSV)</Button>
        </div>
        {list.error && <ErrorBox error={list.error} onRetry={list.reload} />}
        {!list.data && !list.error && <Loading />}
        {list.data && tab === "risk" && (
          <WhyTable testId="inv-risk" rows={items} why={(r) => r.why}
            head={["Shop", "Product", "Status", "In stock", "Keep", "Risk", "Runs out", "Send", "Action"]}
            cells={(r) => [shopBtn(r.shop_id, r.shop_name), sku(r), <Pill key="s" m={STATUS} k={r.status} />, stockCell(r), `${num(r.min)}–${num(r.max)}`,
              r.stockout_risk == null ? "–" : <b key="r">{Math.round(r.stockout_risk * 100)}%</b>,
              r.stockout_date ? (r.days_left === 0 ? "now" : longDate(r.stockout_date)) : "–", <b key="q">{num(r.replenish)}</b>, act(r)]} />
        )}
        {list.data && tab === "over" && (
          <>
            <WhyTable testId="inv-over" rows={items} why={(r) => r.why}
              head={["Shop", "Product", "Status", "In stock", "Max", "Excess", "Value", "Holding / month", "Action"]}
              cells={(r) => [shopBtn(r.shop_id, r.shop_name), sku(r), <Pill key="s" m={STATUS} k={r.status} />, stockCell(r), num(r.max),
                <b key="e">{num(r.excess)}</b>, bdt(r.excess_value), bdt(r.holding_cost_month), act(r)]} />
            {!!list.data.transfers?.length && (
              <div className="mt-4">
                <h3 className="mb-1 text-sm font-semibold text-slate-800">Move stock between nearby shops</h3>
                <ul className="space-y-1 text-sm text-slate-700" data-testid="inv-transfers">
                  {list.data.transfers.slice(0, 20).map((m, i) => <li key={i}>{num(m.qty)} × {m.sku}: {shopLabel(m.from_name, m.from_shop)} → {shopLabel(m.to_name, m.to_shop)} ({num(m.km)} km, {bdt(m.value)})</li>)}
                </ul>
              </div>
            )}
          </>
        )}
        {list.data && tab === "range" && (
          <WhyTable testId="inv-range" rows={(list.data.items ?? []) as Assort[]} why={(r) => r.why}
            head={["Shop", "Change", "Product", "Expected sales", "Value / month", "Start with"]}
            cells={(r) => [shopBtn(r.shop_id, r.shop_name), <Pill key="c" m={CHANGE} k={r.change} />,
              <span key="p">{r.sku} <span className="text-slate-500">{r.product}</span></span>, r.change === "add" ? `${num(r.expected_week, 1)} a week` : "–",
              r.change === "add" ? <Num key="v" tag={r.tag} source="Median forecast of similar shops × price to retailer">{bdt(r.expected_value_month)}</Num> : "–",
              r.change === "add" ? num(r.start_qty) : "–"]} />
        )}
        {list.data && tab === "shops" && (
          <WhyTable testId="inv-shops" rows={list.data.shops?.items ?? []} why={(r) => [r.assortment_why, `${num(r.with_count)} of ${num(r.lines)} lines have a stock count.`]}
            head={["Shop", "Upazila", "Tier", "Out", "At risk", "Too much", "Send", "Excess value", "Range"]}
            cells={(r) => [shopBtn(r.shop_id, r.name), r.upazila ?? "–", r.tier, num(r.out_of_stock), num(r.at_risk), num(r.overstock), num(r.replenish_units), bdt(r.excess_value), <Pill key="g" m={RANGE} k={r.assortment} />]} />
        )}
        {list.data && tab === "all" && (
          <WhyTable testId="inv-all" rows={items} why={(r) => r.why}
            head={["Shop", "Product", "Status", "In stock", "Forecast / week", "Min", "Reorder at", "Max", "Send", "Action"]}
            cells={(r) => [shopBtn(r.shop_id, r.shop_name), sku(r), <Pill key="s" m={STATUS} k={r.status} />, stockCell(r), num(r.forecast_week, 1),
              num(r.min), num(r.reorder_point), num(r.max), num(r.replenish), act(r)]} />
        )}
        {list.data && <Pager page={page} total={(tab === "shops" ? list.data.shops?.total : list.data.total) ?? 0} set={setPage} />}
      </Card>

      {shop && (
        <Card title={<>Shop: {shopLabel(detail.data?.shop.name ?? null, shop)}</>} aside={<button type="button" className="min-h-11 px-2 text-sm font-medium text-teal-700 hover:underline" onClick={() => setShop(null)}>Close</button>}>
          {!detail.data ? <Loading /> : (
            <div className="space-y-3" data-testid="inv-shop">
              <p className="text-sm text-slate-700">{detail.data.shop.upazila ?? ""} · tier {detail.data.shop.tier} · <Pill m={RANGE} k={detail.data.shop.assortment} /> {detail.data.shop.assortment_why}</p>
              <WhyTable testId="inv-shop-lines" rows={detail.data.items.filter((i) => i.status !== "not_needed")} why={(r) => r.why}
                head={["Product", "Status", "In stock", "Min", "Reorder at", "Max", "Send", "Action"]}
                cells={(r) => [sku(r), <Pill key="s" m={STATUS} k={r.status} />, stockCell(r), num(r.min), num(r.reorder_point), num(r.max), num(r.replenish), act(r)]} />
              {!!detail.data.assortment.length && (
                <div>
                  <h3 className="mb-1 text-sm font-semibold text-slate-800">Range changes</h3>
                  <ul className="space-y-1 text-sm text-slate-700">
                    {detail.data.assortment.map((a, i) => <li key={i}><Pill m={CHANGE} k={a.change} /> {a.sku}: {a.why.join(" ")}</li>)}
                  </ul>
                </div>
              )}
            </div>
          )}
        </Card>
      )}

      <Card title="How the numbers are made">
        <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
          <li>Demand comes from the 8-week forecast for each shop and product; its likely range sets the safety stock. Seasons and festivals in the forecast carry through.</li>
          <li>Each shop must hold enough for the delivery time (from its upazila&apos;s delivery way) plus the days until the next salesman visit: A shops weekly, B every two weeks, C monthly.</li>
          <li>Safety stock keeps 98% (A), 95% (B) or 90% (C) of these periods free of stock-outs. Delivery times are estimates and allowed to vary by 30%.</li>
          <li>Stock counts older than the last sales week are rolled forward by subtracting the sales since then.</li>
          <li>Too much stock: above the maximum plus 25% and more than 8 weeks of sales, or a line with no sale in 12 weeks. Holding cost {s.holding_pct_year}% a year of the stock&apos;s cost (loan rate, storage and shrinkage; estimates).</li>
          <li>Products to add: carried by at least half of similar shops, with the median forecast of the shops that carry them.</li>
        </ul>
      </Card>
    </Page>
  );
}
