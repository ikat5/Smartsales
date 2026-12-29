"use client";
import type { Map as MLMap } from "maplibre-gl";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { drawDay, hereAt, hereLayers, walkedColor } from "@/components/dayLayers";
import { AppPage } from "@/components/app/AppPage";
import { Glyph } from "@/components/app/Glyph";
import { MenuRow } from "@/components/app/MeParts";
import { Btn, PersonRing, PhotoRow, StopDot } from "@/components/app/patterns";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from "@/components/kit/drawer";
import { EmergencyView } from "@/components/Emergency";
import { SetOffice } from "@/components/app/SetOffice";
import { MapLegend } from "@/components/kit/map-legend";
import { StatusPill } from "@/components/kit/status-pill";
import { MapView, fitTo, nameLayer, setLayer } from "@/components/MapView";
import { TagBadge } from "@/components/Tag";
import { Button, Details, Empty, ErrorBox, Field, Loading, Notice, inputCls } from "@/components/ui";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import type { Emergency, EmergencyDetail, EmergencyList } from "@/lib/emergency";
import { dhakaToday, readableDay } from "@/lib/inbox";
import { LIVE_STATE, livePoints, stopPoints, minutesSince, type Live, type LiveDay, type LiveMan, whatsApp } from "@/lib/live";
import { mapChrome } from "@/lib/mapTheme";
import { startPoint } from "@/lib/routeMap";
import { ringTone } from "@/lib/appLook";
import { digits, money } from "@/lib/order";
import { fc, markFor } from "@/lib/supply";
import { useTheme } from "@/lib/theme";
import { hhmm } from "@/lib/tracking";
import { useApi } from "@/lib/useApi";

const EVERY_MS = 20_000;
const WHAT = ["phone", "network", "other"] as const;

/** The dealer heard why there is no contact. */
function Incident({ man }: { man: LiveMan }) {
  const { t } = useLang();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function save(what: (typeof WHAT)[number]) {
    if (what === "other" && !note.trim()) return setProblem(t("probNeed"));
    setBusy(true);
    setProblem(null);
    try {
      await api(`/trade/dealer/live/${man.id}/incident`, { method: "POST", json: { what, note } });
      setNote("");
      toast.success(t("liveNoted"));
    } catch (e) { setProblem((e as Error).message); }
    setBusy(false);
  }
  return (
    <div className="space-y-2" data-testid="incident">
      <p className="font-semibold text-ink">{t("liveWhy")}</p>
      <Field label={t("returnNote")}><input className={inputCls} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} data-testid="incident-note" /></Field>
      <div className="flex flex-wrap gap-2">{WHAT.map((w) => <Button key={w} kind="secondary" size="lg" disabled={busy} onClick={() => save(w)} testId={`incident-${w}`}>{t(`live_${w}`)}</Button>)}</div>
      {problem && <ErrorBox error={problem} />}
    </div>
  );
}

/** What happened, and everything the dealer can do about it: call, help, pause, give the shops to another salesman, close. */
function EmergencyBox({ id, type, open }: { id: number; type: Emergency["type"]; open: boolean }) {
  const { t, lang } = useLang();
  const { data, error, reload } = useApi<EmergencyDetail>(`/trade/emergencies/${id}`);
  const body = error ? <ErrorBox error={error} onRetry={reload} /> : !data ? <Loading what={t("lvEmergency")} /> : <EmergencyView e={data} lang={lang} onDone={reload} />;
  if (!open) return <Details summary={`${t("lvEmergency")}: ${t(`emt_${type}`)}`}>{body}</Details>;
  return <section className="ap-need" data-testid="route-emergency"><h2 className="ap-heading">{t("lvEmergency")}: {t(`emt_${type}`)}</h2>{body}</section>;
}

function Team() {
  const { t, lang } = useLang();
  const params = useSearchParams();
  const live = useApi<Live>("/trade/dealer/live");
  const [chosen, setChosen] = useState<number | null>(() => Number(params.get("man")) || null);
  const [dayOpen, setDayOpen] = useState(false);
  const urgent = useApi<EmergencyList>("/trade/emergencies"), askedEm = Number(params.get("emergency")) || 0, emOf = urgent.data?.rows.find((e) => e.id === askedEm)?.salesman_id;
  useEffect(() => { if (emOf) setChosen(emOf); }, [emOf]); // an old link names the emergency, not the salesman
  const day = useApi<LiveDay>(chosen ? `/trade/dealer/live/${chosen}` : null);
  const [map, setMap] = useState<MLMap | null>(null);
  const theme = useTheme(), mark = markFor(theme), chrome = useMemo(() => mapChrome(theme), [theme]);
  const walked = walkedColor(theme === "dark", mark.live);
  const more = live.reload, moreDay = day.reload, moreEm = urgent.reload;
  useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === "visible") { more(); moreDay(); moreEm(); } }, EVERY_MS);
    return () => clearInterval(id);
  }, [more, moreDay, moreEm]);

  const men = live.data?.salesmen, office = live.data?.office, d = day.data, fitted = useRef("");
  useEffect(() => {
    if (!map || !men) return;
    drawDay(map, chosen && d ? d.map : { demo: false, market: null, shops: [], path: [] }, { mark, chrome, walked });
    setLayer(map, "live-stops", chosen ? fc([]) : stopPoints(men), [{ id: "live-stops-c", type: "circle", paint: { "circle-radius": 6, "circle-color": ["case", ["==", ["get", "done"], 1], mark.visited, mark.pending], "circle-stroke-color": chrome.markerStroke, "circle-stroke-width": 1.5 } }]);
    setLayer(map, "live-men", chosen ? fc([]) : livePoints(men), [
      { id: "live-men-c", type: "circle", paint: { "circle-radius": 15, "circle-color": ["case", ["==", ["get", "old"], 1], mark.other, walked], "circle-stroke-color": chrome.markerStroke, "circle-stroke-width": 3 } },
      nameLayer("live-men-t", 1.3),
    ]);
    setLayer(map, "live-office", chosen ? fc([]) : startPoint(office ? { ...office, fence: null } : null), [{ id: "live-office-c", type: "circle", paint: { "circle-radius": 9, "circle-color": mark.depot, "circle-stroke-color": chrome.markerStroke, "circle-stroke-width": 2 } }, nameLayer("live-office-t", 1.3)]);
    const m = chosen && d ? d.salesman : null, place = m?.lon != null && m.lat != null ? { lon: m.lon, lat: m.lat } : null;
    setLayer(map, "live-here", hereAt(place, m?.state === "online" ? m.heading : null), hereLayers("live-here", m?.state === "online" ? walked : mark.other, chrome.markerStroke));
    const view = `${chosen ?? "all"} ${chosen ? !!d : ""}`;
    if (fitted.current === view || (chosen && !d)) return; // once per choice: later updates must not move the map under the dealer's hand
    fitted.current = view;
    fitTo(map, chosen && d ? [...d.map.shops.map((s) => [s.lon, s.lat] as [number, number]), ...(place ? [[place.lon, place.lat] as [number, number]] : [])]
      : [...men.filter((x) => x.lon != null && x.lat != null).map((x) => [x.lon!, x.lat!] as [number, number]), ...(office ? [[office.lon, office.lat] as [number, number]] : [])], 60, 15);
  }, [map, men, office, d, chosen, mark, chrome, walked]);
  const open = useRef<(id: number) => void>(() => {});
  open.current = (id) => setChosen(id);

  if (live.error && !live.data) return <AppPage title={t("liveTitle")}><ErrorBox error={live.error} onRetry={live.reload} /></AppPage>;
  if (!live.data || !men) return <AppPage title={t("liveTitle")} ready={false}><Loading what={t("liveTitle")} /></AppPage>;
  if (!men.length) return <AppPage title={t("liveTitle")}><Empty title={t("liveNobody")} /></AppPage>;
  const n = (k: Parameters<typeof t>[0], v: Record<string, string | number>) => digits(t(k, v), lang);
  const at = live.data.at, man = men.find((m) => m.id === chosen) ?? null, working = men.filter((m) => m.state === "online" || m.state === "no_contact").length;
  const openEm = (urgent.data?.rows ?? []).filter((e) => e.status !== "resolved"), facts = new Map(d?.salesman.stops?.map((s) => [s.id, s])), day2 = (x: string) => digits(readableDay(x, dhakaToday(), lang) || x, lang);
  const state = (m: LiveMan) => <StatusPill status={LIVE_STATE[m.state].status} label={t(LIVE_STATE[m.state].label)} testId="live-state" />;
  const doing = (m: LiveMan) => (m.next_shop && (m.state === "online" || m.state === "no_contact") ? t("goingTo", { shop: m.next_shop }) : m.market ?? "");
  const stats: [string, string][] = man ? [[n("nOfN", { n: man.done, all: man.shops }), t("shopsWord")], ...(man.sold === undefined ? [] : [[money(man.sold, lang), t("lvOrders")] as [string, string]]), ...(man.collected === undefined ? [] : [[money(man.collected, lang), t("collectedWord")] as [string, string]]), ...(man.day ? [[digits(String(man.day.orders), lang), t("lvOrders")], [money(man.day.delivered_amount, lang), t("lvDelivered")], [digits(String(man.day.returns), lang), t("lvReturns")]] as [string, string][] : [])] : [];
  return (
    <div data-ready="1" className="lg:mx-auto lg:max-w-[760px]">
      <div className="ap-map relative">
        <MapView onReady={(m) => { setMap(m); m.on("click", "live-men-c", (e) => open.current(Number(e.features?.[0]?.properties.id))); }} className="h-[50dvh] min-h-[320px]" label={t("liveTitle")} />
        <div className="ap-top"><div className="ap-float flex min-h-14 items-center gap-1 px-2">
          {man ? <button type="button" className="ap-round" aria-label={t("liveAll")} onClick={() => setChosen(null)} data-testid="live-all"><Glyph name="back" /></button> : <span className="w-3" />}
          <h1 className="ap-name min-w-0 flex-1 truncate">{n("teamWorking", { n: working, all: men.length })}</h1>
        </div></div>
      </div>
      <div className="ap-sheet"><div className="ap-screen !px-0 !pt-0 space-y-4" style={{ paddingBottom: "calc(24px + var(--menu, 64px))" }}>
        {live.error && <ErrorBox error={live.error} onRetry={live.reload} />}
        {day.error && <ErrorBox error={day.error} onRetry={day.reload} />}
        {!man && office === null && <SetOffice />}
        {!man && openEm.length > 0 && <section data-testid="team-emergencies"><h2 className="ap-heading">{t("lvEmergency")}</h2><ul>{openEm.map((e) => <li key={e.id}><PhotoRow testId="emergency-row" onClick={() => setChosen(e.salesman_id)} name={e.salesman} lead={<span className="text-problem-700"><Glyph name="warn" /></span>} fact={`${t(`emt_${e.type}`)} · ${digits(hhmm(e.reported_at), lang)}`} right={<Glyph name="right" size={18} />} /></li>)}</ul></section>}
        {!man ? <ul>{men.map((m) => (
          <li key={m.id} data-testid="live-man"><PhotoRow testId="live-open" name={m.name} onClick={() => setChosen(m.id)} lead={<PersonRing name={m.name} done={m.done} all={m.shops} tone={m.market ? ringTone(m.done, m.shops, m.state === "no_contact", m.state !== "not_started") : undefined} />}
            fact={[m.shops > 0 && n("dayOf", { done: m.done, n: m.shops }), m.day?.leave && m.state !== "online" ? t("lvLeave") : null, m.state === "online" && m.next_shop && t("goingTo", { shop: m.next_shop }), !!m.day && m.day.orders + m.day.deliveries > 0 && n("lvWorked", { o: m.day.orders, d: m.day.deliveries }), m.state === "no_contact" && (m.seen_at ? n("lvSync", { time: hhmm(m.seen_at) }) : t("lvNoSync"))].filter(Boolean).join(", ") || undefined} right={state(m)} /></li>))}</ul> : (
          <div data-testid="live-one" className="space-y-4">
            <PhotoRow name={<span className="ap-heading">{man.name}</span>} fact={doing(man)} lead={<PersonRing name={man.name} done={man.done} all={man.shops} />} right={state(man)} />
            {d?.emergencies?.map((e) => <EmergencyBox key={e.id} id={e.id} type={e.type} open={e.status !== "resolved"} />)}
            {man.phone && <div className="grid grid-cols-3 gap-2" data-testid="live-talk">{([["call", t("liveCall"), `tel:${man.phone}`], ["phone", "WhatsApp", whatsApp(man.phone)], ["mobile", t("sendSms"), `sms:${man.phone}`]] as const).map(([icon, label, href]) => <a key={href} href={href} target={href.startsWith("https") ? "_blank" : undefined} rel="noreferrer" className="ap-tile"><span className="ap-tile-icon" data-tone="navy"><Glyph name={icon} size={26} /></span><span>{label}</span></a>)}</div>}
            {man.lon == null && man.state !== "finished" && <Notice>{t(man.state === "off" ? "liveNoRoute" : man.state === "not_started" ? "liveWaitsStart" : "liveNoPlace", { name: man.name })}</Notice>}
            {man.shops > 0 && <dl className="ap-stats">{stats.map(([value, label]) => <div key={label} className="flex flex-col-reverse justify-end"><dt className="ap-detail">{label}</dt><dd className="ap-heading break-words">{value}</dd></div>)}</dl>}
            {!!man.doubtful && <PhotoRow href="/dealer/visits" testId="live-doubtful" lead={<span className="text-watch-700"><Glyph name="warn" /></span>} name={n(man.doubtful === 1 ? "visitCheck" : "visitsCheck", { n: man.doubtful })} right={<Glyph name="right" size={18} />} />}
            {man.last_at && man.state !== "online" && <p className="ap-text" data-testid="old-place">{n("lvOld", { time: hhmm(man.last_at) })}</p>}
            {man.state === "no_contact" && <Notice kind="warn">{man.seen_at ? n("liveSilent", { m: minutesSince(man.seen_at, at) }) : t("liveNever")}</Notice>}
            {!!man.waiting && <p className="ap-text">{n("liveWaiting", { n: man.waiting })}</p>}
            {!!man.refused && <p className="ap-text">{n("liveRefused", { n: man.refused })}</p>}
            {man.market && <Btn onClick={() => setDayOpen(true)} disabled={!d} testId="live-day">{t("seeDay")}</Btn>}
            {!!d?.goods?.length && <Details summary={t("lvGoods")}><ul className="space-y-2" data-testid="live-goods">{d.goods.map((g) => <li key={g.product_id}><b className="ap-name">{g.name}</b><span className="ap-detail block">{digits(t("lvGoodsLine", { got: g.normal + g.extra, gone: g.delivered, left: g.remaining, amount: money(g.remaining_amount ?? 0, lang) }), lang)}</span></li>)}</ul></Details>}
            <Details summary={t("tdMore")}><div className="space-y-3">
              {man.checked_in_at && <p className="ap-detail">{n("attFrom", { time: hhmm(man.checked_in_at) })}{man.ended_at && `, ${n("attTo", { time: hhmm(man.ended_at) })}`}</p>}
              {man.seen_at && <p className="ap-detail">{n("liveSeen", { time: hhmm(man.seen_at), m: minutesSince(man.seen_at, at) })}</p>}
              {man.last_at && <p className="ap-detail">{n("livePlace", { time: hhmm(man.last_at), m: Math.round(man.accuracy ?? 0) })} {man.source_tag && man.source_tag !== "real" && <TagBadge tag={man.source_tag} />}</p>}
            </div></Details>
            <MenuRow icon="timer" label={t("attTitle")} href="/dealer/attendance" />
            {man.state === "no_contact" && <><Incident man={man} /><MenuRow icon="team" label={t("liveHandOver")} href="/dealer/plan" /><MenuRow icon="box" label={t("liveStock")} href="/dealer/stock" /><p className="ap-detail">{t("liveStockHelp")}</p></>}
          </div>)}
        <MapLegend title={t("mapKey")} items={[{ color: mark.depot, label: t("officeTitle") }, { color: walked, label: t("liveKeyNow") }, { color: mark.other, label: t("liveKeyOld") }, ...(!chosen ? [{ color: mark.visited, label: t("keyVisited") }, { color: mark.pending, label: t("keyPending") }] : []), ...(chosen ? [{ color: mark.visited, label: t("keyVisited") }, { color: mark.depot, label: t("keyNoOrder") }, { color: mark.pending, label: t("keyPending") }, { color: mark.dealer, label: t("keyNext") }, { color: walked, label: t("keyWalked") }, { color: mark.chain, label: t("keyPlan"), dashed: true }] : [])]} />
      </div></div>
      <Drawer open={dayOpen && !!d} onOpenChange={setDayOpen} showSwipeHandle>
        <DrawerContent lang={lang}><DrawerHeader><DrawerTitle className="ap-heading">{man && t("dayOfMan", { name: man.name })}</DrawerTitle></DrawerHeader>
          <ol className="min-h-0 overflow-y-auto px-5 pb-6" data-testid="live-stops">{d?.map.shops.map((s, i) => { const x = facts.get(s.id); return <li key={s.id} className="ap-row"><StopDot n={i + 1} state={s.visited ? "done" : s.moved_from ? "moved" : "left"} /><Link href={`/dealer/account?shop=${s.id}`} className="min-w-0 flex-1 break-words py-1">{s.name}<span className="ap-detail block">{[s.visited ? (s.visited_at ? digits(hhmm(s.visited_at), lang) : t("lvStop_done")) : t("lvStop_left"), !!x?.owed && t("lvPay", { amount: money(x.owed, lang) }), !!x?.pending_qty && n("lvBring", { n: x.pending_qty }), x?.next_delivery && n("lvNext", { day: day2(x.next_delivery) }), x?.promised_day && t("paysOn", { day: day2(x.promised_day) }), x?.last_payment && n("lvLastPay", { day: day2(x.last_payment) })].filter(Boolean).join(" · ")}</span></Link></li>; })}</ol>
        </DrawerContent>
      </Drawer>
    </div>
  );
}

/** Where the own salesmen are during work, on the whole map; a tap opens one of them. */
export default function DealerLivePage() {
  return <Suspense><Team /></Suspense>;
}
