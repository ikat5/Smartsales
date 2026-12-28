"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { PingStatus } from "@/components/PingStatus";
import { SrRouteMap, type Goal } from "@/components/SrRouteMap";
import { useOutbox } from "@/components/Outbox";
import { Glyph } from "@/components/app/Glyph";
import { Btn, MovedTag, Photo } from "@/components/app/patterns";
import { Empty, ErrorBox, Loading, Notice, Page } from "@/components/ui";
import { api } from "@/lib/api";
import { longDay } from "@/lib/appLook";
import { checkInMessage, isCheckedIn, type CheckInReply } from "@/lib/checkin";
import { translate, useLang } from "@/lib/i18n";
import { dhakaToday } from "@/lib/inbox";
import type { GeoProblem } from "@/lib/location";
import { digits, money, type Plan } from "@/lib/order";
import { inPhoneApp } from "@/lib/phoneApp";
import { progress, type RouteMap } from "@/lib/routeMap";
import { readyOrders, stopsOf } from "@/lib/srDay";
import { initials } from "@/lib/supply";
import { useApi } from "@/lib/useApi";
import { getPosition } from "@/lib/useLocation";
import type { SrToday } from "./DayState";
import { EmergencyLine } from "./EmergencyLine";
import { Interrupted } from "./Interrupted";
import { LoadFailed } from "./LoadFailed";

/** The map and one next step: check in, go to the next shop, or finish the day. */
export default function SrPage() {
  const { t, lang } = useLang();
  const today = useApi<SrToday>("/field/sr/today");
  const route = useApi<RouteMap>("/field/sr/route-map");
  const plan = useApi<Plan>("/field/sr/routes");
  const waiting = useOutbox().length;
  const phoneApp = inPhoneApp(); // the Android app checks in and sends the position itself
  const demo = !!route.data?.demo && !phoneApp; // the clicks give the position, so the GPS must not
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState<CheckInReply | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const refresh = route.reload, working = !!today.data?.attendance && !today.data.ended_at;
  useEffect(() => { // the line on the map grows while the salesman works
    if (!working) return;
    const id = setInterval(() => document.visibilityState === "visible" && refresh(), 30_000);
    return () => clearInterval(id);
  }, [working, refresh]);

  async function checkIn() {
    setBusy(true);
    setProblem(null);
    try {
      const r = await api<CheckInReply>("/field/sr/check-in", { method: "POST", json: await getPosition() });
      setReply(r);
      if (isCheckedIn(r)) today.reload();
    } catch (e) {
      // getPosition rejects with the name of a text; the server's own messages (409) are already readable
      setProblem(typeof e === "string" ? translate(lang, e as GeoProblem) : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (today.error) return <LoadFailed error={`${t("loadError")} ${today.error}`} onRetry={today.reload} />;
  if (!today.data) return <Loading what={t("today")} />;
  const d = today.data, at = d.attendance;
  if (!d.market) return <Page title={d.name ? `${t("today")}: ${d.name}` : t("today")}><EmergencyLine /><Empty title={d.holiday ? t("holToday", { name: d.holiday }) : t("todayEmpty")}>{t(d.holiday ? "holText" : "todayEmptyText")}</Empty></Page>;
  if (route.error) return <LoadFailed error={route.error} onRetry={route.reload} />;
  if (!route.data) return <Loading what={t("myRoute")} />;
  const p = progress(route.data.shops);

  const top = (<div className="flex items-center gap-2">
    <Link href="/sr/me" className="ap-float min-w-0 flex-1 flex min-h-[56px] items-center gap-3 px-2 py-2 pr-4" data-testid="day-pill">
      <span className="ap-dot !h-10 !w-10 !rounded-full" data-tone="done">{initials(d.name ?? "") || <Glyph name="me" size={20} />}</span>
      <span className="min-w-0 flex-1"><h1 className="ap-name truncate">{p.n ? digits(t("dayOf", { done: p.done, n: p.n }), lang) : d.name ?? t("today")}</h1><span className="ap-detail block truncate">{digits(longDay(dhakaToday(), lang), lang)}</span></span>
      <span className={waiting ? "text-watch-700" : "text-good-700"}><Glyph name={waiting ? "mobile" : "cloudOk"} /></span>
    </Link>
    <Link href="/sr/emergency" className="ap-round ap-float" aria-label={t("emReport")} data-testid="report-emergency"><span className="text-watch-700"><Glyph name="warn" /></span></Link>
  </div>);

  const sheet = (goal: Goal | null) => {
    const stop = goal?.shop ? stopsOf(plan.data).find((s) => s.id === goal.shop!.id) : undefined;
    const orders = stop ? readyOrders(stop).length : 0, owed = stop?.owed ?? 0;
    const place = goal && (
      <div className="flex items-center gap-4" data-testid="way">
        <Photo name={goal.name} path={goal.shop?.picture} size={82} />
        <div className="min-w-0"><MovedTag days={goal.shop?.missed_days ?? 0} /><h2 className="ap-heading break-words">{goal.name}</h2><div className="ap-detail">{goal.way}</div></div>
      </div>
    );
    return (
      <div className="space-y-4">
        {reply && <Notice kind={reply.result === "too_far" || reply.status === "late" ? "warn" : "info"}><span data-testid="check-in-reply">{digits(checkInMessage(reply, lang), lang)}</span></Notice>}
        {problem && <ErrorBox error={problem} />}
        <EmergencyLine />
        {working && <Interrupted route={route.data!} />}
        {d.ended_at ? (
          <><div data-testid="work-ended"><h2 className="ap-heading">{t("workEnded")}</h2><p className="ap-detail">{t("allDoneText")}</p></div><Btn href="/sr/day-end" testId="finish-day">{t("finishDay")}</Btn></>
        ) : !at ? (
          <>{place}{!demo && (phoneApp ? <p className="ap-text">{t("nextStartWork", { market: d.market! })}</p> : <><p className="ap-detail">{t("nextCheckIn", { market: d.market! })}</p><Btn onClick={checkIn} loading={busy} testId="check-in">{busy ? t("checkingIn") : reply ? t("retry") : t("checkIn")}</Btn></>)}</>
        ) : goal?.shop ? (
          <>
            {place}
            {(orders > 0 || owed > 0) && (
              <div className="grid grid-cols-2 gap-3">
                {orders > 0 && <span className="flex items-center gap-3 text-ink"><Glyph name="truck" size={26} /><span><span className="ap-detail block">{t("jobsDeliver")}</span><b className="ap-name block">{digits(t("nOrders", { n: orders }), lang)}</b></span></span>}
                {owed > 0 && <span className="flex items-center gap-3 text-ink"><Glyph name="cash" size={26} /><span><span className="ap-detail block">{t("jobsCollect")}</span><b className="ap-name block">{money(owed, lang)}</b></span></span>}
              </div>
            )}
            <Btn icon="go" href={`/sr/shops/visit?shop=${goal.shop.id}`} testId="go-shop">{t("goShop")}</Btn>
          </>
        ) : p.n > 0 ? (
          <><div><h2 className="ap-heading">{t("allDone")}</h2><p className="ap-detail">{t("allDoneText")}</p></div><Btn href="/sr/day-end" testId="finish-day">{t("finishDay")}</Btn></>
        ) : place}
        {working && !demo && !phoneApp && <PingStatus />}
      </div>
    );
  };
  return <SrRouteMap d={{ ...route.data, demo }} working={working} reload={route.reload} onMoved={() => { today.reload(); plan.reload(); }} top={top} sheet={sheet} />;
}
