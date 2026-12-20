"use client";
import { useState } from "react";
import { flushSync } from "react-dom";
import { Card, ErrorBox, Loading, inputCls } from "@/components/ui";
import { bdt, num } from "@/lib/format";
import { useLang } from "@/lib/i18n";
import { dhakaToday, inboxPath, isDay, ordersOf, readableDay, toPrint, type Inbox, type InboxOrder } from "@/lib/inbox";
import { useApi } from "@/lib/useApi";

type T = ReturnType<typeof useLang>["t"];

/** What the page needs to draw its order cards: which orders are in the day's list, how many, their total, and how to print. */
export type InboxCtl = { ids: Set<number>; count: number; total: number; print: (id: number | null) => void };

/** One order on paper: A4 portrait, nothing under 11 pt. Only the printer sees it. */
function PrintSheet({ o, t, dealerName, when }: { o: InboxOrder; t: T; dealerName?: string; when: string }) {
  return (
    <article className="text-[11pt] leading-snug text-black" data-testid="print-order">
      {/* div, not header: globals.css hides <header> in @media print for the app bar. */}
      <div className="flex items-start justify-between gap-4 border-b-2 border-black pb-2" data-testid="print-header">
        <div>
          <div className="text-[16pt] font-bold">{dealerName ?? ""}</div>
          <div>{t("deliveryDay")}: {when}</div>
        </div>
        <div className="text-right">
          <div className="font-semibold">{t("orderNo", { no: o.order_no })}</div>
          <div>{o.market ?? t("noMarket")} · {o.route ?? t("noRoute")}</div>
        </div>
      </div>
      <h3 className="mt-3 text-[14pt] font-bold">{o.shop}</h3>
      <div>{t("owner")}: {o.owner_name ?? "–"} · {t("phone")}: {o.phone ?? "–"}</div>
      <table className="mt-3 w-full border-collapse">
        <thead>
          <tr className="border-b-2 border-black text-left">
            <th className="py-1 pr-2 font-semibold">{t("product")}</th>
            <th className="whitespace-nowrap px-2 text-right font-semibold">{t("pieces")}</th>
            <th className="whitespace-nowrap px-2 text-right font-semibold">{t("price")}</th>
            <th className="whitespace-nowrap pl-2 text-right font-semibold">{t("amount")}</th>
          </tr>
        </thead>
        <tbody>
          {o.lines.map((l) => (
            <tr key={l.product} className="border-b border-slate-400">
              <td className="break-words py-1 pr-2">{l.product}</td>
              <td className="whitespace-nowrap px-2 text-right tabular-nums">{num(l.qty)}</td>
              <td className="whitespace-nowrap px-2 text-right tabular-nums">{num(l.unit_price, 2)}</td>
              <td className="whitespace-nowrap pl-2 text-right tabular-nums">{bdt(l.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3 text-right text-[13pt] font-bold tabular-nums" data-testid="order-total">{t("orderTotal", { total: bdt(o.total) })}</div>
    </article>
  );
}

/**
 * The day to deliver and its orders. The screen shows the orders once, as the cards the page draws from `children`;
 * the sheets are a second copy that exists only for the printer.
 */
export function DealerInbox({ dealerName, children }: { dealerName?: string; children: (ctl: InboxCtl) => React.ReactNode }) {
  const { t, lang } = useLang();
  const [day, setDay] = useState<string | null>(null); // null: the server's default, tomorrow
  const [only, setOnly] = useState<number | null>(null);
  const { data, error, reload } = useApi<Inbox>(inboxPath(day));
  const print = (id: number | null) => {
    flushSync(() => setOnly(id)); // the printed list must hold the right orders before the dialog opens
    window.print();
  };
  const shown = day ?? data?.day ?? "";
  const validDay = isDay(shown);
  const sheets = data ? toPrint(data, only) : [];
  const today = dhakaToday();
  return (
    <>
      <div className="space-y-4 print:hidden">
        <Card>
          <label htmlFor="dealer-delivery-day" className="block text-base font-medium text-slate-700">{t("deliveryDay")}</label>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <input
              id="dealer-delivery-day"
              type="date"
              className={`${inputCls} !min-h-12 !text-base sm:max-w-xs`}
              value={shown}
              data-testid="day"
              aria-describedby={validDay ? "dealer-delivery-day-words" : undefined}
              onChange={(e) => setDay(isDay(e.target.value) ? e.target.value : null)}
            />
            {validDay && (
              <p id="dealer-delivery-day-words" className="text-base font-semibold text-slate-900" data-testid="day-words">
                {readableDay(shown, today, lang)}
              </p>
            )}
          </div>
          {data && <p className="mt-2 text-base tabular-nums text-slate-800" data-testid="summary-line">{t("ordersSummary", { count: data.count, total: bdt(data.total) })}</p>}
        </Card>
        {error ? <ErrorBox error={error} onRetry={reload} /> : !data ? <Loading what={t("loading")} /> : null}
        {children({ ids: new Set(data ? ordersOf(data).map((o) => o.id) : []), count: data?.count ?? 0, total: data?.total ?? 0, print })}
      </div>
      <style>{"@page { size: A4 portrait; margin: 12mm; }"}</style>
      <div className="hidden print:block" data-testid="print-sheet">
        {sheets.map((o) => <div key={o.id} className="break-before-page first:break-before-auto"><PrintSheet o={o} t={t} dealerName={dealerName} when={readableDay(o.delivery_day, today, lang)} /></div>)}
        {only === null && sheets.length > 0 && <footer className="mt-6 border-t-2 border-black pt-2 text-right text-[13pt] font-bold tabular-nums" data-testid="print-summary">{t("ordersSummary", { count: sheets.length, total: bdt(sheets.reduce((n, o) => n + o.total, 0)) })}</footer>}
      </div>
    </>
  );
}
