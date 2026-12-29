"use client";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { AppPage } from "@/components/app/AppPage";
import { Glyph } from "@/components/app/Glyph";
import { Facts } from "@/components/app/Numbers";
import { PhotoRow } from "@/components/app/patterns";
import { ShopFacts } from "@/components/app/ShopNumbers";
import { StatusPill } from "@/components/kit/status-pill";
import { STATUS_OF } from "@/components/OrderBoard";
import { PaymentForm } from "@/components/PaymentForm";
import { ReturnRow } from "@/components/ReturnRow";
import { ShopSettings } from "@/components/ShopSettings";
import { Statement } from "@/components/Statement";
import { Card, Details, Empty, ErrorBox, Field, LinkButton, Loading, Notice, Page, Select, inputCls } from "@/components/ui";
import type { Account } from "@/lib/dealerOps";
import { pickShops, type ShopHistory, type ShopNumbers, type ShopView } from "@/lib/dealerDay";
import { orderStatusKey } from "@/lib/delivery";
import { useLang } from "@/lib/i18n";
import { dhakaToday, readableDay } from "@/lib/inbox";
import { digits, money } from "@/lib/order";
import { goodsText } from "@/lib/pastDays";
import { useApi } from "@/lib/useApi";

type Shop = { id: number; name: string; phone: string | null; market: string; owner_name?: string | null; closed?: "temporary" | "permanent" | null; credit_limit?: number | null };
const VIEWS = ["all", "owes", "pending", "promised"] as const, SHOWN = 50;

function ShopList() {
  const { t, lang } = useLang();
  const { data, error, reload } = useApi<ShopNumbers[]>("/trade/dealer/shop-accounts");
  const [q, setQ] = useState(""), [view, setView] = useState<ShopView>("all"), [man, setMan] = useState(0), [most, setMost] = useState(SHOWN);
  if (error) return <Page title={t("accounts")}><ErrorBox error={error} onRetry={reload} /></Page>;
  if (!data) return <Loading what={t("accounts")} />;
  const found = pickShops(data, q, view, man), owing = data.filter((s) => s.owed > 0), today = dhakaToday();
  const men = [...new Map(data.filter((s) => s.salesman_id).map((s) => [s.salesman_id!, s.salesman ?? ""]))];
  const day = (d: string) => digits(readableDay(d, today, lang) || d, lang);
  return (
    <AppPage title={t("accounts")} back="/dealer">
      {!data.length ? <Empty title={t("mapEmpty")}>{t("mapEmptyText")}</Empty> : <>
        <p className="ap-heading" data-testid="all-owe">{digits(t("saAllOwe", { n: owing.length, amount: money(owing.reduce((n, s) => n + s.owed, 0), lang) }), lang)}</p>
        <Field label={t("planFind")}><input className={`${inputCls} !min-h-12 !text-base`} type="search" value={q} data-testid="find-shop" onChange={(e) => setQ(e.target.value)} /></Field>
        <div role="group" aria-label={t("saFilter")} className="ap-tabs !gap-2">{VIEWS.map((v) => <button key={v} type="button" className="ap-chip !border-0" aria-pressed={view === v} onClick={() => setView(v)} data-testid={`view-${v}`}>{t(`sa_${v}`)}</button>)}</div>
        {men.length > 1 && <Select label={t("saSalesman")} value={man} onChange={setMan} testId="shop-man" options={[{ value: 0, label: t("saEveryone") }, ...men.map(([value, label]) => ({ value, label }))]} />}
        {!found.length ? <p className="ap-text text-ink-2">{t("rtNone")}</p> : <ul>{found.slice(0, most).map((s) => (
          <li key={s.id}><PhotoRow testId="shop-row" href={`/dealer/account?shop=${s.id}`} name={s.name} photo={{ name: s.name }} right={<b className={`ap-name tabular-nums ${s.owed > 0 ? "text-problem-700" : ""}`}>{money(s.owed, lang)}</b>}
            fact={<>{[s.market, s.salesman].filter(Boolean).join(" · ")}<span className="block">{digits(t("saOrdersLine", { all: s.orders, done: s.completed, open: s.pending + s.requested, no: s.cancelled }), lang)}</span>
              {s.pending_qty > 0 && <span className="block">{t("saPending")}: {digits(t("qtyPieces", { n: s.pending_qty }), lang)} · {money(s.pending_amount, lang)}</span>}{s.promised_day && <span className="block">{t("saNextPay")}: {day(s.promised_day)}</span>}</>} /></li>))}</ul>}
        {found.length > most && <button type="button" className="ap-link mx-auto !flex" onClick={() => setMost(most + SHOWN)}>{t("showMore")}</button>}
      </>}
    </AppPage>
  );
}

/** The numbers, orders, returns and salesmen of one shop. The statement above works without it. */
function History({ id }: { id: number }) {
  const { t, lang } = useLang();
  const { data: d, error, reload } = useApi<ShopHistory>(`/trade/dealer/shops/${id}/history`);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!d) return <Loading what={t("saNumbers")} />;
  const day = (x: string) => digits(readableDay(x, dhakaToday(), lang) || x, lang);
  return (
    <>
      {d.shop && <Card title={t("saNumbers")}><ShopFacts s={d.shop} /></Card>}
      <Details summary={`${t("saOrderList")} (${digits(String(d.orders.length), lang)})`}><ul data-testid="shop-orders">{d.orders.map((o) => <li key={o.id}><PhotoRow name={money(o.total, lang)} lead={<Glyph name="receipt" />}
        fact={<>{[o.order_no, day(o.order_day ?? o.delivery_day)].join(" · ")}<span className="block">{digits(goodsText(o.lines), lang)}</span></>} right={<StatusPill status={STATUS_OF[o.status]} label={t(orderStatusKey(o.status))} />} /></li>)}</ul></Details>
      {d.returns.length > 0 && <Details summary={`${t("saReturnList")} (${digits(String(d.returns.length), lang)})`}><ul className="space-y-4">{d.returns.map((r) => <li key={r.id}><ReturnRow r={r} /></li>)}</ul></Details>}
      {d.assignments.length > 0 && <Details summary={t("saVisits")}><Facts testId="shop-men" rows={d.assignments.map((a): [string, string] => [day(a.day), a.salesman])} /></Details>}
    </>
  );
}

function ShopAccount({ id }: { id: number }) {
  const { t } = useLang();
  const { data, error, reload } = useApi<Account & Omit<Shop, "market">>(`/trade/dealer/shops/${id}/account`);
  const back = { href: "/dealer/account", label: t("accounts") };
  if (error) return <Page title={t("accounts")} back={back}><ErrorBox error={error} onRetry={reload} /></Page>;
  if (!data) return <Loading what={t("accounts")} />;
  return (
    <Page title={t("accountOf", { shop: data.name })} back={back}>
      <div className="flex flex-wrap gap-2">
        <LinkButton href={`/dealer/account/order?shop=${id}`} size="lg">{t("phoneOrder")}</LinkButton>
        <PaymentForm path={`/trade/dealer/shops/${id}/payment`} owed={data.owed} phone={data.phone} older onSaved={reload} />
      </div>
      {data.closed && <Notice kind="warn">{t(`sh_${data.closed}`)}</Notice>}
      <Statement data={data} onChanged={reload} />
      <History key={data.owed} id={id} />
      <ShopSettings shop={data} onSaved={reload} />
    </Page>
  );
}

function Accounts() {
  const id = Number(useSearchParams().get("shop"));
  return id ? <ShopAccount key={id} id={id} /> : <ShopList />;
}

export default function AccountPage() {
  return <Suspense fallback={<Loading />}><Accounts /></Suspense>;
}
