"use client";
import { useState } from "react";
import { Card, Details, ErrorBox, Field, Loading, Notice, Page, Table, inputCls } from "@/components/ui";
import { payKey, type PayMethod } from "@/lib/delivery";
import { useLang, type Key } from "@/lib/i18n";
import { dhakaToday, isDay } from "@/lib/inbox";
import type { Books } from "@/lib/morning";
import { digits, money } from "@/lib/order";
import { useApi } from "@/lib/useApi";

type Row = { name: string | null; amount: number; qty?: number; trips?: number };
type Report = { sales: number; collected: number; credits: number; orders: number; cancelled: number; failed: number; products: Row[]; shops: Row[]; salesmen: Row[]; money: { method: PayMethod; amount: number }[] };

/** Delivered goods and money of the days the dealer picks; this month at first. */
export default function DealerReportPage() {
  const { t, lang } = useLang();
  const today = dhakaToday();
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const { data: d, error, reload } = useApi<Report>(`/trade/dealer/period?date_from=${from}&date_to=${to}`);
  const books = useApi<Books>("/trade/dealer/books").data; // an extra below the report; the report works without it
  const box = `${inputCls} !min-h-12 !text-base`, n = (v: number) => digits(String(v), lang);
  const lists: [Key, Row[]][] = d ? [["rpProducts", d.products], ["rpShops", d.shops], ["rpMen", d.salesmen]] : [];
  return (
    <Page title={t("rpTitle")} back={{ href: "/dealer", label: t("today") }}>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("rpFrom")}><input type="date" className={box} max={to} value={from} onChange={(e) => isDay(e.target.value) && setFrom(e.target.value)} data-testid="report-from" /></Field>
        <Field label={t("rpTo")}><input type="date" className={box} min={from} max={today} value={to} onChange={(e) => isDay(e.target.value) && setTo(e.target.value)} data-testid="report-to" /></Field>
      </div>
      {error ? <ErrorBox error={error} onRetry={reload} /> : !d ? <Loading what={t("rpTitle")} /> : (
        <>
          <Card>
            <dl className="grid grid-cols-2 gap-4 text-base sm:grid-cols-3" data-testid="report-sums">
              {([["rpSales", money(d.sales, lang)], ["rpMoney", money(d.collected, lang)], ["rpCredits", money(d.credits, lang)], ["rpOrders", n(d.orders)], ["rpCancelled", n(d.cancelled)], ["rpFailed", n(d.failed)]] as [Key, string][]).map(([k, v]) => (
                <div key={k} className="min-w-0"><dt className="text-ink-2">{t(k)}</dt><dd className="break-words text-lg font-semibold tabular-nums text-ink">{v}</dd></div>
              ))}
            </dl>
            {d.money.length > 0 && <p className="mt-3 text-base text-ink-2">{d.money.map((m) => `${t(payKey(m.method))} ${money(m.amount, lang)}`).join(" · ")}</p>}
          </Card>
          {books && books.accounts.length > 0 && (
            <Details summary={t("bkTitle")}><div className="space-y-2" data-testid="books">
              <p className="text-ink-2">{t("bkText")}</p>
              <Table head={[t("bkAccount"), t("bkDebit"), t("bkCredit")]} align={["left", "right", "right"]} rows={books.accounts.map((a) => [t(`bk_${a.account}` as Key), money(a.debit, lang), money(a.credit, lang)])} foot={[t("totalWord"), money(books.debit, lang), money(books.credit, lang)]} />
              <Notice kind={books.balanced ? "success" : "warn"}>{t(books.balanced ? "bkOk" : "bkWrong", { amount: money(books.shops_owe, lang) })}</Notice>
              {books.unknown > 0 && <p className="text-ink-2">{digits(t("accUnknown", { n: books.unknown }), lang)}</p>}
            </div></Details>
          )}
          {lists.map(([k, rows]) => (
            <Card key={k} title={t(k)}>
              {!rows.length ? <p className="text-base text-ink-2">{t("rpNone")}</p> : (
                <ul className="divide-y divide-hairline">
                  {rows.map((r, i) => (
                    <li key={i} className="flex justify-between gap-3 py-2 text-base" data-testid={k}>
                      <span className="min-w-0 break-words text-ink">{r.name ?? t("rpSelf")}<span className="block text-ink-2">{r.trips != null ? digits(t("rpTrips", { n: r.trips }), lang) : digits(t("qtyPieces", { n: r.qty ?? 0 }), lang)}</span></span>
                      <span className="shrink-0 tabular-nums text-ink">{money(r.amount, lang)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ))}
        </>
      )}
    </Page>
  );
}
