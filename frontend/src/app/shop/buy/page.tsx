"use client";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { BarAction, BottomBar } from "@/components/kit/bottom-bar";
import { Refill } from "@/components/Refill";
import { Button, Card, Empty, ErrorBox, Field, LinkButton, Loading, Notice, Page, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { cartTotal, digits, filterProducts, money, reviewLines, setQty, type Cart } from "@/lib/order";
import { orderLines, reorder, type MyShop, type ShopOrder, type ShopProduct } from "@/lib/shop";
import type { Account } from "@/lib/dealerOps";
import { cartOver } from "@/lib/trading";
import { useApi } from "@/lib/useApi";
import { LoadFailed } from "../../sr/LoadFailed";
import { QtyStepper } from "../../sr/shops/order/QtyStepper";

function Buy() {
  const { t, lang } = useLang();
  const again = Number(useSearchParams().get("again")) || null;
  const shop = useApi<MyShop>("/shops/me"); // asked anew: the approval may be newer than the sign-in on this phone
  const open = !!shop.data?.can_order;
  const products = useApi<ShopProduct[]>(open ? "/shops/me/products" : null);
  const orders = useApi<ShopOrder[]>(open ? "/shops/me/orders" : null);
  const account = useApi<Account>(open ? "/shops/me/account" : null).data; // only for the warning, so a failure stops nothing
  const [cart, setCart] = useState<Cart>({});
  const [dropped, setDropped] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<ShopOrder | null>(null);
  const key = useRef<string | null>(null); // one per cart: sending the same cart again after a lost answer makes no second order
  const filled = useRef(false);

  const change = (c: Cart) => { key.current = null; setCart(c); };
  useEffect(() => {
    const old = orders.data?.find((o) => o.id === again);
    if (filled.current || !old || !products.data) return;
    filled.current = true;
    const r = reorder(old, products.data);
    setCart(r.cart);
    setDropped(r.dropped);
  }, [orders.data, products.data, again]);

  async function send() {
    setBusy(true);
    setProblem(null);
    key.current ??= crypto.randomUUID();
    try {
      setDone(await api<ShopOrder>("/shops/me/orders", { method: "POST", json: { client_key: key.current, lines: orderLines(cart) } }));
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const failed = shop.error ?? products.error ?? (again ? orders.error : null);
  if (failed) return <LoadFailed error={failed} onRetry={() => { shop.reload(); products.reload(); orders.reload(); }} />;
  if (!shop.data || (open && !products.data)) return <Loading what={t("buy")} />;
  if (!open || !products.data) return <Page title={t("buy")}><Empty title={t("notYetOrder")} action={<LinkButton href="/shop" size="lg">{t("myShop")}</LinkButton>} /></Page>;
  if (done) {
    return (
      <Page title={t("buy")}>
        <Notice kind="success">{t("orderDone", { no: done.order_no })}</Notice>
        <BottomBar><BarAction><LinkButton href="/shop/orders" size="lg">{t("orders")}</LinkButton></BarAction></BottomBar>
      </Page>
    );
  }
  if (!products.data.length) return <Page title={t("buy")}><Empty title={t("catalogEmpty")}>{t("catalogEmptyText")}</Empty></Page>;
  const total = money(cartTotal(cart, products.data), lang);
  const lines = reviewLines(cart, products.data);
  const coming = (orders.data ?? []).filter((o) => o.status === "requested" || o.status === "placed").reduce((s, o) => s + o.total, 0);
  const over = cartOver(account?.credit_limit, account?.owed, coming, cart, products.data);
  const bar = (
    <BottomBar>
      {problem && <div className="basis-full"><ErrorBox error={problem} /></div>}
      <div className="min-w-0 flex-1 text-lg font-semibold tabular-nums text-ink" data-testid="total">{t("orderTotal", { total })}</div>
      {reviewing && <Button size="lg" kind="secondary" onClick={() => setReviewing(false)} disabled={busy}>{t("editOrder")}</Button>}
      {reviewing ? <Button size="lg" onClick={send} loading={busy} testId="send-order">{t(busy ? "joinSending" : "sendOrder")}</Button>
        : <Button size="lg" onClick={() => { setProblem(null); setReviewing(true); }} disabled={!lines.length} testId="review-order">{t("reviewOrder")}</Button>}
    </BottomBar>
  );
  if (reviewing) {
    return (
      <Page title={t("reviewTitle")}>
        <Card>
          <ul className="divide-y divide-hairline" data-testid="review-lines">
            {lines.map((l) => (
              <li key={l.id} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0"><div className="break-words font-medium text-ink">{l.name}</div><div className="text-ink-2">{t("reviewLine", { qty: digits(String(l.qty), lang), price: money(l.price, lang) })}</div></div>
                <div className="shrink-0 font-semibold tabular-nums">{money(l.amount, lang)}</div>
              </li>
            ))}
          </ul>
        </Card>
        {over > 0 && <Notice kind="warn"><span data-testid="limit-over">{t("limitOver", { amount: money(over, lang), limit: money(account?.credit_limit ?? 0, lang) })}</span></Notice>}
        <Notice>{t("priceNote")}</Notice>
        {bar}
      </Page>
    );
  }
  return (
    <Page title={t("buy")}>
      {dropped.length > 0 && <Notice kind="warn">{t("againDropped", { names: dropped.join(", ") })}</Notice>}
      <Refill path="/shops/me/refill" cart={cart} onChange={change} />
      <Card>
        <Field label={t("findProduct")}><input className={inputCls} type="search" value={search} onChange={(e) => setSearch(e.target.value)} data-testid="product-search" /></Field>
        <ul className="mt-3 divide-y divide-hairline">
          {filterProducts(products.data, search).map((p) => {
            const more = p as ShopProduct;
            return (
              <li key={p.id} className="space-y-2 py-3" data-testid="product-row">
                <div className="break-words font-medium text-ink">{p.name}</div>
                <div className="text-ink-2">
                  {t("perPiece", { price: money(p.price, lang) })}
                  {more.mrp != null && ` · ${t("mrpIs", { price: money(more.mrp, lang) })}`}
                  {p.case_size != null && ` · ${digits(t("caseOf", { n: p.case_size }), lang)}`}
                  {more.in_stock != null && <span className="block" data-testid="in-stock">{t(more.in_stock ? "inStock" : "notInStock")}</span>}
                </div>
                <QtyStepper product={p.name} qty={cart[p.id]?.qty ?? 0} onChange={(n) => change(setQty(cart, p.id, Math.min(n, 10_000)))} />
              </li>
            );
          })}
        </ul>
      </Card>
      {bar}
    </Page>
  );
}

export default function BuyPage() {
  return <Suspense fallback={<Loading />}><Buy /></Suspense>;
}
