"use client";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Button, Card, Empty, ErrorBox, Loading, Page } from "@/components/ui";
import { payKey, type PayMethod } from "@/lib/delivery";
import { stamp } from "@/lib/format";
import { useLang } from "@/lib/i18n";
import { digits, money } from "@/lib/order";
import { inPhoneApp } from "@/lib/phoneApp";
import type { Invoices } from "@/lib/trading";
import { useApi } from "@/lib/useApi";

/** The invoices of one order, one for each delivery. `root` is the API of the reader, `back` the page of the orders. */
function View({ root, back }: { root: string; back: string }) {
  const { t, lang } = useLang();
  const id = Number(useSearchParams().get("order"));
  const { data, error, reload } = useApi<Invoices>(id ? `${root}/orders/${id}/invoices` : null);
  const to = { href: back, label: t("orders") };
  if (error) return <Page title={t("invoices")} back={to}><ErrorBox error={error} onRetry={reload} /></Page>;
  if (!data) return id ? <Loading what={t("invoices")} /> : <Page title={t("invoices")} back={to}><Empty title={t("invNone")} /></Page>;
  const { order: o, invoices } = data;
  if (!invoices.length) return <Page title={t("invoices")} back={to}><Empty title={t("invNone")} /></Page>;
  return (
    <Page title={t("invoices")} back={to}>
      {!inPhoneApp() && <div className="print:hidden"><Button size="lg" kind="secondary" onClick={() => window.print()} testId="invoice-print">{t("invPrint")}</Button></div>}
      {invoices.map((v) => (
        <Card key={v.number} className="break-inside-avoid">
          <article className="space-y-4 text-base" data-testid="invoice" aria-label={`${t("invoice")} ${v.number}`}>
            <header className="flex flex-wrap items-start justify-between gap-3">
              <div><h2 className="font-mono text-lg font-semibold text-ink">{t("invoice")} {v.number}</h2><time className="text-ink-2">{digits(stamp(v.at, lang), lang)}</time></div>
              <div className="text-ink-2">{t("invOrder", { no: o.order_no })}</div>
            </header>
            <dl className="grid gap-3 sm:grid-cols-2">
              <div className="min-w-0"><dt className="text-ink-2">{t("invFrom")}</dt><dd className="break-words text-ink">{[o.dealer, o.company].filter(Boolean).join(" · ")}<span className="block text-ink-2">{[o.dealer_address, o.dealer_phone].filter(Boolean).join(" · ")}</span></dd></div>
              <div className="min-w-0"><dt className="text-ink-2">{t("invFor")}</dt><dd className="break-words text-ink">{o.shop}<span className="block text-ink-2">{[o.owner_name, o.shop_phone].filter(Boolean).join(" · ")}</span></dd></div>
            </dl>
            <ul className="divide-y divide-hairline border-y border-hairline">
              {v.lines.map((l) => (
                <li key={l.product_id} className="flex items-start justify-between gap-3 py-2">
                  <span className="min-w-0"><span className="block break-words text-ink">{l.name}</span><span className="text-ink-2">{t("reviewLine", { qty: digits(String(l.qty), lang), price: money(l.unit_price, lang) })}</span></span>
                  <span className="shrink-0 tabular-nums text-ink">{money(l.amount, lang)}</span>
                </li>
              ))}
            </ul>
            <div className="flex justify-between gap-3 text-lg font-semibold text-ink"><span>{t("invTotal")}</span><span className="tabular-nums" data-testid="invoice-total">{money(v.total, lang)}</span></div>
            {v.paid == null ? <p className="text-ink-2">{t("invPaidUnknown")}</p> : (
              <div className="flex justify-between gap-3 text-ink-2"><span>{t("invPaid")}{v.method && v.paid > 0 && ` · ${t(payKey(v.method as PayMethod))}`}</span><span className="tabular-nums">{money(v.paid, lang)}</span></div>
            )}
          </article>
        </Card>
      ))}
    </Page>
  );
}

export function InvoicePage(p: { root: string; back: string }) {
  return <Suspense fallback={<Loading />}><View {...p} /></Suspense>;
}
