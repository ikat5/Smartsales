"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { toast } from "sonner";
import { AppPage } from "@/components/app/AppPage";
import { Glyph } from "@/components/app/Glyph";
import { Btn, Foot, Photo, PhotoRow, Stepper } from "@/components/app/patterns";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from "@/components/kit/drawer";
import { ErrorBox, Loading, Notice } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import { canSend } from "@/lib/dealerApp";
import type { Stock } from "@/lib/dealerOps";
import type { DealerOrder, DealerOrdersResponse } from "@/lib/delivery";
import { clock12 } from "@/lib/appLook";
import { stamp } from "@/lib/format";
import { useLang } from "@/lib/i18n";
import { dhakaToday } from "@/lib/inbox";
import { digits, money } from "@/lib/order";
import { answerProblem } from "@/lib/shop";
import { overLimit } from "@/lib/trading";
import { useApi } from "@/lib/useApi";

/** Accept what is in the store with one tap; change or reject below it. */
function Answer({ order, stock }: { order: DealerOrder; stock: Stock }) {
  const { t, lang } = useLang();
  const router = useRouter();
  const { send: possible, short } = canSend(order.lines, stock.tracked ? new Map(stock.products.map((p) => [p.id, p.free])) : null);
  const [edited, setEdited] = useState<Record<number, number>>({});
  const [changing, setChanging] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState(() => short.length ? digits(short.map((l) => t("onlyHave", { n: l.qty, product: l.product_name })).join(", "), lang) : "");
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState<"accept" | "later" | "reject" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [refused, setRefused] = useState(false); // the server found too little stock
  const [overOk, setOverOk] = useState(false); // the server counts goods on their way too, so it can find the limit first
  const qty = (l: { product_id: number; qty: number }) => edited[l.product_id] ?? possible[l.product_id] ?? l.qty;
  const total = order.lines.reduce((s, l) => s + qty(l) * l.unit_price, 0), over = overLimit(order.credit_limit, order.shop_owed, 0, total);
  const less = order.lines.filter((l) => qty(l) < l.qty), nothing = order.lines.every((l) => !qty(l));
  const picture = new Map(stock.products.map((p) => [p.id, p.picture])), shop = order.shop_name ?? order.shop_owner ?? `#${order.shop_id}`;
  async function answer(how: "accept" | "later" | "reject") {
    const send = Object.fromEntries(order.lines.map((l) => [l.product_id, how === "later" ? edited[l.product_id] ?? l.qty : qty(l)])), text = how === "reject" ? why.trim() : reason.trim();
    const wrong = answerProblem(order.lines, send, text, how !== "reject");
    if (wrong) { if (how !== "reject") setChanging(true); return setProblem(t(wrong)); }
    setBusy(how);
    setProblem(null);
    try {
      await api(`/trade/dealer/orders/${order.id}/${how === "reject" ? "reject" : "accept"}`, { method: "POST", json: how === "reject" ? { reason: text } : { lines: order.lines.map((l) => ({ product_id: l.product_id, qty: send[l.product_id] })), reason: text || null, later: how === "later", limit_ok: over > 0 || overOk } });
      toast.success(t("ansDone", { no: order.order_no }));
      router.replace("/dealer/orders");
    } catch (e) {
      setProblem((e as Error).message);
      setRefused(how === "accept" && e instanceof ApiError && e.status === 409);
      setOverOk(e instanceof ApiError && e.status === 428);
      setBusy(null);
    }
  }
  const label = over > 0 || overOk ? t("acceptOver") : !less.length ? t("ansAccept") : less.length === 1 && qty(less[0]) > 0 ? digits(t("acceptWith", { n: qty(less[0]), product: less[0].product_name }), lang) : t("acceptLess");
  return (
    <>
      <div className="flex items-center gap-4"><Photo name={shop} path={order.shop_picture} size={72} /><div className="min-w-0"><h2 className="ap-heading break-words">{shop}</h2>
        <p className="ap-detail" data-testid="origin">{order.salesman_name ? t("takenBy", { name: order.salesman_name }) : t("takenByShop")}{order.taken_at && `, ${digits(new Date(order.taken_at).toLocaleDateString("sv-SE", { timeZone: "Asia/Dhaka" }) === dhakaToday() ? clock12(order.taken_at) : stamp(order.taken_at), lang)}`}</p></div></div>
      {order.channel === "salesman" && !order.confirmed_how && <Notice kind="warn"><span data-testid="not-agreed">{t("agreedNone")}</span></Notice>}
      <ul>
        {order.lines.map((l) => {
          const have = possible[l.product_id];
          return <li key={l.product_id}><PhotoRow testId="answer-line" name={l.product_name} photo={{ name: l.product_name, path: picture.get(l.product_id), size: 68 }}
            fact={have !== undefined ? <span className="font-semibold text-problem-700">{digits(t("youHaveOnly", { n: have }), lang)}</span> : stock.tracked ? t("inStock") : undefined}
            right={changing ? <Stepper product={l.product_name} qty={qty(l)} onChange={(n) => setEdited({ ...edited, [l.product_id]: Math.min(l.qty, n) })} first={Math.max(1, have ?? l.qty)} />
              : <span className="shrink-0 text-right"><b className="ap-name block">{digits(qty(l) < l.qty ? t("nOfN", { n: qty(l), all: l.qty }) : l.qty === 1 ? t("onePiece") : t("nPieces", { n: l.qty }), lang)}</b><span className="ap-detail">{money(qty(l) * l.unit_price, lang)}</span></span>} /></li>;
        })}
      </ul>
      <div className="border-t-2 border-ink pt-4">
        <div className="flex items-baseline justify-between gap-3"><h2 className="ap-heading">{t("totalWord")}</h2><b className="ap-stat" data-testid="answer-total">{money(total, lang)}</b></div>
        {!!order.shop_owed && order.shop_owed > 0 && <p className="ap-detail text-right" data-testid="shop-owed">{t("shopOwes", { amount: money(order.shop_owed, lang) })}</p>}
      </div>
      {over > 0 && <Notice kind="warn"><span data-testid="limit-over">{t("limitOver", { amount: money(over, lang), limit: money(order.credit_limit ?? 0, lang) })}</span></Notice>}
      {(changing || less.length > 0) && <label className="ap-note block"><span className="ap-detail block">{t("ansReason")}</span><textarea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="answer-reason" /></label>}
      <div className="h-24" aria-hidden />
      <Foot>
        {problem && !rejecting && <div className="mb-2"><ErrorBox error={problem} /></div>}
        <Btn onClick={() => void answer("accept")} disabled={!!busy || nothing} loading={busy === "accept"} testId="answer-accept">{label}</Btn>
        {(refused || nothing || (changing && short.length > 0)) && <Btn kind="plain" onClick={() => void answer("later")} disabled={!!busy} testId="answer-later">{t("ansLater")}</Btn>}
        <div className="flex"><Btn kind="plain" onClick={() => setChanging(!changing)} disabled={!!busy} testId="answer-change">{t(changing ? "changeDone" : "changeOrder")}</Btn><Btn kind="bad" onClick={() => { setProblem(null); setRejecting(true); }} disabled={!!busy} testId="answer-reject">{t("rejectShort")}</Btn></div>
      </Foot>
      <Drawer open={rejecting} onOpenChange={setRejecting} showSwipeHandle>
        <DrawerContent lang={lang}><DrawerHeader><DrawerTitle className="ap-heading">{t("ansReject")}</DrawerTitle></DrawerHeader>
          <div className="space-y-3 px-5 pb-6"><label className="ap-note block"><span className="ap-detail block">{t("ansNeedReason")}</span><textarea rows={2} maxLength={500} value={why} onChange={(e) => setWhy(e.target.value)} data-testid="reject-reason" /></label>
            {problem && <ErrorBox error={problem} />}<Btn onClick={() => void answer("reject")} loading={busy === "reject"} disabled={!!busy || why.trim().length < 3} testId="reject-ok">{t("ansReject")}</Btn></div>
        </DrawerContent>
      </Drawer>
    </>
  );
}

function AnswerPage() {
  const { t } = useLang();
  const id = Number(useSearchParams().get("order"));
  const orders = useApi<DealerOrdersResponse>("/trade/dealer/orders"), stock = useApi<Stock>("/trade/dealer/stock");
  const order = orders.data?.orders.find((o) => o.id === id), error = orders.error ?? stock.error;
  return (
    <AppPage title={t("orderFromShop")} back="/dealer/orders" ready={!!(orders.data && stock.data) || !!error}
      action={order?.shop_phone && <a className="ap-round" href={`tel:${order.shop_phone}`} aria-label={t("call")}><Glyph name="phone" /></a>}>
      {error ? <ErrorBox error={error} onRetry={() => { orders.reload(); stock.reload(); }} /> : !orders.data || !stock.data ? <Loading what={t("orders")} />
        : !order || order.status !== "requested" ? <Notice>{t("orderAnswered")}</Notice> : <Answer key={order.id} order={order} stock={stock.data} />}
    </AppPage>
  );
}
export default function Page() {
  return <Suspense><AnswerPage /></Suspense>;
}
