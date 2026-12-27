"use client";
import { useState } from "react";
import { DealerInbox } from "@/components/DealerInbox";
import { OrderBoard, useWide } from "@/components/OrderBoard";
import { OrderDrawer } from "@/components/OrderDrawer";
import { useSession } from "@/components/Shell";
import { Figure } from "@/components/kit/figure";
import { KpiTile } from "@/components/kit/kpi-tile";
import { SegmentedControl } from "@/components/kit/segmented";
import { Button, Card, Empty, ErrorBox, Loading, Page, Toggle } from "@/components/ui";
import { totals } from "@/lib/board";
import { areaOf, type Dealer } from "@/lib/dealers";
import type { DealerOrdersResponse } from "@/lib/delivery";
import { bdt } from "@/lib/format";
import { useLang } from "@/lib/i18n";
import { useApi } from "@/lib/useApi";
import { BottomBar } from "../BottomBar";

type StatusFilter = "all" | "requested" | "placed" | "delivered" | "part_delivered";

export default function DealerPage() {
  const { t, lang } = useLang();
  const { me } = useSession();
  const profile = useApi<Dealer>(me.dealer_id ? `/trade/dealers/${me.dealer_id}` : null);
  const ordersReq = useApi<DealerOrdersResponse>(me.dealer_id ? "/trade/dealer/orders" : null);
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [activeOrderId, setActiveOrderId] = useState<number | null>(null);

  const allOrders = ordersReq.data?.orders ?? [];
  const returnReasons = ordersReq.data?.return_reasons ?? [];
  const visibleOrders = filter === "all" ? allOrders : allOrders.filter((o) => o.status === filter);
  const wide = useWide();
  const [view, setView] = useState<"board" | "table" | null>(null);
  const shownView = view ?? (wide ? "board" : "table");
  const sums = totals(visibleOrders);

  return (
    <Page title={t("orders")} icon="box">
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
                returnReasons={returnReasons}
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
