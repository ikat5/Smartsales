"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { toast } from "sonner";
import { Reasons } from "@/components/Reasons";
import { ReturnRow } from "@/components/ReturnRow";
import { AppPage } from "@/components/app/AppPage";
import { Glyph } from "@/components/app/Glyph";
import { PlaceMap } from "@/components/app/MapSheet";
import { Btn, Foot, MovedTag, PhotoRow, SheetPhoto } from "@/components/app/patterns";
import { Empty, ErrorBox, Loading, Notice } from "@/components/ui";
import { api } from "@/lib/api";
import { orderStatusKey } from "@/lib/delivery";
import { translate, useLang } from "@/lib/i18n";
import { dhakaToday, readableDay } from "@/lib/inbox";
import type { GeoProblem } from "@/lib/location";
import { digits, money, toDeliver, type Plan } from "@/lib/order";
import type { Return } from "@/lib/dealerOps";
import { QUEUED, isOffline, send } from "@/lib/outbox";
import { inPhoneApp } from "@/lib/phoneApp";
import { photoForm, shrinkPhoto } from "@/lib/photo";
import type { RouteMap } from "@/lib/routeMap";
import { isDone, stopsOf, visitStop } from "@/lib/srDay";
import { ORDERS_MS, useApi, useRefresh } from "@/lib/useApi";
import { getPosition, useLivePosition } from "@/lib/useLocation";
import { distanceText, metres } from "@/lib/wayTo";
import { proofOf } from "@/lib/visitProof";
import type { SrToday } from "../../DayState";
import { LoadFailed } from "../../LoadFailed";

const NEAR_M = 100; // only what the page says; the server judges with the dealer's own number

/** At the shop: is the salesman there, what is there to do, start the visit. */
function Visit() {
  const { t, lang } = useLang();
  const router = useRouter();
  const id = Number(useSearchParams().get("shop"));
  const plan = useApi<Plan>("/field/sr/routes");
  const mode = useApi<RouteMap>("/field/sr/route-map");
  const tap = !!mode.data?.demo && !inPhoneApp(); // click mode: the shop is the position, so the manager's map moves too
  const today = useApi<SrToday>("/field/sr/today"), back = useApi<Return[]>(id ? `/field/sr/shops/${id}/returns` : null); // an error there must not stop a visit
  const offline = !!today.copyOf || !!plan.copyOf || (typeof navigator !== "undefined" && navigator.onLine === false);
  const stop = tap ? null : visitStop(today.data, offline); // click mode starts the work by itself
  useRefresh(ORDERS_MS, plan.reload, today.reload);
  const ready = !!(today.data || today.error) && !!(mode.data || mode.error); // a tap before this is known would take the wrong way
  const live = useLivePosition();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const s = stopsOf(plan.data).find((x) => x.id === id);
  const lon = live?.lon, lat = live?.lat;
  const me = useMemo(() => (lon == null || lat == null ? null : { lon, lat }), [lon, lat]);

  if (plan.error) return <LoadFailed error={`${t("shopsError")} ${plan.error}`} onRetry={plan.reload} />;
  if (!plan.data) return <Loading what={t("shops")} />;
  if (!s) return <AppPage title={t("shops")} back="/sr/shops"><Empty title={t("todayEmpty")} /></AppPage>;
  const open = s.status === "open" ? s.visit_id : null, name = s.name ?? s.owner_name ?? "";
  const place = s.lon != null && s.lat != null ? { lon: s.lon, lat: s.lat } : null;
  const away = place && me ? metres(me, place) : null, near = tap || (away !== null && away <= NEAR_M + (live?.accuracy ?? 0));

  async function start() {
    setBusy(true);
    setProblem(null);
    try {
      // an open visit goes on where it stopped; a new one starts the clock here, with the salesman's position
      const visit = open ?? (tap ? (await api<{ visit_id: number }>("/field/sr/demo/step", { method: "POST", json: { shop_id: id } })).visit_id
        : (await api<{ id: number }>("/field/sr/visits", { method: "POST", json: { shop_id: id, ...proofOf(await getPosition()) } })).id);
      router.push(`/sr/shops/order?visit=${visit}&shop=${id}`);
    } catch (e) {
      if (isOffline(e) && !tap) { // no internet: the phone keeps the time and the place, and sends the whole visit at the end
        const p = await getPosition().catch((x: GeoProblem) => { setProblem(translate(lang, x)); return null; });
        if (p) return router.push(`/sr/shops/order?shop=${id}&visit=${open ?? 0}&start=${Date.now()}&lon=${p.lon}&lat=${p.lat}&acc=${Math.round(p.accuracy ?? 0)}`);
        return setBusy(false);
      }
      setProblem(typeof e === "string" ? translate(lang, e as GeoProblem) : (e as Error).message);
      setBusy(false);
    }
  }
  /** The goods the shop gives back go into the salesman's hands; the dealer checks them later. */
  async function take(r: Return) {
    setBusy(true);
    setProblem(null);
    try {
      const sent = await send(`/field/sr/returns/${r.id}/collect`, {}, { label: `${t("rtTakeTitle")}: ${r.product}`, shop: id });
      toast.success(t(sent === QUEUED ? "offSaved" : "rtMine"));
      back.reload();
    } catch (e) { setProblem((e as Error).message); }
    setBusy(false);
  }
  async function picture(f: File | undefined) {
    if (!f) return;
    try {
      await api(`/pictures/shops/${id}`, { method: "PUT", body: photoForm("photo", [await shrinkPhoto(f)]) });
      toast.success(t("shopPhotoSaved"));
      plan.reload();
    } catch (e) { setProblem((e as Error).message); }
  }

  return (
    <SheetPhoto path={s.picture} back="/sr/shops">
      <div className="space-y-5">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1"><MovedTag days={s.missed_days ?? 0} /><h1 className="ap-title break-words">{name}</h1><p className="ap-detail break-words">{[s.owner_name !== name && s.owner_name, s.address].filter(Boolean).join(", ")}</p></div>
          {s.phone && <a href={`tel:${s.phone}`} aria-label={t("call")} className="ap-round bg-[var(--c-soft)] text-[var(--c-text,var(--c))]"><Glyph name="phone" /></a>}
        </div>
        {place ? <PlaceMap place={place} me={me} label={name} /> : <p className="ap-detail">{t("noPin")}</p>}
        {place && (tap || away !== null ? (
          <div className="flex items-start gap-4" role="status" data-testid="at-shop">
            <span className="ap-dot" data-tone={near ? "done" : "moved"}><Glyph name={near ? "check" : "warn"} size={16} /></span>
            <div><p className="ap-name">{near ? t("atShop") : t("notAtShop", { d: distanceText((away ?? 0) / 1000, t, lang) })}</p>
              {!tap && <p className="ap-detail">{near ? digits(t("atShopText", { d: distanceText(away! / 1000, t, lang), a: String(Math.round(live?.accuracy ?? 0)) }), lang) : t("notAtShopText")}</p>}</div>
          </div>
        ) : <p className="ap-detail" role="status">{t("findingYou")}</p>)}
        {stop && <Notice kind="warn"><span data-testid="start-first">{t(stop === "start" ? "startFirst" : "startFirstAgain")}</span></Notice>}
        <div>
          {(s.orders ?? []).map((o) => {
            const row = { name: <>{o.order_no} · {money(toDeliver(o), lang)}</>, fact: <>{t(orderStatusKey(o.status))} · {digits(readableDay(o.delivery_day, dhakaToday(), lang) || o.delivery_day, lang)}</>, lead: <span className="ap-quick"><Glyph name="truck" /></span> };
            return o.status === "requested" || stop === "start" ? <PhotoRow key={o.id} {...row} testId="open-order" /> : <PhotoRow key={o.id} {...row} href={`/sr/deliver?order=${o.id}`} testId="open-order" right={<span className="ap-link">{t("deliverNow")}</span>} />;
          })}
          <PhotoRow href={stop === "start" ? undefined : `/sr/collect?shop=${id}`} testId="pay-open" lead={<span className="ap-quick"><Glyph name="cash" /></span>} name={(s.owed ?? 0) > 0 ? t("owesAmount", { amount: money(s.owed ?? 0, lang) }) : t("payOpen")} right={(s.owed ?? 0) > 0 && stop !== "start" ? <span className="ap-link">{t("takeMoney")}</span> : undefined} />
        </div>
        {!!back.data?.length && <section data-testid="returns-to-take"><h2 className="ap-heading">{t("rtTakeTitle")}</h2><ul>{back.data.map((r) => <li key={r.id} className="space-y-2 py-2"><ReturnRow r={r} />
          {stop !== "start" && <Btn kind="soft" onClick={() => take(r)} disabled={busy} testId={`take-${r.id}`}>{t("rtTake")}</Btn>}</li>)}</ul></section>}
        <Reasons reasons={s.reasons ?? []} owed={0} promised={null} lang={lang} />
        {!s.picture && <label className="ap-row cursor-pointer"><Glyph name="shop" />{t("shopPhoto")}<input type="file" accept="image/*" capture="environment" className="sr-only" data-testid="shop-photo" onChange={(e) => void picture(e.target.files?.[0])} /></label>}
        {problem && <ErrorBox error={problem} />}
      </div>
      <Foot>{stop ? <Btn big href="/sr/shops" icon="go" testId="go-start">{t(stop === "start" ? "startWork" : "startAgain")}</Btn> : <Btn big onClick={start} loading={busy} disabled={!ready} testId="start-visit">{busy ? t("startingVisit") : open ? t("continueVisit") : isDone(s) ? t("visitAgain") : t("startVisit")}</Btn>}</Foot>
    </SheetPhoto>
  );
}

export default function VisitPage() {
  return <Suspense fallback={<Loading />}><Visit /></Suspense>;
}
