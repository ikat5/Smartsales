"use client";
import { useState } from "react";
import { AppPage } from "@/components/app/AppPage";
import { Tabs } from "@/components/app/Numbers";
import { PhotoRow } from "@/components/app/patterns";
import { Empty, Loading } from "@/components/ui";
import { orderStatusKey } from "@/lib/delivery";
import { useLang } from "@/lib/i18n";
import { dhakaToday, readableDay } from "@/lib/inbox";
import { digits, money, type Plan } from "@/lib/order";
import { ORDER_TABS, inTab, stopsOf, type DayOrder, type OrderTab } from "@/lib/srDay";
import { ORDERS_MS, useApi, useRefresh } from "@/lib/useApi";
import { LoadFailed } from "../LoadFailed";

/** The orders of the dealer's shops: written today, to deliver, part given, delivered and cancelled. */
export default function SrOrdersPage() {
  const { t, lang } = useLang();
  const orders = useApi<DayOrder[]>("/field/sr/day-orders"), plan = useApi<Plan>("/field/sr/routes").data; // the plan says which orders can be delivered today
  const [tab, setTab] = useState<OrderTab>("bring");
  useRefresh(ORDERS_MS, orders.reload);
  if (orders.error && !orders.data) return <LoadFailed error={orders.error} onRetry={orders.reload} />;
  if (!orders.data) return <Loading what={t("odTitle")} />;
  const today = dhakaToday(), mine = new Map(stopsOf(plan).map((s) => [s.id, s])), day = (d: string) => digits(readableDay(d, today, lang) || d, lang), n = (v: number) => digits(String(v), lang);
  const rows = orders.data.filter((o) => inTab(o, tab, today)).sort((a, b) => Number(mine.has(b.shop_id)) - Number(mine.has(a.shop_id))); // the shops of today's route first
  const link = (o: DayOrder) => !mine.has(o.shop_id) ? undefined : o.status === "requested" ? `/sr/shops/visit?shop=${o.shop_id}` : o.pending_qty > 0 ? `/sr/deliver?order=${o.id}` : undefined;
  return (
    <AppPage title={t("odTitle")}>
      <Tabs<OrderTab> label={t("odTitle")} value={tab} onChange={setTab} testId="order-tabs" options={ORDER_TABS.map((v) => ({ value: v, label: t(`od_${v}`), count: v === "bring" || v === "part" || v === "new" ? orders.data!.filter((o) => inTab(o, v, today)).length : undefined }))} />
      {!rows.length ? <Empty title={t("odNone")} /> : <ul>{rows.map((o) => (
        <li key={o.id}><PhotoRow testId="sr-order" href={link(o)} name={o.shop} photo={{ name: o.shop, path: mine.get(o.shop_id)?.picture }} right={<b className="ap-name shrink-0 tabular-nums">{money(o.total, lang)}</b>}
          fact={<>{o.order_no}, {day(o.delivery_day)} · {t(orderStatusKey(o.status))}
            <span className="block">{t(o.channel === "shop_app" ? "orderFromApp" : o.channel === "dealer" ? "orderByDealer" : o.mine ? "orderBySr" : "orderBySalesman")}</span>
            {o.lines.map((l) => <span key={l.product_id} className="block break-words">{l.name}: {l.delivered_qty == null ? t("reviewLine", { qty: n(l.qty), price: money(l.unit_price, lang) }) : t("odGot", { got: n(l.delivered_qty), n: n(l.qty) })}</span>)}
            {o.pending_qty > 0 && o.delivered_total > 0 && <b className="block text-ink" data-testid="order-left">{t("odLeft", { n: n(o.pending_qty), amount: money(o.pending_total_value, lang) })}</b>}</>} /></li>
      ))}</ul>}
      {!mine.size && tab === "bring" && rows.length > 0 && <p className="ap-detail">{t("noRouteToday")}</p>}
    </AppPage>
  );
}
