"use client";
import { useState } from "react";
import { toast } from "sonner";
import { Icon } from "@/components/Icon";
import { STATUS_OF, useWide } from "@/components/OrderBoard";
import { TracingBeam } from "@/components/fx/tracing-beam";
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/kit/drawer";
import { StatusPill } from "@/components/kit/status-pill";
import { Button, ErrorBox, Field, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { orderTimeline } from "@/lib/board";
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
  type DeliveryDraft,
  type DeliveryIssue,
} from "@/lib/delivery";
import { bdt, stamp } from "@/lib/format";
import { translate, useLang, type Key, type Lang } from "@/lib/i18n";
import { dhakaToday, readableDay } from "@/lib/inbox";
import { digits, money } from "@/lib/order";
import { answerProblem } from "@/lib/shop";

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

export function DeliveryForm({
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
    const request = api<DealerOrder>(`/trade/dealer/orders/${order.id}/deliver`, {
      method: "POST",
      json: buildDeliveryPayload(order, draft),
    });
    toast.promise(request, { loading: t("deliverySaving"), success: t("deliverySaved", { no: order.order_no }), error: (e: Error) => e.message });
    try {
      onSaved(await request);
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 border-t border-hairline pt-3" data-testid={`delivery-form-${order.id}`}>
      <ul className="divide-y divide-hairline">
        {order.lines.map((line) => {
          const entry = draft.lines[line.product_id];
          return (
            <li key={line.product_id} className="space-y-2 py-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium text-ink">{line.product_name}</div>
                  <div className="text-base tabular-nums text-ink-2">
                    {line.sku} · {t("perPiece", { price: bdt(line.unit_price) })} · {t("orderedQty")}: {line.qty}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-1.5 text-base text-ink-2">
                    <span>{t("deliveredQty")}</span>
                    <input
                      className={`${inputCls} !w-24 !min-h-12 !text-base text-center tabular-nums`}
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
                  <label className="flex items-center gap-1.5 text-base text-ink-2">
                    <span>{t("returnedQty")}</span>
                    <input
                      className={`${inputCls} !w-24 !min-h-12 !text-base text-center tabular-nums`}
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
                <div className="grid gap-2 rounded-lg bg-watch-50 p-2.5 sm:grid-cols-2">
                  <Field label={t("returnReason")}>
                    <select
                      className={`${inputCls} !min-h-12 !text-base`}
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
                      className={`${inputCls} !min-h-12 !text-base`}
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
            className={`${inputCls} !min-h-12 !text-base tabular-nums`}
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
        <div className="flex flex-col justify-end rounded-lg bg-subtle p-2.5 text-base tabular-nums text-ink-2">
          <div className="font-medium text-ink">
            {t("deliverySummary", { delivered: summary.deliveredQty, value: bdt(summary.deliveredValue) })}
          </div>
          <div className="mt-0.5">{t("previewStatusLabel", { status: t(orderStatusKey(nextStatus)) })}</div>
        </div>
      </div>

      {problem && <ErrorBox error={problem} />}

      <div className="flex flex-wrap gap-2">
        <Button size="lg" onClick={submit} loading={busy} testId={`submit-delivery-${order.id}`}>
          {busy ? t("savingDelivery") : t("recordDelivery")}
        </Button>
        <Button size="lg" kind="secondary" onClick={onCancel} disabled={busy}>
          {t("cancelForm")}
        </Button>
      </div>
    </div>
  );
}

/** The dealer's answer to an order a shop sent itself: all of it, fewer pieces, or no. */
function AnswerForm({ order, onSaved }: { order: DealerOrder; onSaved: () => void }) {
  const { t, lang } = useLang();
  const [send, setSend] = useState<Record<number, number>>({});
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<"accept" | "reject" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  async function answer(accept: boolean) {
    const wrong = answerProblem(order.lines, send, reason, accept);
    if (wrong) return setProblem(t(wrong));
    setBusy(accept ? "accept" : "reject");
    setProblem(null);
    const lines = order.lines.map((l) => ({ product_id: l.product_id, qty: send[l.product_id] ?? l.qty }));
    try {
      await api(`/trade/dealer/orders/${order.id}/${accept ? "accept" : "reject"}`, { method: "POST", json: accept ? { lines, reason: reason.trim() || null } : { reason: reason.trim() } });
      toast.success(t("ansDone", { no: order.order_no }));
      onSaved();
    } catch (e) {
      setProblem((e as Error).message);
      setBusy(null);
    }
  }
  return (
    <div className="space-y-4 border-t border-hairline pt-3" data-testid={`answer-form-${order.id}`}>
      <p className="text-base text-ink">{t("ansTitle")}</p>
      {order.lines.map((l) => (
        <label key={l.product_id} className="flex flex-wrap items-center justify-between gap-2 text-base text-ink">
          <span className="min-w-0 break-words">{l.product_name}<span className="block text-ink-2">{t("orderedQty")}: {digits(String(l.qty), lang)}</span></span>
          <span className="flex items-center gap-2 text-ink-2">{t("ansQty")}
            <input className={`${inputCls} !w-24 !min-h-12 !text-base text-center tabular-nums`} type="number" inputMode="numeric" min={0} max={l.qty} step={1} value={send[l.product_id] ?? l.qty} data-testid={`send-qty-${l.product_id}`}
              onChange={(e) => setSend({ ...send, [l.product_id]: parseNonNegInt(e.target.value, l.qty) })} />
          </span>
        </label>
      ))}
      <Field label={t("ansReason")}><input className={`${inputCls} !min-h-12 !text-base`} maxLength={500} value={reason} data-testid="answer-reason" onChange={(e) => setReason(e.target.value)} /></Field>
      {problem && <ErrorBox error={problem} />}
      <div className="flex flex-wrap gap-2">
        <Button size="lg" onClick={() => answer(true)} disabled={!!busy} loading={busy === "accept"} testId="answer-accept">{t("ansAccept")}</Button>
        <Button size="lg" kind="danger" onClick={() => answer(false)} disabled={!!busy} loading={busy === "reject"} testId="answer-reject">{t("ansReject")}</Button>
      </div>
    </div>
  );
}

const TITLE: Record<string, Key> = { placed: "timelinePlaced", due: "timelineDue", delivered: "timelineDelivered", part_delivered: "timelinePartDelivered", returned: "timelineReturned" };

export function OrderDrawer({ order, returnReasons, onClose, onSaved, onPrint }: { order: DealerOrder | null; returnReasons: string[]; onClose: () => void; onSaved: () => void; onPrint?: () => void }) {
  const { t, lang } = useLang();
  const wide = useWide();
  const today = dhakaToday();
  const day = (at: string) => (at.includes("T") ? stamp(at) : readableDay(at, today, lang) || at);
  return (
    <Drawer open={order != null} onOpenChange={(o) => { if (!o) onClose(); }} swipeDirection={wide ? "right" : "down"} showSwipeHandle>
      <DrawerContent data-testid="order-drawer" lang={lang}>
        {order && (
          <>
            <DrawerHeader className="flex-row items-start justify-between gap-3 text-left">
              <div className="min-w-0">
                <DrawerTitle className="font-mono">{order.order_no}</DrawerTitle>
                <DrawerDescription>{order.shop_name ?? order.shop_owner ?? `#${order.shop_id}`}</DrawerDescription>
              </div>
              <DrawerClose aria-label="Close" className="-mr-2 -mt-1 grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-subtle hover:text-ink">
                <Icon name="close" className="h-5 w-5" />
              </DrawerClose>
            </DrawerHeader>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
              <StatusPill status={STATUS_OF[order.status]} label={t(orderStatusKey(order.status))} testId={`drawer-status-${order.id}`} />
              <TracingBeam
                testId="order-timeline"
                items={orderTimeline(order).map((e, i) => ({
                  id: `${e.key}-${i}`,
                  title: t(TITLE[e.key]),
                  sub: digits(day(e.at), lang),
                  detail: e.detail && digits(e.detail, lang),
                  done: e.key !== "due" || order.delivery != null,
                }))}
              />
              <ul className="divide-y divide-hairline text-sm">
                {order.lines.map((l) => (
                  <li key={l.product_id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                    <span className="text-ink">{l.product_name}</span>
                    <span className="font-mono text-ink-2">
                      {t("orderedQty")}: {digits(String(l.qty), lang)}
                      {l.delivered_qty != null ? ` · ${t("deliveredQty")}: ${digits(String(l.delivered_qty), lang)}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="flex justify-between gap-2 text-sm text-ink-2">
                <span>{t("totalsOrdered")}: <span className="font-mono text-ink">{money(order.ordered_total_value, lang)}</span></span>
                <span>{t("totalsDelivered")}: <span className="font-mono text-ink">{money(order.delivered_total_value, lang)}</span></span>
              </div>
              {order.status === "requested" && <AnswerForm key={order.id} order={order} onSaved={onSaved} />}
              {order.status === "placed" && <DeliveryForm key={order.id} order={order} returnReasons={returnReasons} onCancel={onClose} onSaved={onSaved} />}
            </div>
            {onPrint && (
              <DrawerFooter className="border-t border-hairline pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
                <Button size="lg" kind="secondary" onClick={onPrint} testId="print-one">{t("printOrder")}</Button>
              </DrawerFooter>
            )}
          </>
        )}
      </DrawerContent>
    </Drawer>
  );
}
