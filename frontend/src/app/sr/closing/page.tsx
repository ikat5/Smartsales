"use client";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { MorningGoods } from "@/components/MorningGoods";
import { ReturnRow } from "@/components/ReturnRow";
import { DayGoods } from "@/components/app/DayGoods";
import { Facts } from "@/components/app/Numbers";
import { BarAction, BottomBar } from "@/components/kit/bottom-bar";
import { Button, Card, ErrorBox, Field, Loading, Notice, Page, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { closingGap, closingProblem, type MyClosing } from "@/lib/dealerOps";
import { parseAmount, payKey, type PayMethod } from "@/lib/delivery";
import { useLang } from "@/lib/i18n";
import { digits, money, parseQty } from "@/lib/order";
import { endPayload, endProblem, type MissAnswers, type MissWhy } from "@/lib/srDay";
import { ORDERS_MS, useApi, useRefresh } from "@/lib/useApi";
import { LoadFailed } from "../LoadFailed";
import { MissedShops } from "./MissedShops";

/** The end of the salesman's day on one page: goods, money, goods that shops gave back, missed shops. The day ends when the dealer accepts. */
export default function ClosingPage() {
  const { t, lang } = useLang();
  const { data, error, reload } = useApi<MyClosing>("/field/sr/closing");
  useRefresh(ORDERS_MS, reload); // the dealer's answer shows by itself
  const [cash, setCash] = useState("");
  const [counted, setCounted] = useState<Record<number, string>>({});
  const [note, setNote] = useState("");
  const [said, setSaid] = useState<MissAnswers>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const missed = data?.today?.missed;
  const answers = useMemo<MissAnswers>(() => Object.fromEntries((missed ?? []).flatMap((s) => {
    const a = said[s.id] ?? (s.reason ? { reason: s.reason as MissWhy, note: s.note ?? "" } : null);
    return a ? [[s.id, a]] : [];
  })), [missed, said]);
  if (error && !data) return <LoadFailed error={error} onRetry={reload} />;
  if (!data) return <Loading what={t("tabClosing")} />;
  const book = data, day = book.today, others = Object.values(book.other).reduce((s, v) => s + v, 0);
  const ended = !!day?.closed, open = !ended || book.cash > 0 || book.stock.length > 0, gap = closingGap(book, parseAmount(cash), counted);
  async function send() {
    const amount = parseAmount(cash);
    if (amount === "invalid") return setProblem(t("errInvalidAmount"));
    const wrong = closingProblem(book, amount, counted, note), why = !ended && missed ? endProblem({ missed: missed.map((s) => ({ ...s, days: 0 })) }, answers) : null;
    if (wrong) return setProblem(t(wrong));
    if (why) return setProblem(t(why.key, { shop: why.shop }));
    setBusy(true);
    setProblem(null);
    try {
      await api("/field/sr/closing", { method: "POST", json: { cash: amount, stock: book.stock.map((s) => ({ product_id: s.product_id, qty: parseQty(counted[s.product_id]) })), note: note.trim() || null, ...(ended || !missed ? {} : endPayload(answers)) } });
      toast.success(t("clSent"));
      reload();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Page title={t("clTitle")}>
      <MorningGoods onSaved={reload} />
      {ended ? <Notice kind="success"><span data-testid="day-ended">{t("hiEnded")}</span></Notice>
        : book.last ? <Notice kind={book.last.accepted_at ? "success" : "info"}>{t(book.last.accepted_at ? "clAccepted" : "clWaiting")}</Notice> : null}
      {day && <Card title={t("lvGoods")}><DayGoods goods={day.goods} /></Card>}
      <Card title={t("hiMoney")}>
        {day && <Facts testId="money-of-day" rows={[[t("hiTook"), money(day.collected, lang)], [t("hiGave"), money(day.submitted, lang)], [t("hiNow"), money(book.cash + others, lang)]]} />}
        <div className="mt-3 flex justify-between gap-2 text-ink"><span>{t("clBookCash")}</span><span className="font-semibold tabular-nums" data-testid="book-cash">{money(book.cash, lang)}</span></div>
        {Object.entries(book.other).map(([m, v]) => <p key={m} className="mt-2 text-ink-2">{t("clOther", { how: t(payKey(m as PayMethod)), amount: money(v, lang) })}</p>)}
        {open && <div className="mt-3"><Field label={t("clCounted")}><input className={`${inputCls} tabular-nums`} inputMode="decimal" value={cash} data-testid="cash-counted" onChange={(e) => setCash(e.target.value)} /></Field></div>}
        {gap.cash !== 0 && <p className="mt-2 text-problem-700" data-testid="cash-gap">{t("hiGap", { amount: money(gap.cash, lang) })}</p>}
      </Card>
      {open && <Card title={t("clGoods")}>
        {!book.stock.length ? <p className="text-ink-2">{t("clNoGoods")}</p> : (
          <ul className="divide-y divide-hairline">
            {book.stock.map((s) => { const g = day?.goods.find((x) => x.product_id === s.product_id); return (
              <li key={s.product_id}><label className="flex items-center justify-between gap-3 py-3 text-ink"><span className="min-w-0 break-words">{s.name}<span className="block text-ink-2">{digits(t("clBook", { n: s.qty }), lang)}{g?.remaining_amount != null && `, ${t("hiWorth", { amount: money(g.remaining_amount, lang) })}`}</span></span>
                <input className={`${inputCls} !w-24 shrink-0 text-center tabular-nums`} inputMode="numeric" aria-label={`${t("clFound")}: ${s.name}`} value={counted[s.product_id] ?? ""} data-testid="goods-counted" onChange={(e) => setCounted({ ...counted, [s.product_id]: e.target.value })} /></label></li>); })}
          </ul>
        )}
        {gap.pieces > 0 && <p className="mt-2 text-problem-700" data-testid="goods-gap">{digits(t("hiGapGoods", { n: gap.pieces }), lang)}</p>}
      </Card>}
      {!!day?.returns.length && <Card title={t("hiReturns")}><p className="text-ink-2">{t("hiReturnsText")}</p><ul className="divide-y divide-hairline">{day.returns.map((r) => <li key={r.id} className="py-3"><ReturnRow r={r} shop /></li>)}</ul></Card>}
      {!ended && !!missed?.length && <MissedShops missed={missed} answers={answers} onChange={(a) => { setSaid(a); setProblem(null); }} />}
      {open && <Card><Field label={t("clNote")}><input className={inputCls} maxLength={500} value={note} data-testid="closing-note" onChange={(e) => setNote(e.target.value)} /></Field></Card>}
      {problem && <ErrorBox error={problem} />}
      {open && <><p className="text-ink-2">{t("hiEnds")}</p><BottomBar><BarAction><Button size="lg" onClick={send} loading={busy} testId="closing-send">{t("clSend")}</Button></BarAction></BottomBar></>}
    </Page>
  );
}
