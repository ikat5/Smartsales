"use client";
import { useState } from "react";
import { toast } from "sonner";
import { AppPage } from "@/components/app/AppPage";
import { Glyph } from "@/components/app/Glyph";
import { Btn, Foot, PhotoRow, Stepper, TotalBar } from "@/components/app/patterns";
import { useSession } from "@/components/Shell";
import { CompanyOrders } from "@/components/app/DealerBoard";
import { Details, Empty, ErrorBox, Loading, Notice, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { buyTotal, runningLow, type BuyProduct, type CompanyOrder } from "@/lib/dealerApp";
import { useLang } from "@/lib/i18n";
import { digits, money } from "@/lib/order";
import { useApi } from "@/lib/useApi";
import { useBuyCart } from "@/lib/useCart";

type Buy = { tracked: boolean; cover_days: number; products: BuyProduct[] };
const LOW = "low", FEW_DAYS = 4;
/** Goods from the company. The suggested number comes from the dealer's own sales and is never put in by itself. */
export default function DealerBuyPage() {
  const { t, lang } = useLang();
  const buy = useApi<Buy>("/trade/dealer/buy"), sent = useApi<CompanyOrder[]>("/trade/dealer/company-orders");
  const { me } = useSession();
  const kept = useBuyCart(me.user_id), qty = kept.qty;
  const [tab, setTab] = useState<string | null>(null);
  const [find, setFind] = useState<string | null>(null);
  const [review, setReview] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).has("review")); // from the cart of the order page
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const all = buy.data?.products ?? [], low = all.filter(runningLow), groups = [...new Set(all.map((p) => p.category).filter((c): c is string => !!c))];
  const shown = tab ?? (low.length ? LOW : ""), sum = buyTotal(all, qty), chosen = all.filter((p) => qty[p.id]);
  const list = review ? chosen : find !== null ? all.filter((p) => p.name.toLowerCase().includes(find.trim().toLowerCase())) : shown === LOW ? low : shown ? all.filter((p) => p.category === shown) : all;
  const set = (id: number, n: number) => { kept.change({ ...qty, [id]: n }); };
  async function send() {
    setBusy(true);
    setProblem(null);
    try {
      await api("/trade/dealer/company-orders", { method: "POST", json: { lines: chosen.map((p) => ({ product_id: p.id, cartons: qty[p.id] })), note: note.trim() || null, client_key: kept.keyFor() } });
      toast.success(t("buyDone"));
      kept.change({});
      setNote("");
      setReview(false);
      sent.reload();
      buy.reload();
    } catch (e) { setProblem((e as Error).message); }
    setBusy(false);
  }
  async function cancel(id: number) {
    setBusy(true);
    setProblem(null);
    try { await api(`/trade/dealer/company-orders/${id}/cancel`, { method: "POST" }); sent.reload(); buy.reload(); } catch (e) { setProblem((e as Error).message); }
    setBusy(false);
  }
  const row = (p: BuyProduct) => (
    <li key={p.id}><PhotoRow testId="buy-row" name={p.name} photo={{ name: p.name, path: p.picture, size: 64 }}
      fact={<>{t("aCarton", { price: money(p.price, lang) })}{p.days_left !== null && <span className={`block ${p.days_left < FEW_DAYS ? "font-semibold text-problem-700" : ""}`}>{digits(t("daysLeft", { n: Math.floor(p.days_left) }), lang)}</span>}
        {!!p.coming && <span className="block">{digits(t("bdComing", { n: p.coming }), lang)}</span>}{!!qty[p.id] && <span className="block font-semibold" data-testid="line-total">{money(qty[p.id] * p.price, lang)}</span>}
        {p.suggested > 0 && !qty[p.id] && <span className="block" data-testid="suggested">{digits(t("suggestedNow", { n: p.suggested }), lang)}</span>}</>}
      right={<Stepper product={p.name} qty={qty[p.id] ?? 0} first={p.suggested || 1} onChange={(n) => set(p.id, n)} />} /></li>
  );
  return (
    <AppPage title={t(review ? "buyReview" : "buyTitle")} back={review ? () => setReview(false) : "/dealer"} ready={!!buy.data || !!buy.error}
      action={!review && <button type="button" className="ap-round" aria-label={t("search")} aria-pressed={find !== null} onClick={() => setFind(find === null ? "" : null)} data-testid="buy-search"><Glyph name="search" /></button>}>
      {buy.error ? <ErrorBox error={buy.error} onRetry={buy.reload} /> : !buy.data ? <Loading what={t("buyTitle")} /> : !all.length ? <Empty title={t("buyNone")} /> : (
        <>
          {!review && (find !== null ? <input type="search" autoFocus className={inputCls} aria-label={t("search")} value={find} onChange={(e) => setFind(e.target.value)} data-testid="buy-find" />
            : <div role="tablist" aria-label={t("buyTitle")} className="ap-tabs">{[...(low.length ? [LOW] : []), ...groups, ""].map((g) => <button key={g} type="button" role="tab" aria-selected={g === shown} onClick={() => setTab(g)}>{g === LOW ? t("runningLow") : g || t("filterAll")}</button>)}</div>)}
          {!buy.data.tracked && !review && <Notice>{t("buyNoStock")}</Notice>}
          {!review && list.some((p) => p.suggested > 0) && <p className="ap-detail">{digits(t("buyWhy", { days: buy.data.cover_days }), lang)}</p>}
          <ul>{list.map(row)}</ul>
          {review && <label className="ap-note block"><span className="ap-detail block">{t("buyNote")}</span><textarea rows={2} maxLength={500} value={note} onChange={(e) => { setNote(e.target.value); }} /></label>}
          {!review && !!sent.data?.length && <Details summary={digits(t("buySent", { n: sent.data.length }), lang)}><CompanyOrders orders={sent.data} onCancel={(id) => void cancel(id)} busy={busy} /></Details>}
          {!review && problem && <ErrorBox error={problem} />}
          {!review && sent.error && <ErrorBox error={sent.error} onRetry={sent.reload} />}
          <div className="h-20" aria-hidden />
          {review ? <Foot>{problem && <div className="mb-2"><ErrorBox error={problem} /></div>}<Btn onClick={send} loading={busy} disabled={!sum.cartons} testId="buy-send">{t("buySend", { amount: money(sum.money, lang) })}</Btn></Foot>
            : sum.cartons > 0 && <Foot><TotalBar count={digits(t("nCartons", { n: sum.cartons }), lang)} total={money(sum.money, lang)} action={t("reviewWord")} onClick={() => setReview(true)} testId="buy-review" /></Foot>}
        </>
      )}
    </AppPage>
  );
}
