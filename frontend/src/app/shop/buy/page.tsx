"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Refill } from "@/components/Refill";
import { useSession } from "@/components/Shell";
import { AppPage } from "@/components/app/AppPage";
import { MenuRow } from "@/components/app/MeParts";
import { Btn, Foot, PhotoRow, Stepper } from "@/components/app/patterns";
import { Empty, ErrorBox, LinkButton, Loading, Notice } from "@/components/ui";
import { api } from "@/lib/api";
import type { Account } from "@/lib/dealerOps";
import { useLang } from "@/lib/i18n";
import { cartTotal, digits, money, reviewLines, setQty } from "@/lib/order";
import { orderLines, reorder, type MyShop, type ShopOrder, type ShopProduct } from "@/lib/shop";
import { isOpenOrder } from "@/lib/shopApp";
import { cartOver } from "@/lib/trading";
import { useApi } from "@/lib/useApi";
import { useCart } from "@/lib/useCart";
import { LoadFailed } from "../../sr/LoadFailed";

/** The cart: change pieces, see the total, send. `?again=` puts an old order in at today's price. */
function YourOrder() {
  const { t, lang } = useLang();
  const { me } = useSession();
  const router = useRouter();
  const again = Number(useSearchParams().get("again")) || null;
  const shop = useApi<MyShop>("/shops/me"), open = !!shop.data?.can_order;
  const products = useApi<ShopProduct[]>(open ? "/shops/me/products" : null);
  const orders = useApi<ShopOrder[]>(open ? "/shops/me/orders" : null);
  const account = useApi<Account>(open ? "/shops/me/account" : null).data; // only for the warning, so a failure stops nothing
  const { ready, cart, change, keyFor } = useCart(me.user_id);
  const [dropped, setDropped] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const filled = useRef(false);
  useEffect(() => {
    const old = orders.data?.find((o) => o.id === again);
    if (filled.current || !ready || !old || !products.data) return;
    filled.current = true;
    const r = reorder(old, products.data);
    change(r.cart);
    setDropped(r.dropped);
    window.history.replaceState(null, "", "/shop/buy"); // opening the page again must not undo later changes
  }, [orders.data, products.data, again, ready, change]);

  async function send() {
    setBusy(true);
    setProblem(null);
    try {
      const o = await api<ShopOrder>("/shops/me/orders", { method: "POST", json: { client_key: keyFor(), lines: orderLines(Object.fromEntries(lines.map((l) => [l.id, cart[l.id]]))) } });
      change({});
      toast.success(t("orderDone", { no: o.order_no }));
      router.replace(`/shop/orders/track?order=${o.id}`);
    } catch (e) {
      setProblem((e as Error).message);
      setBusy(false);
    }
  }

  const failed = shop.error ?? products.error ?? (again ? orders.error : null);
  if (failed) return <LoadFailed error={failed} onRetry={() => { shop.reload(); products.reload(); orders.reload(); }} />;
  if (!shop.data || !ready || (open && !products.data)) return <Loading what={t("yourOrder")} />;
  if (!open || !products.data) return <AppPage title={t("yourOrder")} back="/shop"><Empty title={t("notYetOrder")} action={<LinkButton href="/shop/goods" size="lg">{t("myShop")}</LinkButton>} /></AppPage>;
  const lines = reviewLines(cart, products.data), total = cartTotal(cart, products.data), picture = new Map(products.data.map((p) => [p.id, p.picture]));
  const over = cartOver(account?.credit_limit, account?.owed, (orders.data ?? []).filter(isOpenOrder).reduce((s, o) => s + o.total, 0), cart, products.data);
  return (
    <AppPage title={t("yourOrder")} back="/shop/goods">
      {dropped.length > 0 && <Notice kind="warn">{t("againDropped", { names: dropped.join(", ") })}</Notice>}
      {!lines.length ? <Empty title={t("cartEmpty")} /> : <ul data-testid="review-lines">{lines.map((l) => <li key={l.id}><PhotoRow name={l.name} strong={money(l.amount, lang)} photo={{ name: l.name, path: picture.get(l.id), size: 64 }}
        right={<Stepper product={l.name} qty={l.qty} onChange={(n) => change(setQty(cart, l.id, Math.min(n, 10_000)))} />} /></li>)}</ul>}
      <MenuRow icon="plus" label={t("moreGoods")} href="/shop/goods" testId="more-goods" />
      <Refill path="/shops/me/refill" cart={cart} onChange={change} />
      {lines.length > 0 && <div className="flex items-baseline justify-between gap-3"><h2 className="ap-heading">{t("totalWord")}</h2><b className="ap-title" data-testid="total">{money(total, lang)}</b></div>}
      {over > 0 && <Notice kind="warn"><span data-testid="limit-over">{t("limitOver", { amount: money(over, lang), limit: digits(money(account?.credit_limit ?? 0, lang), lang) })}</span></Notice>}
      <p className="ap-detail">{t("priceNote")}</p>
      <div className="h-20" aria-hidden />
      <Foot>{problem && <div className="mb-2"><ErrorBox error={problem} /></div>}<Btn kind="sun" onClick={send} loading={busy} disabled={!lines.length} testId="send-order">{t(busy ? "joinSending" : "sendOrder")}</Btn></Foot>
    </AppPage>
  );
}

export default function BuyPage() {
  return <Suspense fallback={<Loading />}><YourOrder /></Suspense>;
}
