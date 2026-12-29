"use client";
import { useState } from "react";
import { Glyph } from "@/components/app/Glyph";
import { RankBars } from "@/components/app/Numbers";
import { Btn, PhotoRow, Segments, Stepper } from "@/components/app/patterns";
import { StatusPill } from "@/components/kit/status-pill";
import { Empty, ErrorBox, Loading, Notice } from "@/components/ui";
import type { CompanyOrder } from "@/lib/dealerApp";
import { useLang } from "@/lib/i18n";
import { dhakaToday, readableDay } from "@/lib/inbox";
import { digits, money } from "@/lib/order";
import type { Status } from "@/lib/status";
import { LEVEL_TONE, measure, measureMoney, topOf, urgentFirst, type Board, type Measure } from "@/lib/supplyBoard";

const FIRST = 6;

/** Every product: what shops want, what is here, what to buy. The plus puts cartons in the cart of the company order. */
export function ProductBoard({ board, cart, onCart }: { board: Board; cart: Record<number, number>; onCart: (c: Record<number, number>) => void }) {
  const { t, lang } = useLang();
  const [m, setM] = useState<Measure>("demand");
  const [all, setAll] = useState(false);
  const sorted = urgentFirst(board.products), rows = topOf(board.products, m), n = (v: number) => digits(String(v), lang);
  const names: Record<Measure, string> = { demand: t("bdDemand"), stock: t("bdStock"), buy: t("bdBuy") };
  return (
    <div className="space-y-5" data-testid="product-board">
      {!board.tracked && <Notice>{t("bdNoStock")}</Notice>}
      <Segments<Measure> label={t("bdProducts")} value={m} onChange={setM} options={(["demand", "stock", "buy"] as const).map((v) => ({ value: v, label: names[v] }))} testId="board-measure" />
      {rows.length ? <RankBars label={t("bdGraph", { what: names[m] })} rows={rows.map((p) => ({ key: p.id, name: p.name, value: measure(p, m), text: `${n(measure(p, m))} · ${money(measureMoney(p, m), lang)}` }))} /> : <p className="ap-text text-ink-2">{t("rtNone")}</p>}
      <ul>{(all ? sorted : sorted.slice(0, FIRST)).map((p) => (
        <li key={p.id}><PhotoRow testId="board-row" name={<>{p.name} {p.state && <span className="ap-tag" data-tone={LEVEL_TONE[p.state]}>{t(`bdState_${p.state}`)}</span>}</>} photo={{ name: p.name, path: p.picture }}
          fact={<>
            {p.ordered > 0 && <span className="block">{digits(t("bdOrdered", { n: p.ordered, amount: money(p.ordered_amount ?? 0, lang) }), lang)}</span>}
            <span className="block">{digits(t("bdWhere", { store: p.store, men: p.with_salesmen, gone: p.delivered_today }), lang)}</span>
            {p.coming > 0 && <span className="block">{digits(t("bdComing", { n: p.coming }), lang)}</span>}
            {p.suggested > 0 && !cart[p.id] && <span className="block font-semibold">{digits(t("bdSuggest", { n: p.suggested }), lang)} · {money(p.suggested_qty_amount ?? 0, lang)}</span>}
          </>}
          right={p.case_size && p.price ? <Stepper product={p.name} qty={cart[p.id] ?? 0} first={p.suggested || 1} onChange={(q) => onCart({ ...cart, [p.id]: q })} /> : undefined} /></li>))}</ul>
      {sorted.length > FIRST && <button type="button" className="ap-link mx-auto !flex" aria-expanded={all} onClick={() => setAll(!all)} data-testid="board-more">{t(all ? "showLess" : "showMore")}<span className={all ? "rotate-180" : ""}><Glyph name="down" size={16} /></span></button>}
    </div>
  );
}

const TONE: Record<CompanyOrder["status"], Status> = { asked: "watch", approved: "watch", sent: "good", rejected: "problem", cancelled: "problem" };

/** Orders to the company with what was asked, approved, sent and received, and what is still to come. */
export function CompanyOrders({ orders, error, onRetry, onCancel, busy }: { orders: CompanyOrder[] | undefined; error?: string | null; onRetry?: () => void; onCancel?: (id: number) => void; busy?: boolean }) {
  const { t, lang } = useLang();
  const day = (d: string) => digits(readableDay(d.slice(0, 10), dhakaToday(), lang) || d, lang);
  if (error) return <ErrorBox error={error} onRetry={onRetry} />;
  if (!orders) return <Loading what={t("bdFromCompany")} />;
  if (!orders.length) return <Empty title={t("bdNoCompany")} />;
  return (
    <ul className="space-y-3">{orders.map((o) => (
      <li key={o.id} className="ap-box space-y-1" data-testid="company-order">
        <div className="flex items-center justify-between gap-3"><b className="ap-name">{digits(t("bdOrderNo", { no: o.id }), lang)}</b><StatusPill status={TONE[o.status]} label={t(`co_${o.status}`)} /></div>
        <p className="ap-name tabular-nums">{money(o.approved_total ?? o.total, lang)}</p>
        <p className="ap-detail">{t("bdAskedOn", { day: day(o.asked_at) })}{o.expected_day && ` · ${t("bdExpected", { day: day(o.expected_day) })}`}{o.challan_no && ` · ${t("challan", { no: o.challan_no })}`}</p>
        {o.lines.map((l) => (
          <p key={l.product_id} className="ap-detail">{digits(t("bdLine", { name: l.name, asked: l.cartons, ok: l.approved ?? "–", sent: l.sent ?? 0 }), lang)} · {money(l.amount ?? l.cartons * l.price, lang)}
            {o.status === "sent" && l.received !== undefined && <span className="block">{digits(t("bdGot", { got: l.received, left: l.remaining ?? 0 }), lang)}{!!l.remaining_amount && ` · ${money(l.remaining_amount, lang)}`}</span>}</p>))}
        {o.answer && <p className="ap-text">{o.answer}</p>}
        {o.status === "asked" && onCancel && <Btn kind="bad" disabled={busy} onClick={() => onCancel(o.id)} testId="co-cancel">{t("coCancel")}</Btn>}
        {o.status === "sent" && !o.complete && <Btn kind="plain" href="/dealer/receipts">{t("coCount")}</Btn>}
      </li>))}</ul>
  );
}
