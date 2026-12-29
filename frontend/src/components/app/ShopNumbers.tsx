"use client";
import { Facts } from "@/components/app/Numbers";
import type { ShopNumbers } from "@/lib/dealerDay";
import { useLang } from "@/lib/i18n";
import { dhakaToday, readableDay } from "@/lib/inbox";
import { digits, money } from "@/lib/order";

/** Everything the dealer knows about one shop in numbers. */
export function ShopFacts({ s }: { s: ShopNumbers }) {
  const { t, lang } = useLang();
  const day = (d: string | null) => d && digits(readableDay(d, dhakaToday(), lang) || d, lang), n = (v: number) => digits(String(v), lang);
  return <Facts testId="shop-facts" rows={[
    [t("saCode"), s.code], [t("saSalesman"), s.salesman], [t("saOrders"), digits(t("saOrdersLine", { all: s.orders, done: s.completed, open: s.pending + s.requested, no: s.cancelled }), lang)],
    [t("saSales"), digits(`${t("qtyPieces", { n: s.delivered_qty })} · `, lang) + money(s.sales, lang)], [t("saOlder"), s.older_dues ? money(s.older_dues, lang) : null], [t("saPaid"), money(s.paid, lang)], [t("saCredits"), s.credits ? money(s.credits, lang) : null], [t("saOwes"), money(s.owed, lang)],
    [t("saPending"), s.pending_qty ? `${digits(t("qtyPieces", { n: s.pending_qty }), lang)} · ${money(s.pending_amount, lang)}` : n(0)],
    [t("saLastOrder"), day(s.last_order)], [t("saLastDelivery"), day(s.last_delivery)], [t("saNextDelivery"), day(s.next_delivery)], [t("saLastPay"), day(s.last_payment)], [t("saNextPay"), day(s.promised_day)], [t("saLastVisit"), day(s.last_visit)],
  ]} />;
}
