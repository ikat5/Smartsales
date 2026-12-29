"use client";
import { AppPage } from "@/components/app/AppPage";
import { Glyph } from "@/components/app/Glyph";
import { Photo, PhotoRow } from "@/components/app/patterns";
import { StatusPill } from "@/components/kit/status-pill";
import { STATUS_OF } from "@/components/OrderBoard";
import { Empty, LinkButton, Loading } from "@/components/ui";
import { orderStatusKey } from "@/lib/delivery";
import { useLang, type Key } from "@/lib/i18n";
import { dhakaToday, readableDay } from "@/lib/inbox";
import { digits, money } from "@/lib/order";
import type { MyShop, ShopOrder, ShopProduct } from "@/lib/shop";
import { isOpenOrder } from "@/lib/shopApp";
import { ORDERS_MS, useApi, useRefresh } from "@/lib/useApi";
import { LoadFailed } from "../../sr/LoadFailed";

/** The shop's orders, those still coming first; a tap follows one. */
export default function ShopOrdersPage() {
  const { t, lang } = useLang();
  const shop = useApi<MyShop>("/shops/me"), open = !!shop.data?.can_order;
  const orders = useApi<ShopOrder[]>(open ? "/shops/me/orders" : null);
  const products = useApi<ShopProduct[]>(open ? "/shops/me/products" : null).data; // only for the pictures
  useRefresh(ORDERS_MS, orders.reload);
  const failed = shop.error ?? orders.error;
  if (failed) return <LoadFailed error={failed} onRetry={() => { shop.reload(); orders.reload(); }} />;
  if (!shop.data || (open && !orders.data)) return <Loading what={t("orders")} />;
  if (!orders.data?.length) return <AppPage title={t("orders")}><Empty title={t("ordersEmpty")} action={open && <LinkButton href="/shop/goods" size="lg">{t("buy")}</LinkButton>}>{t(open ? "myOrdersEmptyText" : "notYetOrder")}</Empty></AppPage>;
  const part = (title: Key, rows: ShopOrder[]) => rows.length > 0 && (
    <section><h2 className="ap-heading">{t(title)}</h2><ul>{rows.map((o) => (
      <li key={o.id}><PhotoRow testId="shop-order" href={`/shop/orders/track?order=${o.id}`} name={money(o.total, lang)} lead={o.lines[0] ? <Photo name={o.lines[0].name} path={products?.find((p) => p.id === o.lines[0].product_id)?.picture} /> : <Glyph name="receipt" />}
        fact={<>{digits(`${readableDay(o.delivery_day, dhakaToday(), lang) || o.delivery_day}, ${t("nProducts", { n: o.lines.length })}`, lang)}<span className="block" data-testid="order-source">{t(o.own ? "shFromApp" : "bySalesman")}</span>{!!o.delivered_total && !!o.pending_qty && <b className="block text-ink" data-testid="order-left">{digits(t("odLeft", { n: o.pending_qty, amount: money(o.pending_total_value ?? 0, lang) }), lang)}</b>}</>}
        right={<StatusPill status={STATUS_OF[o.status]} label={t(orderStatusKey(o.status))} testId="order-status" />} /></li>))}</ul></section>
  );
  return <AppPage title={t("orders")}>{part("ordComing", orders.data.filter(isOpenOrder))}{part("ordBefore", orders.data.filter((o) => !isOpenOrder(o)))}</AppPage>;
}
