"use client";
import { useState } from "react";
import { toast } from "sonner";
import { MorningGoods } from "@/components/MorningGoods";
import { BarAction, BottomBar } from "@/components/kit/bottom-bar";
import { Button, Card, ErrorBox, Field, Loading, Notice, Page, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { closingProblem, type MyClosing } from "@/lib/dealerOps";
import { parseAmount, payKey, type PayMethod } from "@/lib/delivery";
import { useLang } from "@/lib/i18n";
import { digits, money, parseQty } from "@/lib/order";
import { useApi } from "@/lib/useApi";
import { LoadFailed } from "../LoadFailed";

/** The end of the salesman's day: counted cash and goods against the book. The dealer accepts it. */
export default function ClosingPage() {
  const { t, lang } = useLang();
  const { data, error, reload } = useApi<MyClosing>("/field/sr/closing");
  const [cash, setCash] = useState("");
  const [counted, setCounted] = useState<Record<number, string>>({});
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (error) return <LoadFailed error={error} onRetry={reload} />;
  if (!data) return <Loading what={t("tabClosing")} />;
  const book = data;
  async function send() {
    const amount = parseAmount(cash);
    if (amount === "invalid") return setProblem(t("errInvalidAmount"));
    const wrong = closingProblem(book, amount, counted, note);
    if (wrong) return setProblem(t(wrong));
    setBusy(true);
    setProblem(null);
    try {
      await api("/field/sr/closing", { method: "POST", json: { cash: amount, stock: book.stock.map((s) => ({ product_id: s.product_id, qty: parseQty(counted[s.product_id]) })), note: note.trim() || null } });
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
      <p className="text-ink-2">{t("clIntro")}</p>
      {book.last && <Notice kind={book.last.accepted_at ? "success" : "info"}>{t(book.last.accepted_at ? "clAccepted" : "clWaiting")}</Notice>}
      <Card>
        <div className="flex justify-between gap-2 text-ink"><span>{t("clBookCash")}</span><span className="font-semibold tabular-nums" data-testid="book-cash">{money(book.cash, lang)}</span></div>
        {Object.entries(book.other).map(([m, v]) => <p key={m} className="mt-2 text-ink-2">{t("clOther", { how: t(payKey(m as PayMethod)), amount: money(v, lang) })}</p>)}
        <div className="mt-3"><Field label={t("clCounted")}><input className={`${inputCls} tabular-nums`} inputMode="decimal" value={cash} data-testid="cash-counted" onChange={(e) => setCash(e.target.value)} /></Field></div>
      </Card>
      <Card title={t("clGoods")}>
        {!book.stock.length ? <p className="text-ink-2">{t("clNoGoods")}</p> : (
          <ul className="divide-y divide-hairline">
            {book.stock.map((s) => (
              <li key={s.product_id}><label className="flex items-center justify-between gap-3 py-3 text-ink"><span className="min-w-0 break-words">{s.name}<span className="block text-ink-2">{digits(t("clBook", { n: s.qty }), lang)}</span></span>
                <input className={`${inputCls} !w-24 shrink-0 text-center tabular-nums`} inputMode="numeric" aria-label={`${t("clFound")}: ${s.name}`} value={counted[s.product_id] ?? ""} data-testid="goods-counted" onChange={(e) => setCounted({ ...counted, [s.product_id]: e.target.value })} /></label></li>
            ))}
          </ul>
        )}
      </Card>
      <Card><Field label={t("clNote")}><input className={inputCls} maxLength={500} value={note} data-testid="closing-note" onChange={(e) => setNote(e.target.value)} /></Field></Card>
      {problem && <ErrorBox error={problem} />}
      <BottomBar><BarAction><Button size="lg" onClick={send} loading={busy} testId="closing-send">{t("clSend")}</Button></BarAction></BottomBar>
    </Page>
  );
}
