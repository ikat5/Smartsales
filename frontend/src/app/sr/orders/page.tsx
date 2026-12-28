"use client";
import { AppPage } from "@/components/app/AppPage";
import { PhotoRow } from "@/components/app/patterns";
import { Empty, Loading } from "@/components/ui";
import { useLang } from "@/lib/i18n";
import { orderStatusKey } from "@/lib/delivery";
import { dhakaToday, readableDay } from "@/lib/inbox";
import { digits, money, toDeliver, type DealerOrder, type Plan } from "@/lib/order";
import { stopsOf } from "@/lib/srDay";
import { ORDERS_MS, useApi, useRefresh } from "@/lib/useApi";
import { LoadFailed } from "../LoadFailed";

/** Open orders: what the salesman brings today, what the dealer has not answered, and orders of the dealer's other shops. */
export default function SrOrdersPage() {
  const { t, lang } = useLang();
  const plan = useApi<Plan>("/field/sr/routes");
  const more = useApi<DealerOrder[]>("/field/sr/open-orders"); // today's orders show without it
  useRefresh(ORDERS_MS, plan.reload, more.reload);
  if (plan.error) return <LoadFailed error={plan.error} onRetry={plan.reload} />;
  if (!plan.data) return <Loading what={t("bringOrders")} />;
  const all = stopsOf(plan.data).flatMap((s) => (s.orders ?? []).map((o) => ({ o, s })));
  const here = new Set(all.map((x) => x.o.id)), others = (more.data ?? []).filter((o) => !here.has(o.id));
  const from = (channel?: string) => channel === "shop_app" ? "orderFromApp" as const : channel === "dealer" ? "orderByDealer" as const : "orderBySalesman" as const;
  const part = (title: string, rows: typeof all) => rows.length > 0 && (
    <section><h2 className="ap-heading">{title}</h2><ul>{rows.map(({ o, s }) => {
      const name = s.name ?? s.owner_name ?? "";
      return <li key={o.id}><PhotoRow testId="sr-order" href={o.status === "requested" ? `/sr/shops/visit?shop=${s.id}` : `/sr/deliver?order=${o.id}`} name={name} photo={{ name, path: s.picture }}
        fact={<>{o.order_no}, {digits(readableDay(o.delivery_day, dhakaToday(), lang) || o.delivery_day, lang)}<span className="block">{t(o.channel === "shop_app" ? "orderFromApp" : o.channel === "dealer" ? "orderByDealer" : "orderBySr")}</span></>} right={<b className="ap-name shrink-0 tabular-nums">{money(toDeliver(o), lang)}</b>} /></li>;
    })}</ul></section>
  );
  return (
    <AppPage title={t("bringOrders")}>
      {!all.length && !others.length && <Empty title={t("ordNone")}>{t("ordNoneText")}</Empty>}
      {part(t("ordToBring"), all.filter((x) => x.o.status !== "requested"))}
      {part(t("ordWaiting"), all.filter((x) => x.o.status === "requested"))}
      {others.length > 0 && <section data-testid="other-orders"><h2 className="ap-heading">{t("ordOthers")}</h2><p className="ap-detail">{t("ordOthersText")}</p><ul>{others.map((o) => (
        <li key={o.id}><PhotoRow testId="other-order" name={o.shop} photo={{ name: o.shop }} fact={<>{o.order_no}, {t(orderStatusKey(o.status))}<span className="block">{t(from(o.channel))}</span></>} right={<b className="ap-name shrink-0 tabular-nums">{money(toDeliver(o), lang)}</b>} /></li>
      ))}</ul></section>}
    </AppPage>
  );
}
