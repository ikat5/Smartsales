"use client";
import { useState } from "react";
import { DealerInbox } from "@/components/DealerInbox";
import { useSession } from "@/components/Shell";
import { TagBadge } from "@/components/Tag";
import { Button, Card, Empty, ErrorBox, Field, Loading, Notice, Page, Toggle, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { areaOf, type Dealer } from "@/lib/dealers";
import {
  buildDeliveryPayload,
  initDeliveryDraft,
  orderStatusKey,
  parseNonNegInt,
  previewStatus,
  reasonLabelKey,
  secondaryTotal,
  validateDeliveryDraft,
  type DealerOrder,
  type DealerOrdersResponse,
  type DeliveryDraft,
  type DeliveryIssue,
  type OrderStatus,
} from "@/lib/delivery";
import { bdt, shortDate, stamp } from "@/lib/format";
import { translate, useLang, type Lang } from "@/lib/i18n";
import { useApi } from "@/lib/useApi";

const STATUS_BADGE: Record<OrderStatus, string> = {
  placed: "bg-sky-50 text-sky-800 ring-sky-600/30",
  delivered: "bg-emerald-50 text-emerald-800 ring-emerald-600/30",
  part_delivered: "bg-amber-50 text-amber-800 ring-amber-600/30",
  cancelled: "bg-slate-100 text-slate-600 ring-slate-400/30",
};

function formatIssue(issue: DeliveryIssue, lang: Lang): string {
  switch (issue.kind) {
    case "exceeds_ordered":
      return translate(lang, "errExceedsOrdered", {
        product: issue.product_name,
        delivered: issue.delivered,
        returned: issue.returned,
        ordered: issue.ordered,
      });
    case "negative_qty":
      return translate(lang, "errNegativeQty", { product: issue.product_name });
    case "missing_reason":
      return translate(lang, "errMissingReason", { product: issue.product_name });
    case "invalid_reason":
      return translate(lang, "errInvalidReason", { product: issue.product_name, reason: issue.reason });
    case "invalid_amount":
      return translate(lang, "errInvalidAmount");
  }
}

function DeliveryForm({
  order,
  returnReasons,
  onSaved,
  onCancel,
}: {
  order: DealerOrder;
  returnReasons: string[];
  onSaved: (updated: DealerOrder) => void;
  onCancel: () => void;
}) {
  const { t, lang } = useLang();
  const [draft, setDraft] = useState<DeliveryDraft>(() => initDeliveryDraft(order));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const summary = secondaryTotal(order, draft);
  const nextStatus = previewStatus(order, draft);

  function updateLine(productId: number, patch: Partial<DeliveryDraft["lines"][number]>) {
    setDraft((prev) => ({
      ...prev,
      lines: {
        ...prev.lines,
        [productId]: { ...prev.lines[productId], ...patch },
      },
    }));
  }

  async function submit() {
    const issues = validateDeliveryDraft(order, draft, returnReasons);
    if (issues.length > 0) {
      setProblem(issues.map((x) => formatIssue(x, lang)).join(" "));
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const updated = await api<DealerOrder>(`/trade/dealer/orders/${order.id}/deliver`, {
        method: "POST",
        json: buildDeliveryPayload(order, draft),
      });
      onSaved(updated);
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 space-y-3 border-t border-slate-200 pt-3" data-testid={`delivery-form-${order.id}`}>
      <ul className="divide-y divide-slate-100">
        {order.lines.map((line) => {
          const entry = draft.lines[line.product_id];
          return (
            <li key={line.product_id} className="space-y-2 py-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium text-slate-900">{line.product_name}</div>
                  <div className="text-xs text-slate-500">
                    {line.sku} · {t("perPiece", { price: bdt(line.unit_price) })} · {t("orderedQty")}: {line.qty}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-1.5 text-xs text-slate-700">
                    <span>{t("deliveredQty")}</span>
                    <input
                      className={`${inputCls} !w-20 text-center`}
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={line.qty}
                      step={1}
                      value={entry.delivered_qty}
                      data-testid={`delivered-qty-${line.product_id}`}
                      onChange={(e) => updateLine(line.product_id, { delivered_qty: parseNonNegInt(e.target.value) })}
                    />
                  </label>
                  <label className="flex items-center gap-1.5 text-xs text-slate-700">
                    <span>{t("returnedQty")}</span>
                    <input
                      className={`${inputCls} !w-20 text-center`}
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={line.qty}
                      step={1}
                      value={entry.returned_qty}
                      data-testid={`returned-qty-${line.product_id}`}
                      onChange={(e) => updateLine(line.product_id, { returned_qty: parseNonNegInt(e.target.value) })}
                    />
                  </label>
                </div>
              </div>
              {entry.returned_qty > 0 && (
                <div className="grid gap-2 rounded-lg bg-amber-50/70 p-2.5 sm:grid-cols-2">
                  <Field label={t("returnReason")}>
                    <select
                      className={inputCls}
                      value={entry.return_reason}
                      data-testid={`return-reason-${line.product_id}`}
                      onChange={(e) => updateLine(line.product_id, { return_reason: e.target.value })}
                    >
                      <option value="">–</option>
                      {returnReasons.map((r) => {
                        const k = reasonLabelKey(r);
                        return (
                          <option key={r} value={r}>
                            {k ? t(k) : r}
                          </option>
                        );
                      })}
                    </select>
                  </Field>
                  <Field label={t("returnNote")}>
                    <input
                      className={inputCls}
                      value={entry.return_note}
                      maxLength={500}
                      data-testid={`return-note-${line.product_id}`}
                      onChange={(e) => updateLine(line.product_id, { return_note: e.target.value })}
                    />
                  </Field>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("collectedAmount")}>
          <input
            className={inputCls}
            type="number"
            inputMode="decimal"
            min={0}
            step="0.01"
            placeholder={String(summary.deliveredValue)}
            value={draft.collected_amount}
            data-testid={`collected-amount-${order.id}`}
            onChange={(e) => setDraft((prev) => ({ ...prev, collected_amount: e.target.value }))}
          />
        </Field>
        <div className="flex flex-col justify-end rounded-lg bg-slate-50 p-2.5 text-xs text-slate-700">
          <div className="font-medium text-slate-900">
            {t("deliverySummary", { delivered: summary.deliveredQty, value: bdt(summary.deliveredValue) })}
          </div>
          <div className="mt-0.5">{t("previewStatusLabel", { status: t(orderStatusKey(nextStatus)) })}</div>
        </div>
      </div>

      {problem && <ErrorBox error={problem} />}

      <div className="flex flex-wrap gap-2">
        <Button onClick={submit} disabled={busy} testId={`submit-delivery-${order.id}`}>
          {busy ? t("savingDelivery") : t("recordDelivery")}
        </Button>
        <Button kind="secondary" onClick={onCancel} disabled={busy}>
          {t("cancelForm")}
        </Button>
      </div>
    </div>
  );
}

type StatusFilter = "all" | "placed" | "delivered" | "part_delivered";

export default function DealerPage() {
  const { t } = useLang();
  const { me } = useSession();
  const profile = useApi<Dealer>(me.dealer_id ? `/trade/dealers/${me.dealer_id}` : null);
  const ordersReq = useApi<DealerOrdersResponse>(me.dealer_id ? "/trade/dealer/orders" : null);
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [activeOrderId, setActiveOrderId] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const allOrders = ordersReq.data?.orders ?? [];
  const returnReasons = ordersReq.data?.return_reasons ?? [];
  const visibleOrders = filter === "all" ? allOrders : allOrders.filter((o) => o.status === filter);

  return (
    <Page title={t("orders")} icon="box">
      {!me.dealer_id ? (
        <ErrorBox error={t("dealerNotLinked")} />
      ) : profile.error ? (
        <ErrorBox error={profile.error} />
      ) : !profile.data ? (
        <Loading what={t("loading")} />
      ) : (
        <Card title={profile.data.name} aside={profile.data.code} className="print:hidden">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm" data-testid="dealer-profile">
            <dt className="text-slate-500">{t("area")}</dt>
            <dd>{areaOf(profile.data)}</dd>
            <dt className="text-slate-500">{t("phone")}</dt>
            <dd>{profile.data.phone ?? "–"}</dd>
            <dt className="text-slate-500">{t("address")}</dt>
            <dd>{profile.data.address ?? "–"}</dd>
          </dl>
        </Card>
      )}

      {me.dealer_id && <DealerInbox />}

      {notice && <div className="print:hidden"><Notice>{notice}</Notice></div>}

      {me.dealer_id && (
        ordersReq.error ? (
          <div className="print:hidden"><ErrorBox error={`${t("ordersLoadError")} ${ordersReq.error}`} /></div>
        ) : !ordersReq.data ? (
          <div className="print:hidden"><Loading what={t("orders")} /></div>
        ) : !allOrders.length ? null : (
          <div className="space-y-4 print:hidden">
            <Toggle<StatusFilter>
              value={filter}
              onChange={setFilter}
              testId="order-status-filter"
              options={[
                { value: "all", label: t("filterAll") },
                { value: "placed", label: t("statusPlaced") },
                { value: "delivered", label: t("statusDelivered") },
                { value: "part_delivered", label: t("statusPartDelivered") },
              ]}
            />
            {!visibleOrders.length ? (
              <Empty title={t("ordersEmpty")}>{t("ordersEmptyText")}</Empty>
            ) : (
              visibleOrders.map((order) => {
                const isOpen = activeOrderId === order.id;
                const badgeCls = STATUS_BADGE[order.status];
                return (
                  <Card
                    key={order.id}
                    title={
                      <span className="flex flex-wrap items-center gap-2">
                        <span>{order.shop_name ?? order.shop_owner ?? `#${order.shop_id}`}</span>
                        <span className={`inline-flex items-center rounded px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${badgeCls}`} data-testid={`order-status-${order.id}`}>
                          {t(orderStatusKey(order.status))}
                        </span>
                        <TagBadge tag={order.delivery?.source_tag ?? order.source_tag} date={order.delivery?.delivered_at ?? order.delivery_day} />
                      </span>
                    }
                    aside={<span>#{order.order_no} · {t("deliveryDateLabel", { day: shortDate(order.delivery_day) })}</span>}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                      <div>
                        {[order.market_name, order.route_name, order.shop_phone].filter(Boolean).join(" · ") || "–"}
                      </div>
                      <div className="font-medium text-slate-900">
                        {order.status === "placed" || order.status === "cancelled"
                          ? t("orderTotal", { total: bdt(order.ordered_total_value) })
                          : t("deliverySummary", { delivered: order.delivered_qty, value: bdt(order.delivered_total_value) })}
                      </div>
                    </div>

                    {!isOpen && (
                      <ul className="mt-2 divide-y divide-slate-100 text-sm">
                        {order.lines.map((l) => (
                          <li key={l.product_id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                            <span className="text-slate-800">{l.product_name}</span>
                            <span className="text-xs text-slate-600">
                              {t("orderedQty")}: {l.qty}
                              {l.delivered_qty != null ? ` · ${t("deliveredQty")}: ${l.delivered_qty}` : ""}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}

                    {order.delivery && (
                      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                        <span>{t("deliveredAtLabel")}: {stamp(order.delivery.delivered_at)}</span>
                        {order.collected_amount != null && (
                          <span>{t("collectedAmount")}: {bdt(order.collected_amount)}</span>
                        )}
                      </div>
                    )}

                    {order.returns.length > 0 && (
                      <div className="mt-2 rounded-lg bg-amber-50/70 p-2.5 text-xs text-amber-950">
                        <div className="font-semibold">{t("recordedReturns")}</div>
                        <ul className="mt-1 space-y-0.5">
                          {order.returns.map((rt) => {
                            const rk = reasonLabelKey(rt.reason);
                            return (
                              <li key={rt.id}>
                                {rt.product_name}: {rt.qty} · {rk ? t(rk) : rt.reason}
                                {rt.note ? ` — ${rt.note}` : ""}
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}

                    {order.status === "placed" && !isOpen && (
                      <div className="mt-3">
                        <Button onClick={() => setActiveOrderId(order.id)} testId={`open-delivery-${order.id}`}>
                          {t("recordDelivery")}
                        </Button>
                      </div>
                    )}

                    {order.status === "placed" && isOpen && (
                      <DeliveryForm
                        order={order}
                        returnReasons={returnReasons}
                        onCancel={() => setActiveOrderId(null)}
                        onSaved={(updated) => {
                          setActiveOrderId(null);
                          setNotice(t("deliverySaved", { no: updated.order_no }));
                          ordersReq.reload();
                        }}
                      />
                    )}
                  </Card>
                );
              })
            )}
          </div>
        )
      )}
    </Page>
  );
}
