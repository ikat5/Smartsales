"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useRef, useState } from "react";
import { AppPage } from "@/components/app/AppPage";
import { Glyph } from "@/components/app/Glyph";
import { Btn, Foot, PhotoRow, Stepper, TotalBar } from "@/components/app/patterns";
import { Drawer, DrawerContent, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/kit/drawer";
import { Empty, ErrorBox, Loading, Notice, inputCls } from "@/components/ui";
import { useLang } from "@/lib/i18n";
import { cartOver } from "@/lib/trading";
import { cartTotal, digits, filterProducts, money, reviewLines, setQty, type Cart, type Product } from "@/lib/order";
import { QUEUED, send } from "@/lib/outbox";
import { findShops, type FoundShop } from "@/lib/pastDays";
import { orderLines, type ShopOrder } from "@/lib/shop";
import { useApi } from "@/lib/useApi";
import { LoadFailed } from "../LoadFailed";

const SHOWN = 40; // rows; the search finds the others
const MOST = 10_000; // pieces of one product in an order, as on the server
const HERE = "/sr/new-order";

/** Step 1: find the shop. */
function Find({ shops }: { shops: FoundShop[] }) {
  const { t, lang } = useLang();
  const [text, setText] = useState("");
  const found = findShops(shops, text);
  return (
    <AppPage title={t("shopOrder")} back="/sr" intro={t("shopOrderText")}>
      <label className="ap-note !py-1 flex items-center gap-3"><Glyph name="search" size={22} /><input type="search" className="min-w-0 flex-1 bg-transparent" value={text} placeholder={t("findShop")} aria-label={t("findShop")} onChange={(e) => setText(e.target.value)} data-testid="shop-search" /></label>
      {!shops.length ? <Empty title={t("noShopsGiven")}>{t("noShopsGivenText")}</Empty> : !found.length && <Notice>{t("nothingFound")}</Notice>}
      <ul>
        {found.slice(0, SHOWN).map((s) => (
          <li key={s.id}><PhotoRow testId="found-shop" href={`${HERE}?shop=${s.id}`} photo={{ name: s.name }} name={s.name} right={<Glyph name="right" size={18} />}
            fact={<>{[s.owner_name, s.market].filter(Boolean).join(", ")}{!!s.owed && <span className="block">{t("owesAmount", { amount: money(s.owed, lang) })}</span>}{s.closed && <span className="block">{t("why_closed")}</span>}</>} /></li>
        ))}
      </ul>
      {found.length > SHOWN && <p className="ap-detail">{digits(t("shopsMore", { n: found.length - SHOWN }), lang)}</p>}
    </AppPage>
  );
}

/** Step 2: the goods. The dealer answers the order; it is not a visit. */
function Goods({ shop, products }: { shop: FoundShop; products: Product[] }) {
  const { t, lang } = useLang();
  const router = useRouter();
  const [cart, setCart] = useState<Cart>({});
  const [text, setText] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<ShopOrder | typeof QUEUED | null>(null);
  const key = useRef<string | null>(null); // the same cart sent twice is one order
  async function go(how: "phone" | "verbal") {
    setBusy(true);
    setProblem(null);
    key.current ??= crypto.randomUUID();
    try {
      setDone(await send<ShopOrder>(`/field/sr/shops/${shop.id}/orders`, { client_key: key.current, confirmed_how: how, lines: orderLines(cart) }, { label: t("phoneOrderFor", { shop: shop.name }), shop: shop.id }));
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
      setReviewing(false);
    }
  }
  if (done) return (
    <AppPage title={shop.name} back={HERE}>
      <Notice kind={done === QUEUED ? "warn" : "success"}><span data-testid="order-done">{done === QUEUED ? t("offSaved") : digits(t("soSent", { no: done.order_no }), lang)}</span></Notice>
      <Btn kind="soft" onClick={() => router.push(HERE)}>{t("soAnother")}</Btn>
      <Foot alone><Btn href="/sr">{t("homeTab")}</Btn></Foot>
    </AppPage>
  );
  const lines = reviewLines(cart, products), total = money(cartTotal(cart, products), lang), over = cartOver(shop.credit_limit, shop.owed, 0, cart, products);
  return (
    <AppPage title={shop.name} sub={[shop.owner_name, shop.market].filter(Boolean).join(", ")} back={HERE} action={shop.phone ? <a className="ap-round" href={`tel:${shop.phone}`} aria-label={t("call")}><Glyph name="phone" /></a> : undefined}>
      {!products.length ? <Empty title={t("noProducts")}>{t("noProductsText")}</Empty> : <>
        <input className={inputCls} type="search" value={text} placeholder={t("findProduct")} aria-label={t("findProduct")} onChange={(e) => setText(e.target.value)} data-testid="product-search" />
        {problem && <ErrorBox error={problem} />}
        <ul>
          {filterProducts(products, text).map((p) => (
            <li key={p.id} data-testid="product-row"><PhotoRow name={p.name} photo={{ name: p.name, path: p.picture, size: 72 }} strong={money(p.price, lang)} fact={p.free != null ? digits(t("freePieces", { n: Math.max(p.free, 0) }), lang) : undefined}
              right={<Stepper product={p.name} qty={cart[p.id]?.qty ?? 0} onChange={(n) => { key.current = null; setCart(setQty(cart, p.id, Math.min(n, MOST))); }} />} /></li>
          ))}
        </ul>
        <div className="h-16" aria-hidden />
        <Foot alone><TotalBar count={digits(t("nProducts", { n: lines.length }), lang)} total={total} action={t("review")} disabled={!lines.length} onClick={() => setReviewing(true)} testId="review-order" /></Foot>
      </>}
      <Drawer open={reviewing} onOpenChange={setReviewing} showSwipeHandle>
        <DrawerContent lang={lang}>
          <DrawerHeader><DrawerTitle className="ap-heading">{shop.name}</DrawerTitle></DrawerHeader>
          <ul className="min-h-0 flex-1 overflow-y-auto px-5 py-2">
            {lines.map((l) => <li key={l.id} className="flex items-center gap-3 py-2" data-testid="review-line"><div className="min-w-0 flex-1"><div className="ap-name break-words">{l.name}</div><div className="ap-detail">{t("reviewLine", { qty: digits(String(l.qty), lang), price: money(l.price, lang) })}</div></div><b className="ap-name tabular-nums">{money(l.amount, lang)}</b></li>)}
          </ul>
          <DrawerFooter className="space-y-1 px-5 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {over > 0 && <Notice kind="warn"><span data-testid="limit-over">{t("limitOver", { amount: money(over, lang), limit: money(shop.credit_limit ?? 0, lang) })}</span></Notice>}
            <div className="ap-heading tabular-nums" data-testid="review-total">{t("orderTotal", { total })}</div>
            <Btn onClick={() => go("phone")} loading={busy} testId="send-phone">{t("sendAgreedPhone")}</Btn>
            <Btn kind="soft" onClick={() => go("verbal")} disabled={busy} testId="send-verbal">{t("sendAgreed")}</Btn>
            <Btn kind="plain" onClick={() => setReviewing(false)} disabled={busy}>{t("reviewBack")}</Btn>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
    </AppPage>
  );
}

function NewOrder() {
  const { t } = useLang();
  const id = Number(useSearchParams().get("shop"));
  const shops = useApi<FoundShop[]>("/field/sr/shops"), products = useApi<Product[]>("/field/sr/products");
  const failed = shops.error ?? (id ? products.error : null);
  if (failed) return <LoadFailed error={failed} onRetry={() => { shops.reload(); products.reload(); }} />;
  if (!shops.data || (id && !products.data)) return <Loading what={t("shopOrder")} />;
  const shop = shops.data.find((s) => s.id === id);
  return shop ? <Goods key={shop.id} shop={shop} products={products.data!} /> : <Find shops={shops.data} />;
}

/** An order on behalf of a shop, without a visit. */
export default function NewOrderPage() {
  return <Suspense fallback={<Loading />}><NewOrder /></Suspense>;
}
