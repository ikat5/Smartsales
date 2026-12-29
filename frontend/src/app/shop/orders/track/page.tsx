"use client";
import type { Map as MLMap } from "maplibre-gl";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { CancelOrder } from "@/components/CancelOrder";
import { hereAt, hereLayers } from "@/components/dayLayers";
import { MapView, fitTo, setLayer } from "@/components/MapView";
import { AppPage } from "@/components/app/AppPage";
import { Glyph } from "@/components/app/Glyph";
import { MenuRow } from "@/components/app/MeParts";
import { PersonRing, PhotoRow } from "@/components/app/patterns";
import { Details, ErrorBox, Loading } from "@/components/ui";
import { clock12 } from "@/lib/appLook";
import { stamp } from "@/lib/format";
import { useLang, type Key } from "@/lib/i18n";
import { dhakaToday, readableDay } from "@/lib/inbox";
import { mapChrome } from "@/lib/mapTheme";
import { digits, money } from "@/lib/order";
import { orderEventKey } from "@/lib/shop";
import { steps, type Track } from "@/lib/shopApp";
import { fc, lineFeature, markFor } from "@/lib/supply";
import { useTheme } from "@/lib/theme";
import { useApi } from "@/lib/useApi";

const EVERY_MS = 60_000;

/** The salesman and the shop, and the road between them. Without an answer of the road server there is no line. */
function WayMap({ d }: { d: Track & { live: NonNullable<Track["live"]> } }) {
  const { t } = useLang();
  const [map, setMap] = useState<MLMap | null>(null);
  const theme = useTheme(), fitted = useRef(false);
  useEffect(() => {
    if (!map || !d.shop) return;
    const mark = markFor(theme), chrome = mapChrome(theme), path = d.way?.path ?? [];
    setLayer(map, "tr-way", fc(path.length > 1 ? [lineFeature(path)] : []), [{ id: "tr-way-l", type: "line", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": mark.visited, "line-width": 6 } }]);
    setLayer(map, "tr-shop", fc([{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [d.shop.lon, d.shop.lat] } }]), [{ id: "tr-shop-c", type: "circle", paint: { "circle-radius": 11, "circle-color": chrome.label, "circle-stroke-color": chrome.markerStroke, "circle-stroke-width": 3 } }]);
    setLayer(map, "tr-man", hereAt(d.live, null), hereLayers("tr-man", mark.visited, chrome.markerStroke));
    if (!fitted.current) { fitted.current = true; fitTo(map, [[d.shop.lon, d.shop.lat], [d.live.lon, d.live.lat], ...path], 70, 16); }
  }, [map, d, theme]);
  return <div className="ap-map -mx-5"><MapView onReady={setMap} className="h-[38dvh] min-h-[240px]" label={t("trMap")} /></div>;
}

function Follow() {
  const { t, lang } = useLang();
  const id = Number(useSearchParams().get("order")) || 0;
  const { data: d, error, reload } = useApi<Track>(id ? `/shops/me/orders/${id}/track` : null);
  const waits = d?.before != null;
  useEffect(() => {
    if (!waits) return;
    const timer = setInterval(() => { if (document.visibilityState === "visible") reload(); }, EVERY_MS);
    return () => clearInterval(timer);
  }, [waits, reload]);
  if (!d) return <AppPage title={t("trTitle")} back="/shop/orders" ready={!!error}>{error ? <ErrorBox error={error} onRetry={reload} /> : <Loading what={t("trTitle")} />}</AppPage>;
  const o = d.order, today = dhakaToday(), day = digits(readableDay(o.delivery_day, today, lang) || o.delivery_day, lang), say = (k: Key, v: Record<string, string | number>) => digits(t(k, v), lang);
  const title = o.status === "cancelled" ? t("statusCancelled") : o.status === "requested" ? t("trWaiting") : d.live && d.way?.minutes != null ? say("trMinutes", { n: d.way.minutes })
    : d.before === 0 ? t("trNext") : d.before ? say(d.before === 1 ? "trBeforeOne" : "trBefore", { n: d.before }) : o.status === "delivered" || (o.status === "part_delivered" && !o.rest_open) ? t("statusDelivered") : t("trDay", { day });
  const when = (at: string) => digits(new Date(at).toLocaleDateString("sv-SE", { timeZone: "Asia/Dhaka" }) === today ? clock12(at) : stamp(at, lang), lang);
  const reason = [...o.events].reverse().find((e) => e.reason)?.reason;
  return (
    <AppPage title={t("trTitle")} back="/shop/orders" sub={o.order_no}>
      {d.live && <WayMap d={{ ...d, live: d.live }} />}
      <div><h2 className="ap-title" data-testid="track-title">{title}</h2><p className="ap-detail">{digits(t("nProducts", { n: o.lines.length }), lang)}, {money(o.total, lang)} · {t(o.own ? "shFromApp" : "bySalesman")}</p>{!!o.delivered_total && !!o.pending_qty && <p className="ap-name" data-testid="order-left">{digits(t("odLeft", { n: o.pending_qty, amount: money(o.pending_total_value ?? 0, lang) }), lang)}</p>}{reason && <p className="ap-text mt-2">{reason}</p>}</div>
      {d.salesman ? <PhotoRow testId="track-man" name={d.salesman.name} fact={o.dealer} lead={<PersonRing name={d.salesman.name} done={1} all={1} />} right={d.salesman.phone && <a className="ap-round bg-[var(--c-soft)]" href={`tel:${d.salesman.phone}`} aria-label={t("call")}><Glyph name="phone" /></a>} />
        : o.dealer && <PhotoRow name={o.dealer} fact={t("roleDealer")} photo={{ name: o.dealer }} right={o.dealer_phone && <a className="ap-round bg-[var(--c-soft)]" href={`tel:${o.dealer_phone}`} aria-label={t("call")}><Glyph name="phone" /></a>} />}
      <ol className="ap-steps" data-testid="track-steps">{steps(d).map((s) => <li key={s.key} data-state={s.state}><i>{s.state === "done" ? <Glyph name="check" size={14} /> : s.key === "way" && s.state === "now" ? <Glyph name="truck" size={16} /> : null}</i><span className="min-w-0 flex-1">{t(`tr_${s.key}`)}</span>{s.at && <time className="ap-detail">{when(s.at)}</time>}</li>)}</ol>
      <section><h2 className="ap-heading">{t("trGoods")}</h2><ul>{o.lines.map((l) => <li key={l.product_id} className="flex min-h-10 flex-wrap justify-between gap-2 py-1"><span className="min-w-0 break-words">{l.name}</span>
        <span className="text-ink-2">{l.delivered_qty == null ? say("qtyPieces", { n: l.qty }) : say("qtyGot", { got: l.delivered_qty, ordered: l.qty })} · {t("reviewLine", { qty: digits(String(l.qty), lang), price: money(l.unit_price, lang) })} = {money(Math.round(l.qty * l.unit_price * 100) / 100, lang)}</span></li>)}</ul></section>
      {o.rest_open && <p className="ap-text">{t("restComes", { day })}</p>}
      <div><MenuRow icon="undo" label={t("again")} href={`/shop/buy?again=${o.id}`} />{o.lines.some((l) => l.delivered_qty) && <MenuRow icon="receipt" label={t("invoices")} href={`/shop/invoice?order=${o.id}`} />}</div>
      {o.events.length > 0 && <Details summary={t("appHistory")}><ol className="space-y-2" data-testid="order-history">{o.events.map((e, i) => <li key={i}><span className="font-medium text-ink">{orderEventKey(e.status) ? t(orderEventKey(e.status)!) : e.status}</span> <time className="text-ink-2">{digits(stamp(e.ts, lang), lang)}</time>{e.reason && <p className="break-words text-ink-2">{e.reason}</p>}</li>)}</ol></Details>}
      {o.status === "requested" && <CancelOrder o={o} onDone={reload} />}
    </AppPage>
  );
}
export default function TrackPage() {
  return <Suspense fallback={<Loading />}><Follow /></Suspense>;
}
