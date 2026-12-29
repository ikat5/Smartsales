"use client";
import { useState } from "react";
import { useSession } from "@/components/Shell";
import { DayChart } from "@/components/app/DayChart";
import { Facts, RankBars } from "@/components/app/Numbers";
import { Segments } from "@/components/app/patterns";
import { Card, Details, ErrorBox, Field, Loading, Notice, Page, Select, Table, inputCls } from "@/components/ui";
import type { DealerAccount } from "@/lib/dealerAccount";
import { spanDays, type MonthRow, type PeriodReport, type ShopNumbers, type Span } from "@/lib/dealerDay";
import { payKey } from "@/lib/delivery";
import { useLang, type Key } from "@/lib/i18n";
import { dhakaToday, isDay } from "@/lib/inbox";
import type { Books } from "@/lib/morning";
import { digits, money } from "@/lib/order";
import type { Board } from "@/lib/supplyBoard";
import { useApi } from "@/lib/useApi";

const SPANS: Span[] = ["today", "week", "month", "own"];
const NONE = { product_id: 0, salesman_id: 0, shop_id: 0, market_id: 0 };

/** Every month from zero, next to each other. Dues and stock are not in here: they carry on. */
function Months() {
  const { t, lang } = useLang();
  const { data, error, reload } = useApi<MonthRow[]>("/trade/dealer/months");
  const [picked, setPicked] = useState<string | null>(null);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading what={t("rpMonths")} />;
  const name = (m: string, o: Intl.DateTimeFormatOptions) => digits(new Date(`${m}T00:00:00Z`).toLocaleDateString(lang === "bn" ? "bn-BD" : "en-GB", { ...o, timeZone: "UTC" }), lang), n = (v: number) => digits(String(v), lang);
  const six = data.slice(0, 6).reverse(), now = data.find((m) => m.month === picked) ?? data[0];
  return (
    <div className="space-y-4" data-testid="months">
      <p className="text-ink-2">{t("rpMonthsText")}</p>
      <DayChart label={t("rpMonths")} value={now.month} onChange={setPicked} bars={six.map((m) => ({ key: m.month, label: name(m.month, { month: "short" }), title: name(m.month, { month: "long", year: "numeric" }), value: m.sales, text: money(m.sales, lang) }))} />
      <Facts rows={[[t("rpMoney"), money(now.collected, lang)], [t("rpOrders"), n(now.orders)], [t("rpCancelled"), n(now.cancelled)], [t("rpQty"), n(now.delivered_qty)], [t("rpBack"), n(now.returned_qty)], [t("rpBought"), money(now.bought, lang)], [t("rpPaidCo"), money(now.paid_company, lang)]]} />
      <Table head={[t("sp_month"), t("rpSales"), t("rpMoney")]} align={["left", "right", "right"]} rows={data.map((m) => [name(m.month, { month: "short", year: "numeric" }), money(m.sales, lang), money(m.collected, lang)])} />
    </div>
  );
}

/** What is so now, whatever days are chosen: stock, dues, the company's account. */
function Now({ shopsOwe }: { shopsOwe: number | undefined }) {
  const { t, lang } = useLang();
  const { me } = useSession();
  const board = useApi<Board>("/trade/dealer/board").data, company = useApi<DealerAccount>(me.dealer_id ? `/trade/dealers/${me.dealer_id}/account` : null).data;
  const sum = (k: "store_amount" | "with_salesmen_amount") => money((board?.products ?? []).reduce((n, p) => n + (p[k] ?? 0), 0), lang);
  return <Card title={t("today")}><Facts testId="report-now" rows={[[t("rpStock"), board?.tracked ? sum("store_amount") : null], [t("rpMenStock"), board?.tracked ? sum("with_salesmen_amount") : null], [t("rpShopsOwe"), shopsOwe === undefined ? null : money(shopsOwe, lang)], [t(company && company.balance < 0 ? "caAdvance" : "rpOweCo"), company ? money(Math.abs(company.balance), lang) : null]]} />{board?.tracked && <p className="ap-detail mt-2">{t("rpStockNote")}</p>}</Card>;
}

/** Delivered goods and money of the days the dealer picks; this month at first. */
export default function DealerReportPage() {
  const { t, lang } = useLang();
  const today = dhakaToday();
  const [span, setSpan] = useState<Span>("month");
  const [own, setOwn] = useState(() => spanDays("month", today));
  const [f, setF] = useState(NONE);
  const [from, to] = span === "own" ? own : spanDays(span, today), setFrom = (v: string) => setOwn([v, own[1]]), setTo = (v: string) => setOwn([own[0], v]);
  const query = Object.entries(f).filter(([, v]) => v).map(([k, v]) => `&${k}=${v}`).join("");
  const { data: d, error, reload } = useApi<PeriodReport>(`/trade/dealer/period?date_from=${from}&date_to=${to}${query}`);
  const goods = useApi<Board>("/trade/dealer/board").data, shops = useApi<ShopNumbers[]>("/trade/dealer/shop-accounts").data ?? []; // for the choices only
  const pairs = (rows: [number | null, string | null][]) => [{ value: 0, label: t("rpAll") }, ...[...new Map(rows.filter(([i]) => i).map(([i, x]) => [i!, x ?? ""]))].map(([value, label]) => ({ value, label }))];
  const picks: [keyof typeof NONE, Key, { value: number; label: string }[]][] = [["product_id", "rpProduct", pairs((goods?.products ?? []).map((p) => [p.id, p.name]))], ["salesman_id", "rpMan", pairs(shops.map((s) => [s.salesman_id, s.salesman]))], ["shop_id", "rpShop", pairs(shops.map((s) => [s.id, s.name]))], ["market_id", "rpArea", pairs(shops.map((s) => [s.market_id, s.market]))]];
  const books = useApi<Books>("/trade/dealer/books").data; // an extra below the report; the report works without it
  const box = `${inputCls} !min-h-12 !text-base`, n = (v: number) => digits(String(v), lang);
  const lists: [Key, PeriodReport["products"]][] = d ? [["rpProducts", d.products], ["rpShops", d.shops], ["rpMen", d.salesmen], ["rpReturned", d.returned]] : [];
  return (
    <Page title={t("rpTitle")} back={{ href: "/dealer", label: t("today") }}>
      <Segments<Span> label={t("rpTitle")} value={span} onChange={setSpan} options={SPANS.map((v) => ({ value: v, label: t(`sp_${v}`) }))} testId="report-span" />
      {span === "own" && <div className="grid grid-cols-2 gap-3">
        <Field label={t("rpFrom")}><input type="date" className={box} max={to} value={from} onChange={(e) => isDay(e.target.value) && setFrom(e.target.value)} data-testid="report-from" /></Field>
        <Field label={t("rpTo")}><input type="date" className={box} min={from} max={today} value={to} onChange={(e) => isDay(e.target.value) && setTo(e.target.value)} data-testid="report-to" /></Field>
      </div>}
      <Details summary={t("rpFilter")}><div className="grid gap-3 sm:grid-cols-2">{picks.map(([k, label, options]) => <Select key={k} label={t(label)} value={f[k]} onChange={(v) => setF({ ...f, [k]: v })} options={options} testId={`pick-${k}`} />)}</div></Details>
      {error ? <ErrorBox error={error} onRetry={reload} /> : !d ? <Loading what={t("rpTitle")} /> : (
        <>
          <Card>
            <dl className="grid grid-cols-2 gap-4 text-base sm:grid-cols-3" data-testid="report-sums">
              {([["rpSales", money(d.sales, lang)], ["rpMoney", money(d.collected, lang)], ["rpCredits", money(d.credits, lang)], ["rpOrders", n(d.orders)], ["rpDone", n(d.completed)], ["rpOpen", n(d.pending)], ["rpCancelled", n(d.cancelled)], ["rpFailed", n(d.failed)], ["rpQty", n(d.delivered_qty)], ["rpBack", n(d.returned_qty)], ["rpBought", money(d.bought, lang)], ["rpPaidCo", money(d.paid_company, lang)]] as [Key, string][]).map(([k, v]) => (
                <div key={k} className="min-w-0"><dt className="text-ink-2">{t(k)}</dt><dd className="break-words text-lg font-semibold tabular-nums text-ink">{v}</dd></div>
              ))}
            </dl>
            {d.money.length > 0 && <p className="mt-3 text-base text-ink-2">{d.money.map((m) => `${t(payKey(m.method))} ${money(m.amount, lang)}`).join(" · ")}</p>}
          </Card>
          {!query && <Now shopsOwe={books?.shops_owe} />}
          <Details summary={t("rpMonths")}><Months /></Details>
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
              {!rows.length ? <p className="text-base text-ink-2">{t("rpNone")}</p> : (<>
                {k === "rpProducts" && rows.length > 1 && <div className="mb-4"><RankBars label={t(k)} rows={rows.slice(0, 6).map((r, i) => ({ key: i, name: r.name ?? "", value: r.amount, text: money(r.amount, lang) }))} /></div>}
                <ul className="divide-y divide-hairline">
                  {rows.map((r, i) => (
                    <li key={i} className="flex justify-between gap-3 py-2 text-base" data-testid={k}>
                      <span className="min-w-0 break-words text-ink">{r.name ?? t("rpSelf")}<span className="block text-ink-2">{r.trips != null ? digits(t("rpTrips", { n: r.trips }), lang) : digits(t("qtyPieces", { n: r.qty ?? 0 }), lang)}</span></span>
                      <span className="shrink-0 tabular-nums text-ink">{money(r.amount, lang)}</span>
                    </li>
                  ))}
                </ul></>
              )}
            </Card>
          ))}
        </>
      )}
    </Page>
  );
}
