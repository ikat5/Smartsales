"use client";
import { useState } from "react";
import { DaysGraph, MonthPick, type Metric } from "@/components/app/DaysGraph";
import { Facts } from "@/components/app/Numbers";
import { Bar, Card, ErrorBox, Loading, Page } from "@/components/ui";
import type { MonthDays } from "@/lib/dealerDay";
import { useLang, type Key } from "@/lib/i18n";
import { dhakaToday } from "@/lib/inbox";
import { digits, money } from "@/lib/order";
import { percent, type SrMonth } from "@/lib/trading";
import { useApi } from "@/lib/useApi";

type M = "orders" | "deliveries" | "delivered_amount" | "delivered_qty" | "collected" | "visited" | "new_shops" | "verified_shops" | "done";
const METRICS: (Omit<Metric<M>, "label"> & { label: Key })[] = [
  { key: "orders", label: "pfOrders" }, { key: "deliveries", label: "pfDeliveries" }, { key: "delivered_amount", label: "pfSales", kind: "money" }, { key: "delivered_qty", label: "pfQty" }, { key: "collected", label: "pfMoney", kind: "money" },
  { key: "visited", label: "pfVisited" }, { key: "new_shops", label: "pfNew" }, { key: "verified_shops", label: "pfVerified" }, { key: "done", label: "pfDone", kind: "pct" },
];

/** The salesman's targets of this month against the goods that were delivered. */
function Targets() {
  const { t, lang } = useLang();
  const { data: d, error, reload } = useApi<SrMonth>("/field/sr/month");
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!d) return <Loading what={t("rpProducts")} />;
  return (
    <Card title={t("rpProducts")}>
      <p className="text-ink-2">{t("moNote")}</p>
      {!d.products.length ? <p className="mt-3 text-ink">{t("moEmpty")}</p> : (
        <ul className="mt-2 divide-y divide-hairline">
          {d.products.map((p) => (
            <li key={p.product_id} className="space-y-2 py-3" data-testid="month-product">
              <div className="flex justify-between gap-3"><span className="min-w-0 break-words font-medium text-ink">{p.name}</span><span className="tabular-nums text-ink">{percent(p.delivered, p.target, lang)}</span></div>
              <div className="text-ink-2">{digits(t(p.target > 0 ? "moTarget" : "moNoTarget", { done: p.delivered, target: p.target }), lang)}</div>
              {p.target > 0 && <Bar value={p.delivered} max={p.target} label={`${p.name}: ${percent(p.delivered, p.target, lang)}`} />}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** The month of the salesman: sums, one graph for each measure, and the months before. */
export default function MonthPage() {
  const { t, lang } = useLang();
  const today = dhakaToday(), [month, setMonth] = useState(today.slice(0, 7));
  const { data, error, reload } = useApi<MonthDays>(`/field/sr/month-days?month=${month}`);
  const d = data?.month === month ? data : undefined, n = (v: number) => digits(String(v), lang);
  return (
    <Page title={t("moTitle")} back={{ href: "/sr", label: t("homeTab") }}>
      <MonthPick month={month} today={today} onChange={setMonth} />
      {error ? <ErrorBox error={error} onRetry={reload} /> : !d ? <Loading what={t("moTitle")} /> : <>
        <Card><Facts testId="month-sums" rows={[
          [t("pfPresent"), n(d.totals.present)], [t("pfLate"), n(d.totals.late)], [t("pfLeave"), n(d.totals.leave)], [t("pfAbsent"), n(d.totals.absent)], [t("pfDone"), d.totals.completion_pct === null ? "–" : `${n(d.totals.completion_pct)}%`],
          [t("pfVisited"), n(d.totals.visited)], [t("pfOrders"), `${n(d.totals.orders)} · ${money(d.totals.sold, lang)}`], [t("pfDeliveries"), n(d.totals.deliveries)], [t("pfQty"), n(d.totals.delivered_qty)],
          [t("pfSales"), money(d.totals.delivered_amount, lang)], [t("pfMoney"), money(d.totals.collected, lang)], [t("pfNew"), n(d.totals.new_shops)], [t("pfVerified"), n(d.totals.verified_shops)]]} /></Card>
        <Card title={t("moGraph")}><DaysGraph key={month} title={t("moGraph")} metrics={METRICS.map((m) => ({ ...m, label: t(m.label) }))} days={d.days.map((x) => ({ ...x, done: x.assigned ? Math.round((100 * x.completed) / x.assigned) : null }))} /></Card>
      </>}
      {month === today.slice(0, 7) && <Targets />}
    </Page>
  );
}
