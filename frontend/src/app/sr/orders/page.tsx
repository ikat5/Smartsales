"use client";
import { AppPage } from "@/components/app/AppPage";
import { PhotoRow } from "@/components/app/patterns";
import { Empty, Loading } from "@/components/ui";
import { useLang } from "@/lib/i18n";
import { dhakaToday, readableDay } from "@/lib/inbox";
import { digits, money, toDeliver, type Plan } from "@/lib/order";
import { stopsOf } from "@/lib/srDay";
import { useApi } from "@/lib/useApi";
import { LoadFailed } from "../LoadFailed";

/** The open orders of today's shops: what the salesman brings, and what the dealer has not answered. */
export default function SrOrdersPage() {
  const { t, lang } = useLang();
  const plan = useApi<Plan>("/field/sr/routes");
  if (plan.error) return <LoadFailed error={plan.error} onRetry={plan.reload} />;
  if (!plan.data) return <Loading what={t("bringOrders")} />;
  const all = stopsOf(plan.data).flatMap((s) => (s.orders ?? []).map((o) => ({ o, s })));
  const part = (title: string, rows: typeof all) => rows.length > 0 && (
    <section><h2 className="ap-heading">{title}</h2><ul>{rows.map(({ o, s }) => {
      const name = s.name ?? s.owner_name ?? "";
      return <li key={o.id}><PhotoRow testId="sr-order" href={o.status === "requested" ? `/sr/shops/visit?shop=${s.id}` : `/sr/deliver?order=${o.id}`} name={name} photo={{ name, path: s.picture }}
        fact={<>{o.order_no}, {digits(readableDay(o.delivery_day, dhakaToday(), lang) || o.delivery_day, lang)}<span className="block">{t(o.channel === "shop_app" ? "orderFromApp" : o.channel === "dealer" ? "orderByDealer" : "orderBySr")}</span></>} right={<b className="ap-name shrink-0 tabular-nums">{money(toDeliver(o), lang)}</b>} /></li>;
    })}</ul></section>
  );
  return (
    <AppPage title={t("bringOrders")}>
      {!all.length && <Empty title={t("ordNone")}>{t("ordNoneText")}</Empty>}
      {part(t("ordToBring"), all.filter((x) => x.o.status !== "requested"))}
      {part(t("ordWaiting"), all.filter((x) => x.o.status === "requested"))}
    </AppPage>
  );
}
