"use client";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Button, Card, Details, Empty, ErrorBox, Field, LinkButton, Loading, Notice, Page, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { bdt } from "@/lib/format";
import { useLang } from "@/lib/i18n";
import { cartCounts, cartTotal, filterProducts, orderMessage, parseQty, setQty, toPayload, toggleRefused, type Cart, type OrderReply, type Plan, type Product } from "@/lib/order";
import { useApi } from "@/lib/useApi";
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

  /** Ends the visit: with the cart, with `cancel` (the shop cancelled every line) or `empty` (no order). */
  async function end(cancel = false, empty = false) {
    const { kept, refused } = cartCounts(cart);
    if (!empty && kept + refused === 0) return setProblem(t("nothingToSubmit"));
    setBusy(true);
    setProblem(null);
    try {
      setDone(await api<OrderReply>(`/field/sr/visits/${visit}/end`, { method: "POST", json: empty ? { lines: [], cancel: false } : toPayload(cart, cancel) }));
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!visit || !shopId) return <Empty title={t("todayEmpty")} action={<LinkButton href="/sr/shops">{t("backToShops")}</LinkButton>} />;
  if (products.error) return <ErrorBox error={`${t("productsError")} ${products.error}`} />;
  if (!products.data) return <Loading what={t("orders")} />;
  const shop = plan.data?.routes.flatMap((r) => r.shops).find((s) => s.id === shopId);
  const title = t("orderTitle", { shop: shop?.name ?? shop?.owner_name ?? "" });
  if (done) {
    return (
      <Page title={title} icon="route">
        <Notice kind={done.order?.status === "placed" ? "info" : "warn"}>{orderMessage(done, lang)}</Notice>
        <LinkButton href="/sr/shops">{t("backToShops")}</LinkButton>
      </Page>
    );
  }
  if (!products.data.length) return <Empty title={t("noProducts")}>{t("noProductsText")}</Empty>;
  return (
    <Page title={title} icon="route">
      <Card>
        <Field label={t("findProduct")}>
          <input className={inputCls} value={search} onChange={(e) => setSearch(e.target.value)} data-testid="product-search" />
        </Field>
        <ul className="mt-3 divide-y divide-slate-100">
          {filterProducts(products.data, search).map((p) => {
            const line = cart[p.id];
            return (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5" data-testid="product-row">
                <div className="min-w-0 flex-1">
                  <div className={`truncate text-base ${line?.refused ? "text-slate-400 line-through" : "text-slate-900"}`}>{p.name}</div>
                  <div className="text-xs text-slate-600">{t("perPiece", { price: bdt(p.price) })}</div>
                </div>
                <input className={`${inputCls} !w-20 text-center`} type="number" inputMode="numeric" min={0} step={1} aria-label={`${p.name}: ${t("pieces")}`}
                  value={line?.qty || ""} data-testid="qty" onChange={(e) => setCart(setQty(cart, p.id, parseQty(e.target.value)))} />
                {line && (
                  <label className="flex items-center gap-1.5 text-sm text-slate-700">
                    <input type="checkbox" checked={line.refused} data-testid="refuse" onChange={() => setCart(toggleRefused(cart, p.id))} /> {t("refusedLine")}
                  </label>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
      {problem && <ErrorBox error={problem} />}
      <Card>
        <div className="mb-3 text-lg font-semibold text-slate-900" data-testid="total">{t("orderTotal", { total: bdt(cartTotal(cart, products.data)) })}</div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => end()} disabled={busy} testId="submit-order">{busy ? t("submitting") : t("submitOrder")}</Button>
          <Button kind="secondary" onClick={() => end(false, true)} disabled={busy} testId="no-order">{t("noOrder")}</Button>
          <Button kind="danger" onClick={() => end(true)} disabled={busy} testId="cancel-all">{t("shopCancelled")}</Button>
        </div>
      </Card>
      <Details summary={t("returnTitle")}>
        <ReturnForm shopId={shopId} products={products.data} />
      </Details>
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
