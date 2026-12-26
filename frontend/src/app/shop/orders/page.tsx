"use client";
import { StatusPill } from "@/components/kit/status-pill";
import { STATUS_OF } from "@/components/OrderBoard";
import { Card, Details, Empty, LinkButton, Loading, Page } from "@/components/ui";
import { stamp } from "@/lib/format";
import { useLang } from "@/lib/i18n";
import { dhakaToday, readableDay } from "@/lib/inbox";
import { orderStatusKey } from "@/lib/delivery";
import { digits, money } from "@/lib/order";
import { orderEventKey, type MyShop, type ShopOrder } from "@/lib/shop";
import { useApi } from "@/lib/useApi";
import { LoadFailed } from "../../sr/LoadFailed";

export default function ShopOrdersPage() {
  const { t, lang } = useLang();
  const shop = useApi<MyShop>("/shops/me");
  const open = !!shop.data?.can_order;
  const orders = useApi<ShopOrder[]>(open ? "/shops/me/orders" : null);
  const failed = shop.error ?? orders.error;
  if (failed) return <LoadFailed error={failed} onRetry={() => { shop.reload(); orders.reload(); }} />;
  if (!shop.data || (open && !orders.data)) return <Loading what={t("orders")} />;
  if (!orders.data?.length) return <Page title={t("orders")}><Empty title={t("ordersEmpty")} action={open && <LinkButton href="/shop/buy" size="lg">{t("buy")}</LinkButton>}>{t(open ? "myOrdersEmptyText" : "notYetOrder")}</Empty></Page>;
  const today = dhakaToday();
  const n = (v: number) => digits(String(v), lang);
  return (
    <Page title={t("orders")}>
      {orders.data.map((o) => (
        <Card key={o.id}>
          <article className="space-y-3" data-testid="shop-order" aria-label={t("orderNo", { no: o.order_no })}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-mono text-ink">{o.order_no}</h2>
              <StatusPill status={STATUS_OF[o.status]} label={t(orderStatusKey(o.status))} testId="order-status" />
            </div>
            <div className="flex flex-wrap justify-between gap-2 text-ink">
              <span>{t("deliveryDay")}: {readableDay(o.delivery_day, today, lang) || digits(o.delivery_day, lang)}</span>
              <span className="font-semibold tabular-nums">{money(o.total, lang)}</span>
            </div>
            {!o.own && <p className="text-ink-2">{t("bySalesman")}</p>}
            <ul className="divide-y divide-hairline">
              {o.lines.map((l) => (
                <li key={l.product_id} className="flex flex-wrap justify-between gap-2 py-2">
                  <span className="min-w-0 break-words text-ink">{l.name}</span>
                  <span className="text-ink-2">{l.delivered_qty == null ? t("qtyPieces", { n: n(l.qty) }) : t("qtyGot", { got: n(l.delivered_qty), ordered: n(l.qty) })}</span>
                </li>
              ))}
            </ul>
            {o.events.length > 0 && (
              <Details summary={t("appHistory")}>
                <ol className="space-y-2" data-testid="order-history">
                  {o.events.map((e, i) => (
                    <li key={i}><span className="font-medium text-ink">{t(orderEventKey(e.status))}</span> <time className="text-ink-2">{digits(stamp(e.ts), lang)}</time>{e.reason && <p className="break-words text-ink-2">{e.reason}</p>}</li>
                  ))}
                </ol>
              </Details>
            )}
            {o.dealer && <p className="text-ink-2">{t("roleDealer")}: {o.dealer}{o.dealer_phone && <> · <a className="inline-flex min-h-12 items-center underline" href={`tel:${o.dealer_phone}`}>{digits(o.dealer_phone, lang)}</a></>}</p>}
            <LinkButton href={`/shop/buy?again=${o.id}`} kind="secondary" size="lg">{t("again")}</LinkButton>
          </article>
        </Card>
      ))}
    </Page>
  );
}
