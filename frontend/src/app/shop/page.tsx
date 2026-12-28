"use client";
import Link from "next/link";
import { Suspense, useState } from "react";
import { MyShop } from "@/components/MyShop";
import { NewsBell } from "@/components/NewsBell";
import { useSession } from "@/components/Shell";
import { DayChart } from "@/components/app/DayChart";
import { Glyph } from "@/components/app/Glyph";
import { PhotoRow } from "@/components/app/patterns";
import { Tiles, type Tile } from "@/components/app/Tiles";
import { Loading } from "@/components/ui";
import type { Account } from "@/lib/dealerOps";
import { orderStatusKey } from "@/lib/delivery";
import { useLang } from "@/lib/i18n";
import { dhakaToday, readableDay } from "@/lib/inbox";
import { digits, money } from "@/lib/order";
import { barDay } from "@/lib/pastDays";
import type { MyShop as Mine, ShopOrder } from "@/lib/shop";
import { isOpenOrder } from "@/lib/shopApp";
import { ORDERS_MS, useApi, useRefresh } from "@/lib/useApi";
import { useCart } from "@/lib/useCart";
import { LoadFailed } from "../sr/LoadFailed";

/** The shop owner's first page: what is owed, what comes, every function as a box, and the last orders as a graph. */
function Home({ shop }: { shop: Mine }) {
  const { t, lang } = useLang();
  const { me } = useSession();
  const orders = useApi<ShopOrder[]>("/shops/me/orders"), account = useApi<Account>("/shops/me/account").data; // the boxes work without both
  useRefresh(ORDERS_MS, orders.reload); // also an order that the salesman writes now
  const { cart } = useCart(me.user_id);
  const [picked, setPicked] = useState<string | null>(null);
  if (!orders.data && !orders.error) return <Loading what={t("tabShop")} />;
  const real = (orders.data ?? []).filter((o) => o.status !== "cancelled"), last = real[0], coming = real.find(isOpenOrder), week = real.slice(0, 7).reverse();
  const day = (d: string) => digits(readableDay(d, dhakaToday(), lang) || d, lang);
  const tiles: Tile[] = [
    { href: "/shop/goods", icon: "box", label: t("buyShort"), tone: "sun" },
    ...(last ? [{ href: `/shop/buy?again=${last.id}`, icon: "undo", label: t("againTitle"), tone: "green" } as Tile] : []),
    ...(Object.keys(cart).length ? [{ href: "/shop/buy", icon: "receipt", label: t("yourOrder"), tone: "navy", count: Object.keys(cart).length } as Tile] : []), // the cart, only with goods in it
    { href: "/shop/orders", icon: "truck", label: t("orders"), tone: "green" },
    { href: "/shop/account", icon: "wallet", label: t("tabAccount"), tone: "rose" },
    { href: "/shop/me", icon: "shop", label: t("tabShop"), tone: "navy" },
  ];
  return (
    <div data-ready="1">
      <div className="ap-head ap-head-round">
        <div className="mx-auto max-w-[600px]">
          <div className="flex min-h-12 items-center justify-between gap-3"><h1 className="ap-title min-w-0 truncate">{shop.shop_name}</h1><NewsBell role="shop" /></div>
          {account && account.owed != null && <Link href="/shop/account" className="block" data-testid="owed"><span className="ap-text block">{t("shOwe")}</span><b className="ap-figure block">{money(account.owed, lang)}</b></Link>}
        </div>
      </div>
      <div className="ap-screen space-y-7 !pt-6">
        {coming && <PhotoRow testId="coming" href={`/shop/orders/track?order=${coming.id}`} lead={<span className="ap-quick"><Glyph name="truck" /></span>} name={t(orderStatusKey(coming.status))}
          fact={`${day(coming.delivery_day)}, ${money(coming.total, lang)}`} right={<Glyph name="right" size={18} />} />}
        <Tiles items={tiles} label={t("homeTab")} />
        {week.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3"><h2 className="ap-heading">{t("lastOrders")}</h2><Link href="/shop/orders" className="ap-link">{t("seeAll")}</Link></div>
            <DayChart label={t("lastOrders")} value={picked} onChange={setPicked} bars={week.map((o) => { const b = barDay(o.order_day, lang); return { key: String(o.id), label: `${b.date}\n${b.month}`, title: `${day(o.order_day)}, ${t(orderStatusKey(o.status))}`, value: o.total, text: money(o.total, lang) }; })} />
          </section>
        )}
      </div>
    </div>
  );
}

/** A shop that is not approved yet sees the state of its request here. */
export default function ShopPage() {
  const { t } = useLang();
  const shop = useApi<Mine>("/shops/me"); // asked anew: the approval may be newer than the sign-in on this phone
  if (shop.error) return <LoadFailed error={shop.error} onRetry={shop.reload} />;
  if (!shop.data) return <Loading what={t("tabShop")} />;
  return shop.data.can_order ? <Home shop={shop.data} /> : <Suspense fallback={<Loading />}><MyShop /></Suspense>;
}
