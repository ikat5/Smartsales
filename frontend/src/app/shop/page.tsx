"use client";
import Link from "next/link";
import { Suspense, useState } from "react";
import { MyShop } from "@/components/MyShop";
import { NewsBell } from "@/components/NewsBell";
import { useSession } from "@/components/Shell";
import { Glyph } from "@/components/app/Glyph";
import { Foot, Photo, PhotoRow, Stepper, TotalBar } from "@/components/app/patterns";
import { Empty, Loading, Notice } from "@/components/ui";
import { useRouter } from "next/navigation";
import { useLang } from "@/lib/i18n";
import { dhakaToday, readableDay } from "@/lib/inbox";
import { cartTotal, digits, filterProducts, money, reviewLines, setQty } from "@/lib/order";
import { orderStatusKey } from "@/lib/delivery";
import type { MyShop as Mine, ShopOrder, ShopProduct } from "@/lib/shop";
import { isOpenOrder, oftenFirst } from "@/lib/shopApp";
import { useApi } from "@/lib/useApi";
import { useCart } from "@/lib/useCart";
import { LoadFailed } from "../sr/LoadFailed";

const MOST = 10_000; // pieces of one product in an order, as on the server

function Home({ shop }: { shop: Mine }) {
  const { t, lang } = useLang();
  const { me } = useSession();
  const router = useRouter();
  const products = useApi<ShopProduct[]>("/shops/me/products"), orders = useApi<ShopOrder[]>("/shops/me/orders");
  const { cart, change } = useCart(me.user_id);
  const [find, setFind] = useState("");
  if (products.error) return <LoadFailed error={products.error} onRetry={products.reload} />;
  if (!products.data || (!orders.data && !orders.error)) return <Loading what={t("tabShop")} />;
  const { list, often } = oftenFirst(products.data, orders.data ?? []), shown = filterProducts(list, find);
  const chosen = reviewLines(cart, products.data), last = orders.data?.find((o) => o.status !== "cancelled"), coming = orders.data?.find(isOpenOrder);
  return (
    <div data-ready="1">
      <div className="ap-head ap-head-round">
        <div className="mx-auto max-w-[600px]">
          <div className="flex min-h-12 items-center justify-between gap-3"><h1 className="ap-title min-w-0 truncate">{shop.shop_name}</h1><NewsBell role="shop" /></div>
          <label className="ap-search"><Glyph name="search" size={22} /><input type="search" value={find} placeholder={t("whatNeed")} aria-label={t("findProduct")} onChange={(e) => setFind(e.target.value)} data-testid="product-search" /></label>
        </div>
      </div>
      <div className="ap-screen space-y-5">
        {coming && !find && <PhotoRow testId="coming" href={`/shop/orders/track?order=${coming.id}`} lead={<span className="ap-quick"><Glyph name="truck" /></span>} name={t(orderStatusKey(coming.status))}
          fact={digits(`${readableDay(coming.delivery_day, dhakaToday(), lang) || coming.delivery_day}, ${money(coming.total, lang)}`, lang)} right={<Glyph name="right" size={18} />} />}
        {last && !find && (
          <Link href={`/shop/buy?again=${last.id}`} className="ap-again" data-testid="again"><span className="min-w-0"><b className="ap-name block">{t("againTitle")}</b><span className="block">{digits(t("nProducts", { n: last.lines.length }), lang)}, {money(last.total, lang)}</span></span>
            <span className="flex shrink-0 -space-x-5">{last.lines.slice(0, 2).map((l) => <Photo key={l.product_id} name={l.name} path={products.data!.find((p) => p.id === l.product_id)?.picture} size={68} />)}</span></Link>)}
        {!products.data.length ? <Empty title={t("catalogEmpty")}>{t("catalogEmptyText")}</Empty> : (
          <section>
            <h2 className="ap-heading mb-3">{t(find ? "searchFound" : often ? "oftenTitle" : "allGoods")}</h2>
            {!shown.length && <Notice>{t("nothingFound")}</Notice>}
            <ul className="grid grid-cols-2 gap-x-3.5 gap-y-5">
              {shown.map((p) => (
                <li key={p.id} data-testid="product-row" className="min-w-0">
                  <div className="ap-goods"><Photo name={p.name} path={p.picture} size={128} /><span><Stepper dark product={p.name} qty={cart[p.id]?.qty ?? 0} onChange={(n) => change(setQty(cart, p.id, Math.min(n, MOST)))} /></span></div>
                  <div className="mt-2 flex items-start justify-between gap-2"><span className="ap-name min-w-0 break-words">{p.name}</span><b className="ap-name shrink-0">{money(p.price, lang)}</b></div>
                  {p.mrp != null && <span className="ap-detail block">{t("mrpIs", { price: money(p.mrp, lang) })}</span>}
                  {p.case_size != null && <span className="ap-detail block">{digits(t("caseOf", { n: p.case_size }), lang)}</span>}
                  {p.in_stock === false && <span className="ap-detail block font-semibold !text-problem-700" data-testid="in-stock">{t("notInStock")}</span>}
                </li>))}
            </ul>
          </section>)}
        {chosen.length > 0 && <><div className="h-16" aria-hidden /><Foot><TotalBar count={digits(t("nProducts", { n: chosen.length }), lang)} total={money(cartTotal(cart, products.data), lang)} action={t("reviewWord")} onClick={() => router.push("/shop/buy")} testId="review-order" /></Foot></>}
      </div>
    </div>
  );
}

/** Goods to order. A shop that is not approved yet sees the state of its request here. */
export default function ShopPage() {
  const { t } = useLang();
  const shop = useApi<Mine>("/shops/me"); // asked anew: the approval may be newer than the sign-in on this phone
  if (shop.error) return <LoadFailed error={shop.error} onRetry={shop.reload} />;
  if (!shop.data) return <Loading what={t("tabShop")} />;
  return shop.data.can_order ? <Home shop={shop.data} /> : <Suspense fallback={<Loading />}><MyShop /></Suspense>;
}
