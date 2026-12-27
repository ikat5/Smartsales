"use client";
import { useSearchParams } from "next/navigation";
import { Suspense, useRef, useState } from "react";
import { Button, Card, Empty, ErrorBox, Field, LinkButton, Loading, Notice, Page, Select, inputCls } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import type { Account } from "@/lib/dealerOps";
import { useLang } from "@/lib/i18n";
import { cartTotal, filterProducts, money, setQty, type Cart, type Product } from "@/lib/order";
import { orderLines, type ShopOrder } from "@/lib/shop";
import { useApi } from "@/lib/useApi";
import { QtyStepper } from "../../../sr/shops/order/QtyStepper";
import { BottomBar } from "../../BottomBar";

/** An order the shop gave the dealer by phone or in person. It is accepted at once. */
function PhoneOrder() {
  const { t, lang } = useLang();
  const id = Number(useSearchParams().get("shop"));
  const shop = useApi<Account & { name: string }>(id ? `/trade/dealer/shops/${id}/account` : null);
  const products = useApi<Product[]>("/trade/dealer/products");
  const [cart, setCart] = useState<Cart>({});
  const [how, setHow] = useState<"phone" | "verbal">("phone");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [short, setShort] = useState(false); // the server found too little stock
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<ShopOrder | null>(null);
  const key = useRef<string | null>(null);
  const back = { href: `/dealer/account?shop=${id}`, label: t("accounts") };
  async function send(later: boolean) {
    setBusy(true);
    setProblem(null);
    key.current ??= crypto.randomUUID();
    try {
      setDone(await api<ShopOrder>(`/trade/dealer/shops/${id}/orders`, { method: "POST", json: { client_key: key.current, confirmed_how: how, later, lines: orderLines(cart) } }));
    } catch (e) {
      setProblem((e as Error).message);
      setShort(e instanceof ApiError && e.status === 409);
    } finally {
      setBusy(false);
    }
  }
  const failed = shop.error ?? products.error;
  if (failed) return <Page title={t("phoneOrder")} back={back}><ErrorBox error={failed} onRetry={() => { shop.reload(); products.reload(); }} /></Page>;
  if (!shop.data || !products.data) return <Loading what={t("phoneOrder")} />;
  const title = t("phoneOrderFor", { shop: shop.data.name });
  if (done) return <Page title={title} back={back}><Notice kind="success">{t("ansDone", { no: done.order_no })}</Notice><LinkButton href="/dealer/orders" size="lg">{t("orders")}</LinkButton></Page>;
  if (!products.data.length) return <Page title={title} back={back}><Empty title={t("noProducts")}>{t("noProductsText")}</Empty></Page>;
  return (
    <Page title={title} back={back}>
      <Card>
        <Select label={t("agreedHow")} value={how} onChange={setHow} testId="agreed-how" options={[{ value: "phone", label: t("howPhone") }, { value: "verbal", label: t("howVerbal") }]} />
        <div className="mt-3"><Field label={t("findProduct")}><input className={`${inputCls} !min-h-12 !text-base`} type="search" value={q} onChange={(e) => setQ(e.target.value)} /></Field></div>
        <ul className="mt-3 divide-y divide-hairline">
          {filterProducts(products.data, q).map((p) => (
            <li key={p.id} className="space-y-2 py-3 text-base" data-testid="product-row">
              <div className="break-words font-medium text-ink">{p.name}</div><div className="text-ink-2">{t("perPiece", { price: money(p.price, lang) })}</div>
              <QtyStepper product={p.name} qty={cart[p.id]?.qty ?? 0} onChange={(n) => { key.current = null; setCart(setQty(cart, p.id, Math.min(n, 10_000))); }} />
            </li>
          ))}
        </ul>
      </Card>
      {problem && <ErrorBox error={problem} />}
      {short && <Button size="lg" kind="secondary" onClick={() => send(true)} disabled={busy} testId="phone-later">{t("ansLater")}</Button>}
      <BottomBar>
        <span className="min-w-0 truncate text-base font-semibold tabular-nums text-ink">{money(cartTotal(cart, products.data), lang)}</span>
        <Button size="lg" onClick={() => send(false)} loading={busy} disabled={!Object.keys(cart).length} testId="phone-send">{t("saveIt")}</Button>
      </BottomBar>
    </Page>
  );
}

export default function PhoneOrderPage() {
  return <Suspense fallback={<Loading />}><PhoneOrder /></Suspense>;
}
