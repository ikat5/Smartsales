"use client";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { toast } from "sonner";
import { BarAction, BottomBar } from "@/components/kit/bottom-bar";
import { Figure } from "@/components/kit/figure";
import { Drawer, DrawerContent, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/kit/drawer";
import { Button, Card, Details, Empty, ErrorBox, Field, LinkButton, Loading, Notice, Page, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { cartCounts, cartTotal, digits, filterProducts, money, orderMessage, reviewLines, setQty, toPayload, toggleRefused, type Cart, type OrderReply, type Plan, type Product } from "@/lib/order";
import { useApi } from "@/lib/useApi";
import { LoadFailed } from "../../LoadFailed";
import { QtyStepper } from "./QtyStepper";
import { ReturnForm } from "./ReturnForm";

function Order() {
  const { t, lang } = useLang();
  const q = useSearchParams();
  const visit = Number(q.get("visit"));
  const shopId = Number(q.get("shop"));
  const products = useApi<Product[]>("/field/sr/products");
  const plan = useApi<Plan>("/field/sr/routes");
  const [cart, setCart] = useState<Cart>({});
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<OrderReply | null>(null);
  const [reviewing, setReviewing] = useState(false);

  /** Ends the visit: with the cart, with `cancel` (the shop cancelled every line) or `empty` (no order). */
  async function end(cancel = false, empty = false) {
    const { kept, refused } = cartCounts(cart);
    if (!empty && kept + refused === 0) return setProblem(t("nothingToSubmit"));
    setBusy(true);
    setProblem(null);
    try {
      const r = await api<OrderReply>(`/field/sr/visits/${visit}/end`, { method: "POST", json: empty ? { lines: [], cancel: false } : toPayload(cart, cancel) });
      setDone(r);
      toast.success(t(r.order?.status === "placed" ? "orderSent" : "visitEnded"), { style: { fontSize: "1rem" } });
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
      setReviewing(false);
    }
  }

  if (!visit || !shopId) return <Page title={t("orders")} icon="route"><Empty title={t("todayEmpty")} action={<LinkButton href="/sr/shops" size="lg">{t("backToShops")}</LinkButton>} /></Page>;
  if (products.error) return <LoadFailed error={`${t("productsError")} ${products.error}`} onRetry={products.reload} />;
  if (!products.data) return <Loading what={t("orders")} />;
  const shop = plan.data?.routes.flatMap((r) => r.shops).find((s) => s.id === shopId);
  const title = t("orderTitle", { shop: shop?.name ?? shop?.owner_name ?? "" });
  if (done) {
    return (
      <Page title={title} icon="route">
        <Notice kind={done.order?.status === "placed" ? "success" : "warn"}>{orderMessage(done, lang)}</Notice>
        <BottomBar cover><BarAction><LinkButton href="/sr/shops" size="lg">{t("backToShops")}</LinkButton></BarAction></BottomBar>
      </Page>
    );
  }
  if (!products.data.length) return <Page title={t("orders")} icon="route"><Empty title={t("noProducts")}>{t("noProductsText")}</Empty></Page>;
  const sum = cartTotal(cart, products.data);
  const total = money(sum, lang);
  const lines = reviewLines(cart, products.data);
  function review() {
    if (!lines.length) return setProblem(t("nothingToSubmit"));
    setProblem(null);
    setReviewing(true);
  }
  return (
    <Page title={title} icon="route" back={{ href: "/sr/shops", label: t("backToShops") }}>
      <Card>
        <Field label={t("findProduct")}>
          <input className={inputCls} value={search} onChange={(e) => setSearch(e.target.value)} data-testid="product-search" />
        </Field>
        <ul className="mt-3 divide-y divide-hairline">
          {filterProducts(products.data, search).map((p) => {
            const line = cart[p.id];
            return (
              <li key={p.id} className="min-h-14 py-3" data-testid="product-row">
                <div className={`break-words font-medium ${line?.refused ? "text-ink-2 line-through" : "text-ink"}`}>{p.name}</div>
                <div className="font-mono tabular-nums text-ink-2">{t("perPiece", { price: money(p.price, lang) })}</div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <QtyStepper product={p.name} qty={line?.qty ?? 0} onChange={(n) => setCart(setQty(cart, p.id, n))} />
                  {line && (
                    <label className="flex min-h-12 cursor-pointer items-center gap-2 rounded-full border border-hairline px-4 text-ink-2 has-[:checked]:border-ink has-[:checked]:bg-subtle has-[:checked]:font-semibold has-[:checked]:text-ink">
                      <input type="checkbox" className="h-6 w-6 accent-ink" checked={line.refused} data-testid="refuse" onChange={() => setCart(toggleRefused(cart, p.id))} /> {t("refusedLine")}
                    </label>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </Card>
      <Card title={t("otherEnds")}>
        <div className="flex flex-col gap-2">
          <Button kind="secondary" size="lg" onClick={() => end(false, true)} disabled={busy} testId="no-order">{t("noOrder")}</Button>
          <Button kind="danger" size="lg" onClick={() => end(true)} disabled={busy} testId="cancel-all">{t("shopCancelled")}</Button>
        </div>
      </Card>
      <Details summary={t("returnTitle")}>
        <ReturnForm shopId={shopId} products={products.data} />
      </Details>
      <BottomBar cover>
        {problem && <div className="basis-full"><ErrorBox error={problem} /></div>}
        {/* Bangla keeps static digits; English rolls through Figure (DESIGN.md rule 1) */}
        <div className="min-w-0 flex-1 text-lg font-semibold text-ink" data-testid="total">
          {t("totalLabel")} {lang === "bn" ? <span className="font-mono tabular-nums">{total}</span> : <Figure value={sum} unit="bdt" />}
        </div>
        <Button size="lg" onClick={review} disabled={busy} testId="submit-order">{t("reviewOrder")}</Button>
      </BottomBar>
      <Drawer open={reviewing} onOpenChange={setReviewing} showSwipeHandle>
        <DrawerContent lang={lang} className="sr-field text-base leading-relaxed">
          <DrawerHeader><DrawerTitle className="text-lg font-semibold">{t("reviewTitle")}</DrawerTitle></DrawerHeader>
          <ul className="min-h-0 flex-1 divide-y divide-line overflow-y-auto px-4 py-2" data-testid="review-lines">
            {lines.map((l) => (
              <li key={l.id} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className={`break-words font-medium ${l.refused ? "text-ink-2 line-through" : "text-ink"}`}>{l.name}</div>
                  <div className="text-ink-2">{l.refused ? t("refusedLine") : t("reviewLine", { qty: digits(String(l.qty), lang), price: money(l.price, lang) })}</div>
                </div>
                <div className="shrink-0 font-semibold tabular-nums">{l.refused ? "–" : money(l.amount, lang)}</div>
              </li>
            ))}
          </ul>
          <DrawerFooter className="border-t border-line pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <div className="text-lg font-semibold tabular-nums" data-testid="review-total">{t("orderTotal", { total })}</div>
            <Button size="lg" onClick={() => end()} loading={busy} testId="confirm-order">{busy ? t("submitting") : t("sendOrder")}</Button>
            <Button size="lg" kind="secondary" onClick={() => setReviewing(false)} disabled={busy} testId="review-back">{t("reviewBack")}</Button>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
    </Page>
  );
}

export default function OrderPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Order />
    </Suspense>
  );
}
