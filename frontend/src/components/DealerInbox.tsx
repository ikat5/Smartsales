"use client";
import { useState } from "react";
import { flushSync } from "react-dom";
import { Button, Card, Empty, ErrorBox, Loading } from "@/components/ui";
import { bdt, num } from "@/lib/format";
import { useLang } from "@/lib/i18n";
import { inboxPath, isDay, toPrint, type Inbox, type InboxOrder } from "@/lib/inbox";
import { useApi } from "@/lib/useApi";

type T = ReturnType<typeof useLang>["t"];

/** One order as it is read on screen and printed: shop, owner, phone, lines, prices and total. */
function OrderSheet({ o, t, onPrint, testId }: { o: InboxOrder; t: T; onPrint?: () => void; testId: string }) {
  return (
    <article className="rounded-xl border border-slate-200 p-3 print:rounded-none print:border-0 print:p-0 print:text-base" data-testid={testId}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="text-xs text-slate-500">{t("orderNo", { no: o.order_no })} · {o.delivery_day}</div>
          <div className="text-xs text-slate-500">{o.market ?? t("noMarket")} · {o.route ?? t("noRoute")}</div>
          <h3 className="mt-1 text-base font-semibold text-slate-900">{o.shop}</h3>
          <div className="text-sm text-slate-700">{t("owner")}: {o.owner_name ?? "–"} · {t("phone")}: {o.phone ?? "–"}</div>
        </div>
        {onPrint && <div className="print:hidden"><Button kind="secondary" onClick={onPrint} testId="print-one">{t("printOrder")}</Button></div>}
      </div>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-b text-left text-slate-500"><th className="py-1 pr-2 font-medium">{t("product")}</th><th className="px-2 text-right font-medium">{t("pieces")}</th><th className="px-2 text-right font-medium">{t("price")}</th><th className="pl-2 text-right font-medium">{t("amount")}</th></tr></thead>
          <tbody>
            {o.lines.map((l) => (
              <tr key={l.product} className="border-b border-slate-100">
                <td className="py-1 pr-2">{l.product}</td><td className="px-2 text-right tabular-nums">{num(l.qty)}</td><td className="px-2 text-right tabular-nums">{num(l.unit_price, 2)}</td><td className="pl-2 text-right tabular-nums">{bdt(l.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 text-right text-base font-semibold" data-testid="order-total">{t("orderTotal", { total: bdt(o.total) })}</div>
    </article>
  );
}

/** Orders to deliver on a day, by market and route. A second copy, one order per page, is only for the printer. */
export function DealerInbox() {
  const { t } = useLang();
  const [day, setDay] = useState<string | null>(null); // null: the server's default, tomorrow
  const [only, setOnly] = useState<number | null>(null);
  const { data, error } = useApi<Inbox>(inboxPath(day));
  const print = (id: number | null) => {
    flushSync(() => setOnly(id)); // the printed list must hold the right orders before the dialog opens
    window.print();
  };
  return (
    <>
      <div className="space-y-4 print:hidden">
        <Card>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <label className="text-sm text-slate-700">{t("deliveryDay")}
              <input type="date" className="mt-1 block rounded-lg border border-slate-300 px-2 py-1.5" value={day ?? data?.day ?? ""} data-testid="day"
                onChange={(e) => setDay(isDay(e.target.value) ? e.target.value : null)} />
            </label>
            {data && <div className="text-sm font-medium text-slate-800" data-testid="summary-line">{t("ordersSummary", { count: data.count, total: bdt(data.total) })}</div>}
            <Button onClick={() => print(null)} disabled={!data?.count} testId="print-all">{t("printAll")}</Button>
          </div>
        </Card>
        {error ? <ErrorBox error={error} /> : !data ? <Loading what={t("loading")} /> : data.count === 0 ? (
          <Empty title={t("ordersEmpty")}>{t("ordersEmptyText")}</Empty>
        ) : data.markets.map((m) => (
          <section key={m.id ?? "none"} className="space-y-3" data-testid="market">
            <h2 className="text-lg font-semibold text-slate-900">{m.name ?? t("noMarket")}</h2>
            {m.routes.map((r) => (
              <div key={r.id ?? "none"} className="space-y-2" data-testid="route">
                <h3 className="text-sm font-medium text-slate-600">{t("routeName", { route: r.name ?? t("noRoute") })}</h3>
                {r.orders.map((o) => <OrderSheet key={o.id} o={o} t={t} onPrint={() => print(o.id)} testId="order" />)}
              </div>
            ))}
          </section>
        ))}
      </div>
      <div className="hidden print:block" data-testid="print-sheet">
        {data && toPrint(data, only).map((o) => <div key={o.id} className="break-before-page first:break-before-auto"><OrderSheet o={o} t={t} testId="print-order" /></div>)}
      </div>
    </>
  );
}
