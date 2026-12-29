"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { DealerInbox } from "@/components/DealerInbox";
import { OrderBoard } from "@/components/OrderBoard";
import { OrderDrawer } from "@/components/OrderDrawer";
import { useSession } from "@/components/Shell";
import { AppPage } from "@/components/app/AppPage";
import { Glyph } from "@/components/app/Glyph";
import { CompanyOrders, ProductBoard } from "@/components/app/DealerBoard";
import { Tabs } from "@/components/app/Numbers";
import { Foot, PhotoRow, TotalBar } from "@/components/app/patterns";
import { Figure } from "@/components/kit/figure";
import { KpiTile } from "@/components/kit/kpi-tile";
import { SegmentedControl } from "@/components/kit/segmented";
import { Button, Card, Empty, ErrorBox, LinkButton, Loading, Page, Toggle } from "@/components/ui";
import { totals } from "@/lib/board";
import type { CompanyOrder } from "@/lib/dealerApp";
import { stillComing, type Board } from "@/lib/supplyBoard";
import { useBuyCart } from "@/lib/useCart";
import { areaOf, type Dealer } from "@/lib/dealers";
import { orderStatusKey, type DealerOrder, type DealerOrdersResponse } from "@/lib/delivery";
import { bdt, stamp } from "@/lib/format";
import { useLang, type Key } from "@/lib/i18n";
import { dhakaToday, readableDay } from "@/lib/inbox";
import { digits, money } from "@/lib/order";
import { ORDERS_MS, useApi, useRefresh } from "@/lib/useApi";
import { useWide } from "@/lib/useWide";
import { BottomBar } from "../BottomBar";

const LAST = 10; // closed orders on the phone list; the others are behind "all orders"
type StatusFilter = "all" | "requested" | "placed" | "delivered" | "part_delivered";

/** What needs the dealer first: orders to answer, then goods to bring. A tap opens the one order. */
function PhoneOrders({ req, onAll }: { req: ReturnType<typeof useApi<DealerOrdersResponse>>; onAll: () => void }) {
  const { t, lang } = useLang();
  const router = useRouter();
  const [open, setOpen] = useState<number | null>(null);
  const all = req.data?.orders ?? [], closed = (o: DealerOrder) => o.status === "delivered" || o.status === "cancelled" || (o.status === "part_delivered" && !o.rest_open);
  const board = useApi<Board>("/trade/dealer/board"), company = useApi<CompanyOrder[]>("/trade/dealer/company-orders");
  const { me } = useSession();
  const buy = useBuyCart(me.user_id), cartons = Object.values(buy.qty).reduce((n, q) => n + q, 0);
  const cartMoney = (board.data?.products ?? []).reduce((s, p) => s + (buy.qty[p.id] ?? 0) * (p.case_size ?? 0) * (p.price ?? 0), 0);
  const [tab, setTab] = useState<"products" | "new" | "pending" | "done" | null>(null);
  const fresh = all.filter((o) => o.status === "requested"), toBring = all.filter((o) => o.status !== "requested" && !closed(o)), coming = stillComing(company.data ?? []);
  const shown = tab ?? (fresh.length ? "new" : "products");
  const part = (title: Key, rows: DealerOrder[], tag?: boolean) => rows.length > 0 && (
    <section><h2 className="ap-heading">{t(title)}</h2><ul>{rows.map((o) => {
      const name = o.shop_name ?? o.shop_owner ?? `#${o.shop_id}`, ask = o.status === "requested";
      return <li key={o.id}><PhotoRow testId="order" name={name} photo={{ name, path: o.shop_picture }} {...(ask ? { href: `/dealer/orders/answer?order=${o.id}` } : { onClick: () => setOpen(o.id) })}
        fact={<>{digits(ask && o.taken_at ? stamp(o.taken_at, lang) : readableDay(o.delivery_day, dhakaToday(), lang) || o.delivery_day, lang)}{o.salesman_name && `, ${o.salesman_name}`}{tag && <span className="block" data-testid={`order-status-${o.id}`}>{t(orderStatusKey(o.status))}</span>}</>}
        right={<b className="ap-name shrink-0 tabular-nums">{money(o.ordered_total_value, lang)}</b>} /></li>;
    })}</ul></section>
  );
  return (
    <AppPage title={t("orders")} ready={!!req.data || !!req.error}>
      {req.error ? <ErrorBox error={`${t("ordersLoadError")} ${req.error}`} onRetry={req.reload} /> : !req.data ? <Loading what={t("orders")} /> : (
        <>
          <Tabs label={t("orders")} value={shown} onChange={setTab} testId="order-tabs" options={[{ value: "products", label: t("bdProducts") }, { value: "new", label: t("bdNew"), count: fresh.length }, { value: "pending", label: t("bdPending"), count: toBring.length + coming.length }, { value: "done", label: t("bdDone") }]} />
          {shown === "products" && (board.error ? <ErrorBox error={board.error} onRetry={board.reload} /> : !board.data ? <Loading what={t("bdProducts")} /> : <ProductBoard board={board.data} cart={buy.qty} onCart={buy.change} />)}
          {shown === "new" && (fresh.length ? part("ordAnswer", fresh) : <Empty title={t("bdNoNew")} />)}
          {shown === "pending" && <><section><h2 className="ap-heading">{t("bdFromCompany")}</h2><CompanyOrders orders={company.data && coming} error={company.error} onRetry={company.reload} /></section>{toBring.length ? part("bdToShops", toBring) : <Empty title={t("bdNoPending")} />}</>}
          {shown === "done" && (all.some(closed) ? part("ordClosed", all.filter(closed).slice(0, LAST), true) : <Empty title={t("rtNone")} />)}
          <button type="button" className="ap-row" onClick={onAll} data-testid="orders-all"><Glyph name="receipt" /><span className="flex-1">{t("ordAll")}</span><Glyph name="right" size={18} /></button>
          {shown === "products" && cartons > 0 && <><div className="h-20" aria-hidden /><Foot><TotalBar count={digits(t("bdCart", { n: cartons }), lang)} total={money(cartMoney, lang)} action={t("reviewWord")} onClick={() => router.push("/dealer/buy?review=1")} testId="board-cart" /></Foot></>}
          <OrderDrawer order={all.find((o) => o.id === open) ?? null} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); req.reload(); }} />
        </>
      )}
    </AppPage>
  );
}

export default function DealerPage() {
  const { t, lang } = useLang();
  const { me } = useSession();
  const profile = useApi<Dealer>(me.dealer_id ? `/trade/dealers/${me.dealer_id}` : null);
  const ordersReq = useApi<DealerOrdersResponse>(me.dealer_id ? "/trade/dealer/orders" : null);
  useRefresh(ORDERS_MS, ordersReq.reload);
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [activeOrderId, setActiveOrderId] = useState<number | null>(null);

  const allOrders = ordersReq.data?.orders ?? [];
  const visibleOrders = filter === "all" ? allOrders : allOrders.filter((o) => o.status === filter);
  const wide = useWide();
  const board = useApi<Board>(me.dealer_id && wide ? "/trade/dealer/board" : null), company = useApi<CompanyOrder[]>(me.dealer_id && wide ? "/trade/dealer/company-orders" : null);
  const buy = useBuyCart(me.user_id);
  const [view, setView] = useState<"board" | "table" | null>(null);
  const shownView = view ?? (wide ? "board" : "table");
  const [whole, setWhole] = useState(false); // on a phone: everything, with filters and printing
  const sums = totals(visibleOrders);

  if (me.dealer_id && !wide && !whole) return <PhoneOrders req={ordersReq} onAll={() => setWhole(true)} />;
  return (
    <Page title={t("orders")} icon="box">
      {!wide && <Button kind="secondary" size="lg" onClick={() => setWhole(false)} testId="orders-short">{t("goBack")}</Button>}
      {!me.dealer_id ? (
        <ErrorBox error={t("dealerNotLinked")} />
      ) : profile.error ? (
        <ErrorBox error={profile.error} onRetry={profile.reload} />
      ) : !profile.data ? (
        <Loading what={t("loading")} />
      ) : (
        <Card title={profile.data.name} aside={profile.data.code} className="print:hidden">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-base" data-testid="dealer-profile">
            <dt className="text-slate-600">{t("area")}</dt>
            <dd>{areaOf(profile.data)}</dd>
            <dt className="text-slate-600">{t("phone")}</dt>
            <dd>{profile.data.phone ?? "–"}</dd>
            <dt className="text-slate-600">{t("address")}</dt>
            <dd>{profile.data.address ?? "–"}</dd>
          </dl>
        </Card>
      )}

      {me.dealer_id && <div className="grid gap-6 print:hidden lg:grid-cols-2"><Card title={t("bdProducts")}>{board.error ? <ErrorBox error={board.error} onRetry={board.reload} /> : !board.data ? <Loading what={t("bdProducts")} /> : <><ProductBoard board={board.data} cart={buy.qty} onCart={buy.change} />{Object.values(buy.qty).some(Boolean) && <LinkButton href="/dealer/buy?review=1" size="lg">{t("reviewWord")}</LinkButton>}</>}</Card>
        <Card title={t("bdFromCompany")}><CompanyOrders orders={company.data && stillComing(company.data)} error={company.error} onRetry={company.reload} /></Card></div>}

      {me.dealer_id && (
        <DealerInbox dealerName={profile.data?.name}>
          {({ ids, count, total, print }) => (
            <>
      {(
        ordersReq.error ? (
          <div className="print:hidden"><ErrorBox error={`${t("ordersLoadError")} ${ordersReq.error}`} onRetry={ordersReq.reload} /></div>
        ) : !ordersReq.data ? (
          <div className="print:hidden"><Loading what={t("orders")} /></div>
        ) : !allOrders.length ? (
          <Empty title={t("ordersEmpty")}>{t("ordersEmptyText")}</Empty>
        ) : (
          <div className="space-y-4 print:hidden">
            <Toggle<StatusFilter>
              value={filter}
              onChange={setFilter}
              testId="order-status-filter"
              options={[
                { value: "all", label: t("filterAll") },
                { value: "requested", label: t("statusRequested") },
                { value: "placed", label: t("statusPlaced") },
                { value: "delivered", label: t("statusDelivered") },
                { value: "part_delivered", label: t("statusPartDelivered") },
              ]}
            />
            <div className="grid gap-3 sm:grid-cols-3" data-testid="dealer-totals">
              <KpiTile label={t("totalsOrdered")} value={<Figure value={sums.ordered} unit="bdt" lang={lang} />} />
              <KpiTile label={t("totalsDelivered")} value={<Figure value={sums.delivered} unit="bdt" lang={lang} />} />
              <KpiTile label={t("totalsCollected")} value={<Figure value={sums.collected} unit="bdt" lang={lang} />} />
            </div>
            <SegmentedControl<"board" | "table">
              value={shownView}
              onChange={setView}
              testId="order-view"
              options={[{ value: "board", label: t("viewBoard") }, { value: "table", label: t("viewTable") }]}
            />
            {!visibleOrders.length ? (
              <Empty title={t("ordersEmpty")}>{t("ordersEmptyText")}</Empty>
            ) : (
              <OrderBoard orders={visibleOrders} view={shownView} lang={lang} onOpen={(o) => setActiveOrderId(o.id)} />
            )}
          </div>
        )
      )}
              <OrderDrawer
                order={allOrders.find((o) => o.id === activeOrderId) ?? null}
                onClose={() => setActiveOrderId(null)}
                onSaved={() => { setActiveOrderId(null); ordersReq.reload(); }}
                onPrint={activeOrderId != null && ids.has(activeOrderId) ? () => print(activeOrderId) : undefined}
              />
              {count > 0 && (
                <BottomBar>
                  <span className="min-w-0 truncate text-base font-semibold tabular-nums text-ink">{bdt(total)}</span>
                  <Button size="lg" onClick={() => print(null)} testId="print-all">{t("printDayOrders", { count })}</Button>
                </BottomBar>
              )}
            </>
          )}
        </DealerInbox>
      )}
    </Page>
  );
}
