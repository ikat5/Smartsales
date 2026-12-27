"use client";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AppPage } from "@/components/app/AppPage";
import { Glyph } from "@/components/app/Glyph";
import { Btn, Foot, PhotoRow, Question, Stepper, Switch, TotalBar } from "@/components/app/patterns";
import { Drawer, DrawerContent, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/kit/drawer";
import { Details, Empty, ErrorBox, Field, Loading, Notice, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { dhakaToday } from "@/lib/inbox";
import type { GeoProblem } from "@/lib/location";
import { cartCounts, cartTotal, digits, filterProducts, money, orderMessage, reviewLines, setQty, toPayload, toggleRefused, type Cart, type OrderReply, type Plan, type Product } from "@/lib/order";
import { isOffline, queue } from "@/lib/outbox";
import { NO_ORDER, elapsed, needsComment, stopsOf, type NoOrder } from "@/lib/srDay";
import { cartOver, type Refill } from "@/lib/trading";
import { useApi } from "@/lib/useApi";
import { getPosition } from "@/lib/useLocation";
import { endProof, proofOf } from "@/lib/visitProof";
import { LoadFailed } from "../../LoadFailed";
import { ReturnForm } from "./ReturnForm";

const USUAL = "\u0000usual", ALL = "\u0000all";

/** The time in the shop so far. */
function Timer({ from }: { from: number }) {
  const { lang } = useLang();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  return <span className="ap-tag mr-3 !text-base" data-tone="good" data-testid="visit-timer"><Glyph name="timer" size={18} />{digits(elapsed(from, now), lang)}</span>;
}

function Order() {
  const { t, lang } = useLang();
  const q = useSearchParams();
  const visit = Number(q.get("visit"));
  const shopId = Number(q.get("shop"));
  const started = Number(q.get("start")); // set when the visit began without internet
  const products = useApi<Product[]>("/field/sr/products");
  const plan = useApi<Plan>("/field/sr/routes");
  const refill = useApi<Refill>(started || !shopId ? null : `/field/sr/shops/${shopId}/refill`); // an error here must not stop an order
  const shop = stopsOf(plan.data).find((s) => s.id === shopId);
  const [cart, setCart] = useState<Cart>({});
  const [find, setFind] = useState<string | null>(null);
  const [tab, setTab] = useState<string | null>(null);
  const [step, setStep] = useState<"order" | "why" | "return">("order");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<OrderReply | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [kept, setKept] = useState(false); // the visit waits on the phone
  const [why, setWhy] = useState<NoOrder | null>(null);
  const [comment, setComment] = useState("");
  const [back, setBack] = useState("");
  const key = useRef(crypto.randomUUID());
  const opened = useRef(Date.now());
  const goods = products.data;
  const often = useMemo(() => new Map((refill.data?.products ?? []).map((p) => [p.product_id, p])), [refill.data]);

  /** No internet: the whole visit waits on the phone and is sent later. The key makes a second sending harmless. */
  async function keep(json: Record<string, unknown>) {
    const now = Date.now(), from = started || opened.current;
    const spot = started ? { lon: Number(q.get("lon")), lat: Number(q.get("lat")), accuracy: Number(q.get("acc")) || null } : await getPosition();
    await queue("/field/sr/offline-visit", { ...json, ...proofOf(spot, new Date(from)), client_key: key.current, shop_id: shopId, visit_id: visit || null, lasted_s: Math.min(86_400, Math.round((now - from) / 1000)) },
      { label: t("offVisit", { shop: shop?.name ?? shop?.owner_name ?? "" }), shop: shopId, at: now });
    setKept(true);
  }

  /** Ends the visit: with the cart, with `cancel` (the shop cancelled every line) or `empty` (no order). */
  async function end(cancel = false, empty = false, how?: "verbal" | "phone") {
    const n = cartCounts(cart);
    if (!empty && n.kept + n.refused === 0) return setProblem(t("nothingToSubmit"));
    if (empty && !why) return setProblem(t("pickWhy"));
    if (empty && needsComment(why) && !comment.trim()) return setProblem(t("needComment"));
    setBusy(true);
    setProblem(null);
    const json = { ...(empty ? { lines: [], cancel: false, outcome: why, ...(comment.trim() ? { comment: comment.trim() } : {}) } : { ...toPayload(cart, cancel), ...(how ? { confirmed_how: how } : {}) }), ...(empty && back ? { followup_day: back } : {}), here: await endProof(getPosition) };
    try {
      if (started) return await keep(json);
      const r = await api<OrderReply>(`/field/sr/visits/${visit}/end`, { method: "POST", json });
      setDone(r);
      toast.success(t(r.order?.status === "requested" ? "orderSent" : "visitEnded"));
    } catch (e) {
      if (isOffline(e)) await keep(json).catch((x: unknown) => setProblem(typeof x === "string" ? t(x as GeoProblem) : (x as Error).message));
      else setProblem((e as Error).message);
    } finally {
      setBusy(false);
      setReviewing(false);
    }
  }

  const name = shop?.name ?? shop?.owner_name ?? "", home = `/sr/shops/visit?shop=${shopId}`;
  if ((!visit && !started) || !shopId) return <AppPage title={t("orders")} back="/sr/shops"><Empty title={t("todayEmpty")} action={<Btn href="/sr/shops">{t("backToShops")}</Btn>} /></AppPage>;
  if (products.error) return <LoadFailed error={`${t("productsError")} ${products.error}`} onRetry={products.reload} />;
  if (!goods) return <Loading what={t("orders")} />;
  if (kept || done) {
    const doubt = !!done?.verdict && done.verdict !== "verified";
    return (
      <AppPage title={name} back="/sr/shops">
        <Notice kind={done?.order?.status === "requested" ? "success" : "warn"}>{done ? orderMessage(done, lang) : t("offSaved")}</Notice>
        {doubt && <p className="ap-detail" data-testid="visit-doubt">{t("willCheck")}</p>}
        {(shop?.owed ?? 0) > 0 && <Btn kind="soft" icon="cash" href={`/sr/collect?shop=${shopId}`}>{t("takeMoney")}</Btn>}
        <Foot><Btn href="/sr/shops" testId="back-to-route">{t("backToShops")}</Btn></Foot>
      </AppPage>
    );
  }
  const from = started || (shop?.status === "open" && shop.visit_ts ? Date.parse(shop.visit_ts) : opened.current);

  if (step === "return") return <AppPage title={t("returnTitle")} back={() => setStep("order")}><ReturnForm shopId={shopId} products={goods} /></AppPage>;
  if (step === "why") {
    return (
      <AppPage title={name} back={() => { setStep("order"); setProblem(null); }} action={<Timer from={from} />}>
        <h2 className="ap-title">{t("whyNoOrder")}</h2>
        <Question label={t("whyNoOrder")} value={why} onChange={(w) => { setWhy(w); setProblem(null); }} options={NO_ORDER.map((w) => ({ value: w, label: t(`why_${w}`) }))} />
        {why && <label className="ap-note block"><span className="ap-detail block">{t("writeWhat")}</span><textarea rows={2} maxLength={300} value={comment} data-testid="no-comment" onChange={(e) => setComment(e.target.value)} /></label>}
        <Field label={t("noBack")}><input className={inputCls} type="date" min={dhakaToday(new Date(Date.now() + 864e5))} value={back} data-testid="no-back" onChange={(e) => setBack(e.target.value)} /></Field>
        {problem && <ErrorBox error={problem} />}
        <Foot><Btn onClick={() => end(false, true)} loading={busy} testId="no-order">{t("endVisit")}</Btn></Foot>
      </AppPage>
    );
  }
  if (!goods.length) return <AppPage title={t("newOrder")} back={home}><Empty title={t("noProducts")}>{t("noProductsText")}</Empty><Btn kind="plain" onClick={() => setStep("why")} testId="ask-why">{t("noOrderAsk")}</Btn></AppPage>;

  const kinds = [...new Set(goods.map((p) => p.category ?? ""))];
  const tabs = [...(often.size ? [{ id: USUAL, label: t("usual") }] : []), { id: ALL, label: t("allGoods") }, ...(kinds.length > 1 ? kinds.map((k) => ({ id: k, label: k || t("noCategory") })) : [])];
  const now = tab ?? tabs[0].id;
  const order = { due: 0, stopped: 1, later: 2 };
  const rows = find ? filterProducts(goods, find) : now === ALL ? goods : now !== USUAL ? goods.filter((p) => (p.category ?? "") === now)
    : goods.filter((p) => often.has(p.id)).sort((a, b) => order[often.get(a.id)!.state] - order[often.get(b.id)!.state] || often.get(b.id)!.times - often.get(a.id)!.times);
  const sum = cartTotal(cart, goods), total = money(sum, lang), lines = reviewLines(cart, goods), n = cartCounts(cart);
  const pieces = lines.filter((l) => !l.refused).reduce((s, l) => s + l.qty, 0);
  const over = cartOver(shop?.credit_limit, shop?.owed, (shop?.orders ?? []).filter((o) => !o.rest_open).reduce((s, o) => s + o.total, 0), cart, goods);
  return (
    <AppPage title={t("newOrder")} sub={name} back={home} action={<button type="button" className="ap-round" aria-label={t("findProduct")} aria-expanded={find !== null} data-testid="open-search" onClick={() => setFind(find === null ? "" : null)}><Glyph name={find === null ? "search" : "wrong"} /></button>}>
      <div className="space-y-3">
        {find !== null ? <input className={inputCls} autoFocus aria-label={t("findProduct")} placeholder={t("findProduct")} value={find} onChange={(e) => setFind(e.target.value)} data-testid="product-search" />
          : tabs.length > 1 && <div role="tablist" aria-label={t("newOrder")} className="ap-tabs">{tabs.map((x) => <button key={x.id} type="button" role="tab" aria-selected={x.id === now} onClick={() => setTab(x.id)}>{x.label}</button>)}</div>}
        {!!shop?.orders?.length && <Notice kind="warn">{t("openOrders")} {shop.orders.map((o) => `${o.order_no} (${money(o.total, lang)})`).join(", ")}</Notice>}
        <ul>
          {rows.map((p) => {
            const r = often.get(p.id), hint = r && r.state !== "later" && !cart[p.id] ? r : null;
            return (
              <li key={p.id} data-testid="product-row">
                <PhotoRow name={p.name} photo={{ name: p.name, path: p.picture, size: 72 }} strong={money(p.price, lang)}
                  fact={hint ? <span data-testid="refill">{digits(t(hint.state === "stopped" ? "rfWas" : "rfShort", { n: hint.qty, days: hint.since_days }), lang)}</span> : p.free != null ? digits(t("freePieces", { n: Math.max(p.free, 0) }), lang) : undefined}
                  right={<Stepper product={p.name} qty={cart[p.id]?.qty ?? 0} first={hint?.qty} onChange={(x) => { setCart(setQty(cart, p.id, x)); setProblem(null); }} />} />
              </li>
            );
          })}
        </ul>
        {refill.data?.products && !refill.data.products.length && <p className="ap-detail" data-testid="refill-none">{digits(t("rfNone", { n: refill.data.needed }), lang)}</p>}
        <div className="flex justify-between gap-3"><button type="button" className="ap-link" onClick={() => setStep("why")} data-testid="ask-why">{t("noOrderAsk")}</button><button type="button" className="ap-link" onClick={() => setStep("return")} data-testid="ask-return">{t("returnTitle")}</button></div>
        {problem && <ErrorBox error={problem} />}
      </div>
      <Foot><TotalBar count={digits(t("nPieces", { n: pieces }), lang)} total={total} action={t("review")} disabled={busy} testId="submit-order" onClick={() => (n.kept + n.refused ? setReviewing(true) : setProblem(t("nothingToSubmit")))} /></Foot>
      <Drawer open={reviewing} onOpenChange={setReviewing} showSwipeHandle>
        <DrawerContent lang={lang}>
          <DrawerHeader><DrawerTitle className="ap-heading">{t("reviewTitle")}</DrawerTitle></DrawerHeader>
          <ul className="min-h-0 flex-1 overflow-y-auto px-5 py-2" data-testid="review-lines">
            {lines.map((l) => (
              <li key={l.id} className="flex items-center gap-3 py-2" data-testid="review-line">
                <div className="min-w-0 flex-1"><div className={`ap-name break-words ${l.refused ? "text-ink-2 line-through" : ""}`}>{l.name}</div>
                  <div className="ap-detail">{t("reviewLine", { qty: digits(String(l.qty), lang), price: money(l.price, lang) })}</div></div>
                <div className="ap-name tabular-nums">{l.refused ? "–" : money(l.amount, lang)}</div>
              </li>
            ))}
            <li><Details summary={t("otherEnds")}><div className="space-y-1">
              {lines.map((l) => <div key={l.id} className="flex min-h-12 items-center justify-between gap-3"><span className="min-w-0 break-words">{l.name}: {t("refusedLine")}</span><Switch on={l.refused} label={`${l.name}: ${t("refusedLine")}`} onChange={() => setCart(toggleRefused(cart, l.id))} /></div>)}
              <Btn kind="bad" onClick={() => end(true)} disabled={busy} testId="cancel-all">{t("shopCancelled")}</Btn>
            </div></Details></li>
          </ul>
          <DrawerFooter className="space-y-1 px-5 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {over > 0 && <Notice kind="warn"><span data-testid="limit-over">{t("limitOver", { amount: money(over, lang), limit: money(shop?.credit_limit ?? 0, lang) })}</span></Notice>}
            <div className="ap-heading tabular-nums" data-testid="review-total">{t("orderTotal", { total })}</div>
            <Btn kind="sun" onClick={() => end(false, false, "verbal")} loading={busy} testId="confirm-order">{busy ? t("submitting") : t("sendAgreed")}</Btn>
            <Btn kind="soft" onClick={() => end(false, false, "phone")} disabled={busy} testId="confirm-phone">{t("sendAgreedPhone")}</Btn>
            <Btn kind="plain" onClick={() => setReviewing(false)} disabled={busy} testId="review-back">{t("reviewBack")}</Btn>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
    </AppPage>
  );
}

export default function OrderPage() {
  return <Suspense fallback={<Loading />}><Order /></Suspense>;
}
