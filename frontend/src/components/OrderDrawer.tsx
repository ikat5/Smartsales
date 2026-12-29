"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Icon } from "@/components/Icon";
import { STATUS_OF } from "@/components/OrderBoard";
import { useWide } from "@/lib/useWide";
import { TracingBeam } from "@/components/fx/tracing-beam";
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/kit/drawer";
import { StatusPill } from "@/components/kit/status-pill";
import { PhotoPicker, PhotoRow } from "@/components/ShopPhotos";
import { Button, Details, ErrorBox, Field, LinkButton, Notice, Select, inputCls } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import { orderTimeline } from "@/lib/board";
import {
  PAY_METHODS,
  buildDeliveryPayload,
  initDeliveryDraft,
  missing,
  missingValue,
  parseAmount,
  orderStatusKey,
  parseNonNegInt,
  payKey,
  previewStatus,
  reasonLabelKey,
  secondaryTotal,
  unpaid,
  validateDeliveryDraft,
  type DealerOrder,
  type DeliveryDraft,
  type DeliveryIssue,
  type ToDeliver,
} from "@/lib/delivery";
import { bdt, stamp } from "@/lib/format";
import { translate, useLang, type Key, type Lang } from "@/lib/i18n";
import { dhakaToday, readableDay } from "@/lib/inbox";
import { digits, money } from "@/lib/order";
import { QUEUED, send } from "@/lib/outbox";
import { sendPhotos } from "@/lib/photo";
import { answerProblem, mapLink } from "@/lib/shop";
import { overLimit } from "@/lib/trading";
import { getPosition } from "@/lib/useLocation";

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
    case "nothing":
      return translate(lang, "delivNothing");
    case "invalid_amount":
      return translate(lang, "errInvalidAmount");
  }
}

/** Where the salesman is, as a proof. Nothing waits long for it, and without it the delivery is saved too. */
const whereNow = () => Promise.race([getPosition().then(({ lon, lat }) => ({ lon, lat }), () => ({})), new Promise<object>((ok) => setTimeout(() => ok({}), 4000))]);

/** One trip to the shop. `root` is the API of the one who brings the goods: the dealer or a salesman. */
export function DeliveryForm({
  order,
  root,
  returnReasons,
  onSaved,
  onCancel,
}: {
  order: ToDeliver;
  root: "/trade/dealer" | "/field/sr";
  returnReasons: string[];
  onSaved: () => void;
  onCancel: () => void;
}) {
  const { t, lang } = useLang();
  const [draft, setDraft] = useState<DeliveryDraft>(() => initDeliveryDraft(order));
  const [photos, setPhotos] = useState<Blob[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const sent = useRef<{ body: string; key: string } | null>(null); // the same trip again after a lost answer is not a second one

  const router = useRouter();
  const later = missing(order, draft);
  const summary = secondaryTotal(order, draft);
  const nextStatus = previewStatus(order, draft);
  const rest = unpaid(order, draft);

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
    const body = buildDeliveryPayload(order, draft), text = JSON.stringify(body);
    if (sent.current?.body !== text) sent.current = { body: text, key: crypto.randomUUID() };
    const spot = root === "/field/sr" ? await whereNow() : {};
    const request = send(`${root}/orders/${order.id}/deliver`, { ...body, ...spot, client_key: sent.current.key }, { label: t("offDeliver", { no: order.order_no }) });
    toast.promise(request, { loading: t("deliverySaving"), success: (r) => (r === QUEUED ? t("offSaved") : t("deliverySaved", { no: order.order_no })), error: (e: Error) => e.message });
    try {
      const r = await request;
      if (photos.length && (r === QUEUED || !(await sendPhotos(`${root}/orders/${order.id}/photos`, photos)))) toast.warning(t("pfFailed"));
      if (root === "/field/sr" && r !== QUEUED) toast(t("invOrder", { no: order.order_no }), { duration: 10_000, classNames: { actionButton: "!min-h-12 !px-4 !text-base" }, action: { label: t("invoice"), onClick: () => router.push(`/sr/invoice?order=${order.id}`) } });
      onSaved();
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
                    {t("perPiece", { price: bdt(line.unit_price) })} · {t("orderedQty")}: {line.qty}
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
          {rest > 0 && <div className="mt-0.5 font-medium text-watch-700">{t("owesAmount", { amount: money(rest, lang) })}</div>}
        </div>
        {Number(parseAmount(draft.collected_amount)) > 0 && (
          <Select label={t("payMethod")} value={draft.method ?? "cash"} onChange={(m) => setDraft((prev) => ({ ...prev, method: m }))} testId={`method-${order.id}`}
            options={PAY_METHODS.map((m) => ({ value: m, label: t(payKey(m)) }))} />
        )}
        {later > 0 && (
          <Field label={digits(t("nextDelivery", { n: later }), lang)} hint={t("nextDeliveryHint")}>
            <input className={`${inputCls} !min-h-12 !text-base`} type="date" min={dhakaToday()} value={draft.next_day ?? ""} disabled={draft.close_rest} data-testid={`next-day-${order.id}`}
              onChange={(e) => setDraft((prev) => ({ ...prev, next_day: e.target.value }))} />
          </Field>
        )}
        {later > 0 && (
          <div className="space-y-1 text-base text-ink">
            {!draft.close_rest && <p className="font-medium" data-testid="rest-pending">{digits(t("restPending", { n: later, amount: money(missingValue(order, draft), lang) }), lang)}</p>}
            <label className="flex min-h-12 items-center gap-3"><input type="checkbox" className="h-6 w-6" checked={!!draft.close_rest} data-testid="close-rest-now" onChange={(e) => setDraft((prev) => ({ ...prev, close_rest: e.target.checked }))} />{t("restNever")}</label>
          </div>
        )}
        {rest > 0 && (
          <Field label={t("payDay")} hint={readableDay(draft.promised_day ?? "", dhakaToday(), lang) || undefined}>
            <input className={`${inputCls} !min-h-12 !text-base`} type="date" min={dhakaToday()} value={draft.promised_day ?? ""} data-testid={`promised-day-${order.id}`}
              onChange={(e) => setDraft((prev) => ({ ...prev, promised_day: e.target.value }))} />
          </Field>
        )}
      </div>

      <Details summary={t("pfTitle")}>
        <p className="mb-3 text-base text-ink-2">{t("pfOffline")}</p>
        <PhotoPicker lang={lang} photos={photos} onChange={setPhotos} max={4} />
      </Details>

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

const FAILS = ["failShopClosed", "failOwnerAway", "failNoMoney", "failRefused", "failVehicle", "failOther"] as const;

/** Nobody took the goods: the reason, and the day of the next try. The order stays open. */
export function FailedForm({ id, root, onSaved }: { id: number; root: "/trade/dealer" | "/field/sr"; onSaved: () => void }) {
  const { t } = useLang();
  const [why, setWhy] = useState<(typeof FAILS)[number]>("failShopClosed");
  const [other, setOther] = useState("");
  const [day, setDay] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [key] = useState(() => crypto.randomUUID());
  async function save() {
    const reason = why === "failOther" ? other.trim() : t(why);
    if (reason.length < 3) return setProblem(t("failedWhy"));
    setBusy(true);
    setProblem(null);
    try {
      const r = await send(`${root}/orders/${id}/failed`, { reason, next_day: day || null, client_key: key }, { label: `${t("notDelivered")}: ${reason}` });
      toast.success(t(r === QUEUED ? "offSaved" : "failedSaved"));
      onSaved();
    } catch (e) {
      setProblem((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Details summary={t("notDelivered")}>
      <div className="space-y-3" data-testid={`failed-form-${id}`}>
        <Select label={t("failedWhy")} value={why} onChange={setWhy} testId="failed-why" options={FAILS.map((f) => ({ value: f, label: t(f) }))} />
        {why === "failOther" && <Field label={t("reqReason")}><input className={`${inputCls} !min-h-12 !text-base`} maxLength={500} value={other} onChange={(e) => setOther(e.target.value)} /></Field>}
        <Field label={t("failedNext")}><input className={`${inputCls} !min-h-12 !text-base`} type="date" min={dhakaToday()} value={day} onChange={(e) => setDay(e.target.value)} /></Field>
        {problem && <ErrorBox error={problem} />}
        <Button size="lg" kind="secondary" onClick={save} loading={busy} testId="failed-save">{t("failedSave")}</Button>
      </div>
    </Details>
  );
}

/** The missing goods will not come after all. */
function CloseRest({ id, onSaved }: { id: number; onSaved: () => void }) {
  const { t } = useLang();
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const save = () => api(`/trade/dealer/orders/${id}/close-rest`, { method: "POST", json: { reason: reason.trim() } }).then(onSaved, (e: Error) => setProblem(e.message));
  return (
    <Details summary={t("closeRest")}>
      <div className="space-y-3">
        <Field label={t("closeRestWhy")}><input className={`${inputCls} !min-h-12 !text-base`} maxLength={500} value={reason} data-testid="close-reason" onChange={(e) => setReason(e.target.value)} /></Field>
        {problem && <ErrorBox error={problem} />}
        <Button size="lg" kind="secondary" onClick={save} disabled={reason.trim().length < 3} testId="close-rest">{t("closeRest")}</Button>
      </div>
    </Details>
  );
}

/** Another delivery day. The old one stays in the history of the order. */
function MoveDay({ order, onSaved }: { order: DealerOrder; onSaved: () => void }) {
  const { t } = useLang();
  const [day, setDay] = useState(""), [reason, setReason] = useState(""), [problem, setProblem] = useState<string | null>(null), [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    setProblem(null);
    try { await api(`/trade/dealer/orders/${order.id}/delivery-day`, { method: "POST", json: { day, reason: reason.trim() || null } }); toast.success(t("moveDayDone")); onSaved(); } catch (e) { setProblem((e as Error).message); setBusy(false); }
  }
  return (
    <Details summary={t("moveDay")}>
      <div className="space-y-3" data-testid="move-day">
        <Field label={t("moveDayNew")}><input className={`${inputCls} !min-h-12 !text-base`} type="date" min={dhakaToday()} value={day} data-testid="move-day-new" onChange={(e) => setDay(e.target.value)} /></Field>
        <Field label={t("reqReason")}><input className={`${inputCls} !min-h-12 !text-base`} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        {problem && <ErrorBox error={problem} />}
        <Button size="lg" kind="secondary" onClick={save} loading={busy} disabled={!day || day === order.delivery_day} testId="move-day-save">{t("moveDay")}</Button>
      </div>
    </Details>
  );
}

/** The dealer takes back an accepted order while nothing of it was delivered. */
function CancelAccepted({ id, onSaved }: { id: number; onSaved: () => void }) {
  const { t } = useLang();
  const [reason, setReason] = useState(""), [problem, setProblem] = useState<string | null>(null), [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    setProblem(null);
    try { await api(`/trade/dealer/orders/${id}/cancel`, { method: "POST", json: { reason: reason.trim() } }); toast.success(t("cancelOrderDone")); onSaved(); } catch (e) { setProblem((e as Error).message); setBusy(false); }
  }
  return (
    <Details summary={t("cancelOrder2")}>
      <div className="space-y-3" data-testid="cancel-accepted">
        <p className="text-base text-ink">{t("cancelOrderSure")}</p>
        <Field label={t("reqReason")}><input className={`${inputCls} !min-h-12 !text-base`} maxLength={500} value={reason} data-testid="cancel-reason" onChange={(e) => setReason(e.target.value)} /></Field>
        {problem && <ErrorBox error={problem} />}
        <Button size="lg" kind="danger" onClick={save} loading={busy} disabled={reason.trim().length < 3} testId="cancel-save">{t("cancelOrder2")}</Button>
      </div>
    </Details>
  );
}

/** Who wrote the order, and how the shop agreed to it. */
function Origin({ order }: { order: DealerOrder }) {
  const { t } = useLang();
  if (!order.channel) return null;
  const by = order.channel === "salesman" ? t("bySr", { name: order.salesman_name ?? "" }) : t(order.channel === "dealer" ? "byDealer" : "byShop");
  if (order.channel === "salesman" && !order.confirmed_how) return <div data-testid="origin"><p className="text-base text-ink">{by}</p><Notice kind="warn">{t("agreedNone")}</Notice></div>;
  return <p className="text-base text-ink" data-testid="origin">{by}{order.channel !== "shop_app" && order.confirmed_how && ` · ${t(`agreed_${order.confirmed_how}`)}`}</p>;
}

/** The dealer's answer to an order: all of it, fewer pieces, or no. */
function AnswerForm({ order, onSaved }: { order: DealerOrder; onSaved: () => void }) {
  const { t, lang } = useLang();
  const [send, setSend] = useState<Record<number, number>>({});
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<"accept" | "reject" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [short, setShort] = useState(false); // the server found too little stock
  const [overOk, setOverOk] = useState(false); // the server found the credit limit
  const worth = order.lines.reduce((s, l) => s + (send[l.product_id] ?? l.qty) * l.unit_price, 0);
  const over = overLimit(order.credit_limit, order.shop_owed, 0, worth);
  async function answer(accept: boolean, later = false) {
    const wrong = answerProblem(order.lines, send, reason, accept);
    if (wrong) return setProblem(t(wrong));
    setBusy(accept ? "accept" : "reject");
    setProblem(null);
    const lines = order.lines.map((l) => ({ product_id: l.product_id, qty: send[l.product_id] ?? l.qty }));
    try {
      await api(`/trade/dealer/orders/${order.id}/${accept ? "accept" : "reject"}`, { method: "POST", json: accept ? { lines, reason: reason.trim() || null, later, limit_ok: over > 0 || overOk } : { reason: reason.trim() } });
      toast.success(t("ansDone", { no: order.order_no }));
      onSaved();
    } catch (e) {
      setProblem((e as Error).message);
      setShort(accept && e instanceof ApiError && e.status === 409);
      setOverOk(e instanceof ApiError && e.status === 428);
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
      {!!order.shop_owed && order.shop_owed > 0 && <p className="text-base text-ink" data-testid="shop-owed">{t("owesAmount", { amount: money(order.shop_owed, lang) })}</p>}
      {over > 0 && <Notice kind="warn"><span data-testid="limit-over">{t("limitOver", { amount: money(over, lang), limit: money(order.credit_limit ?? 0, lang) })}</span></Notice>}
      <Field label={t("ansReason")}><input className={`${inputCls} !min-h-12 !text-base`} maxLength={500} value={reason} data-testid="answer-reason" onChange={(e) => setReason(e.target.value)} /></Field>
      {problem && <ErrorBox error={problem} />}
      <div className="flex flex-wrap gap-2">
        <Button size="lg" onClick={() => answer(true)} disabled={!!busy} loading={busy === "accept"} testId="answer-accept">{t(over > 0 || overOk ? "acceptOver" : "ansAccept")}</Button>
        {short && <Button size="lg" kind="secondary" onClick={() => answer(true, true)} disabled={!!busy} testId="answer-later">{t("ansLater")}</Button>}
        <Button size="lg" kind="danger" onClick={() => answer(false)} disabled={!!busy} loading={busy === "reject"} testId="answer-reject">{t("ansReject")}</Button>
      </div>
    </div>
  );
}

const TITLE: Record<string, Key> = { placed: "timelinePlaced", due: "timelineDue", delivered: "timelineDelivered", part_delivered: "timelinePartDelivered", returned: "timelineReturned", failed: "timelineFailed", moved: "timelineMoved", cancelled: "timelineCancelled" };

export function OrderDrawer({ order, onClose, onSaved, onPrint }: { order: DealerOrder | null; onClose: () => void; onSaved: () => void; onPrint?: () => void }) {
  const { t, lang } = useLang();
  const wide = useWide();
  const today = dhakaToday();
  const day = (at: string) => (at.includes("T") ? stamp(at, lang) : readableDay(at, today, lang) || at);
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
              <Origin order={order} />
              {order.rest_open && <Notice kind="warn">{t("restComes", { day: digits(day(order.delivery_day), lang) })}</Notice>}
              <TracingBeam
                testId="order-timeline"
                items={orderTimeline(order).map((e, i) => ({
                  id: `${e.key}-${i}`,
                  title: t(TITLE[e.key]),
                  sub: digits(day(e.at), lang),
                  detail: e.detail && digits(e.detail, lang),
                  done: e.key !== "due" || (order.delivery != null && !order.rest_open),
                }))}
              />
              <ul className="divide-y divide-hairline text-sm">
                {order.lines.map((l) => (
                  <li key={l.product_id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                    <span className="text-ink">{l.product_name}</span>
                    <span className="font-mono text-ink-2">
                      {t("orderedQty")}: {digits(String(l.qty), lang)}
                      {l.delivered_qty != null ? ` · ${t("deliveredQty")}: ${digits(String(l.delivered_qty), lang)}` : ""}
                      {l.pending_qty ? ` · ${t("pendingWord")}: ${digits(String(l.pending_qty), lang)}` : ""}
                      <span className="block text-right">{money(l.unit_price, lang)} × {digits(String(l.qty), lang)} = {money(l.unit_price * l.qty, lang)}</span>
                    </span>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap justify-between gap-2 text-sm text-ink-2" data-testid="order-amounts">
                <span>{t("totalsOrdered")}: <span className="font-mono text-ink">{money(order.ordered_total_value, lang)}</span></span>
                <span>{t("totalsDelivered")}: <span className="font-mono text-ink">{money(order.delivered_total_value, lang)}</span></span>
                {!!order.pending_total_value && <span>{t("pendingWord")}: <span className="font-mono text-ink">{money(order.pending_total_value, lang)}</span></span>}
                {!!order.cancelled_total_value && <span>{t("cancelledWord")}: <span className="font-mono text-ink">{money(order.cancelled_total_value, lang)}</span></span>}
              </div>
              {!!order.photos?.length && <PhotoRow base="/trade/dealer/photos" photos={order.photos} lang={lang} />}
              {order.trips?.filter((x) => x.lon != null && x.lat != null).map((x) => <a key={x.at} className="inline-flex min-h-12 items-center text-base text-ink underline" target="_blank" rel="noreferrer" href={mapLink({ lon: x.lon!, lat: x.lat! })}>{t("pfPlace")} · {digits(stamp(x.at, lang), lang)}</a>)}
              {order.delivered_qty > 0 && <LinkButton href={`/dealer/invoice?order=${order.id}`} kind="secondary" size="lg">{t("invoices")}</LinkButton>}
              {order.status === "requested" && <AnswerForm key={order.id} order={order} onSaved={onSaved} />}
              {(order.status === "placed" || order.rest_open) && (
                <>
                  <p className="text-base text-ink">{t("bySalesmanBrings")}</p>
                  <MoveDay key={`m${order.id}`} order={order} onSaved={onSaved} />
                  {!order.delivered_qty && <CancelAccepted key={`x${order.id}`} id={order.id} onSaved={onSaved} />}
                </>
              )}
              {order.rest_open && <CloseRest key={`c${order.id}`} id={order.id} onSaved={onSaved} />}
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
