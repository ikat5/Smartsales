"use client";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { AppPage } from "@/components/app/AppPage";
import { Glyph } from "@/components/app/Glyph";
import { Btn, Foot, PhotoRow, Stepper, TotalBar } from "@/components/app/patterns";
import { StatusPill } from "@/components/kit/status-pill";
import { Details, Empty, ErrorBox, Loading, Notice, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { buyTotal, runningLow, type BuyProduct, type CompanyOrder } from "@/lib/dealerApp";
import { stamp } from "@/lib/format";
import { useLang } from "@/lib/i18n";
import { digits, money } from "@/lib/order";
import type { Status } from "@/lib/status";
import { useApi } from "@/lib/useApi";

type Buy = { tracked: boolean; cover_days: number; products: BuyProduct[] };
const LOW = "low", FEW_DAYS = 4;
const TONE: Record<CompanyOrder["status"], Status> = { asked: "watch", approved: "watch", sent: "good", rejected: "problem", cancelled: "problem" };

/** The dealer's orders to the company: what happened to each, and a way back while the company has not answered. */
function Sent({ orders, onChanged }: { orders: CompanyOrder[]; onChanged: () => void }) {
  const { t, lang } = useLang();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function cancel(id: number) {
    setBusy(true);
    setProblem(null);
    try { await api(`/trade/dealer/company-orders/${id}/cancel`, { method: "POST" }); onChanged(); } catch (e) { setProblem((e as Error).message); }
    setBusy(false);
  }
  return (
    <Details summary={digits(t("buySent", { n: orders.length }), lang)}>
      {problem && <ErrorBox error={problem} />}
      <ul className="space-y-4">{orders.map((o) => (
        <li key={o.id} data-testid="company-order">
          <div className="flex items-center justify-between gap-3"><b className="ap-name">{money(o.approved_total ?? o.total, lang)}</b><StatusPill status={TONE[o.status]} label={t(`co_${o.status}`)} /></div>
          <p className="ap-detail">{digits(stamp(o.asked_at, lang), lang)}{o.challan_no && `, ${t("challan", { no: o.challan_no })}`}</p>
          {o.lines.map((l) => <p key={l.product_id} className="ap-detail">{l.name}: {digits(l.approved !== undefined && l.approved !== l.cartons ? t("nOfN", { n: l.approved, all: l.cartons }) : t("nCartons", { n: l.cartons }), lang)}</p>)}
          {o.answer && <p className="ap-text">{o.answer}</p>}
          {o.status === "asked" && <Btn kind="bad" disabled={busy} onClick={() => void cancel(o.id)} testId="co-cancel">{t("coCancel")}</Btn>}
          {o.status === "sent" && <Btn kind="plain" href="/dealer/receipts">{t("coCount")}</Btn>}
        </li>))}</ul>
    </Details>
  );
}

/** Goods from the company. The suggested number comes from the dealer's own sales and is never put in by itself. */
export default function DealerBuyPage() {
  const { t, lang } = useLang();
  const buy = useApi<Buy>("/trade/dealer/buy"), sent = useApi<CompanyOrder[]>("/trade/dealer/company-orders");
  const [qty, setQty] = useState<Record<number, number>>({});
  const [tab, setTab] = useState<string | null>(null);
  const [find, setFind] = useState<string | null>(null);
  const [review, setReview] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const key = useRef<string | null>(null); // the same order sent again after a lost answer is not a second one
  const all = buy.data?.products ?? [], low = all.filter(runningLow), groups = [...new Set(all.map((p) => p.category).filter((c): c is string => !!c))];
  const shown = tab ?? (low.length ? LOW : ""), sum = buyTotal(all, qty), chosen = all.filter((p) => qty[p.id]);
  const list = review ? chosen : find !== null ? all.filter((p) => p.name.toLowerCase().includes(find.trim().toLowerCase())) : shown === LOW ? low : shown ? all.filter((p) => p.category === shown) : all;
  const set = (id: number, n: number) => { key.current = null; setQty({ ...qty, [id]: n }); };
  async function send() {
    setBusy(true);
    setProblem(null);
    key.current ??= crypto.randomUUID();
    try {
      await api("/trade/dealer/company-orders", { method: "POST", json: { lines: chosen.map((p) => ({ product_id: p.id, cartons: qty[p.id] })), note: note.trim() || null, client_key: key.current } });
      toast.success(t("buyDone"));
      key.current = null;
      setQty({});
      setNote("");
      setReview(false);
      sent.reload();
      buy.reload();
    } catch (e) { setProblem((e as Error).message); }
    setBusy(false);
  }
  const row = (p: BuyProduct) => (
    <li key={p.id}><PhotoRow testId="buy-row" name={p.name} photo={{ name: p.name, path: p.picture, size: 64 }}
      fact={<>{t("aCarton", { price: money(p.price, lang) })}{p.days_left !== null && <span className={`block ${p.days_left < FEW_DAYS ? "font-semibold text-problem-700" : ""}`}>{digits(t("daysLeft", { n: Math.floor(p.days_left) }), lang)}</span>}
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
          {review && <label className="ap-note block"><span className="ap-detail block">{t("buyNote")}</span><textarea rows={2} maxLength={500} value={note} onChange={(e) => { key.current = null; setNote(e.target.value); }} /></label>}
          {!review && !!sent.data?.length && <Sent orders={sent.data} onChanged={sent.reload} />}
          {!review && sent.error && <ErrorBox error={sent.error} onRetry={sent.reload} />}
          <div className="h-20" aria-hidden />
          {review ? <Foot>{problem && <div className="mb-2"><ErrorBox error={problem} /></div>}<Btn onClick={send} loading={busy} disabled={!sum.cartons} testId="buy-send">{t("buySend", { amount: money(sum.money, lang) })}</Btn></Foot>
            : sum.cartons > 0 && <Foot><TotalBar count={digits(t("nCartons", { n: sum.cartons }), lang)} total={money(sum.money, lang)} action={t("reviewWord")} onClick={() => setReview(true)} testId="buy-review" /></Foot>}
        </>
      )}
    </AppPage>
  );
}
