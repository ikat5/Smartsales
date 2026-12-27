"use client";
import { useEffect, useState } from "react";
import { BarAction, BottomBar } from "@/components/kit/bottom-bar";
import { StatusPill } from "@/components/kit/status-pill";
import { PingStatus } from "@/components/PingStatus";
import { SrRouteMap } from "@/components/SrRouteMap";
import { Button, Card, Empty, ErrorBox, LinkButton, Loading, Notice, Page } from "@/components/ui";
import { api } from "@/lib/api";
import { checkInMessage, isCheckedIn, type CheckInReply } from "@/lib/checkin";
import { translate, useLang } from "@/lib/i18n";
import type { GeoProblem } from "@/lib/location";
import { digits } from "@/lib/order";
import { inPhoneApp } from "@/lib/phoneApp";
import type { RouteMap } from "@/lib/routeMap";
import { useApi } from "@/lib/useApi";
import { getPosition } from "@/lib/useLocation";
import { Interrupted } from "./Interrupted";
import { LoadFailed } from "./LoadFailed";
import { Problem } from "./Problem";

type Today = {
  name: string | null;
  market: string | null;
  attendance: { status: "on_time" | "late"; checked_in_at: string; distance_m: number } | null;
  ended_at?: string | null;
};

export default function SrPage() {
  const { t, lang } = useLang();
  const today = useApi<Today>("/field/sr/today");
  const route = useApi<RouteMap>("/field/sr/route-map");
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
  const d = today.data;
  const at = d.attendance;
  // Bangladesh time, whatever the phone's zone; Bengali digits are static text (DESIGN.md 3.1)
  const time = at ? digits(new Date(at.checked_in_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka" }), lang) : "";
  return (
    <Page title={d.name ? `${t("today")}: ${d.name}` : t("today")} icon="route">
      {!d.market ? (
        <Empty title={t("todayEmpty")}>{t("todayEmptyText")}</Empty>
      ) : (
        <>
          {reply && <Notice kind={reply.result === "too_far" || reply.status === "late" ? "warn" : "info"}>{digits(checkInMessage(reply, lang), lang)}</Notice>}
          {problem && <ErrorBox error={problem} />}
          {working && route.data && <Interrupted route={route.data} />}
          {route.error ? <ErrorBox error={route.error} onRetry={route.reload} /> : route.data && <SrRouteMap d={{ ...route.data, demo }} working={working} reload={route.reload} onMoved={today.reload} />}
          <Card>
            <h2 className="font-display text-xl font-semibold text-ink">{t("todayMarket", { market: d.market })}</h2>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
              <StatusPill
                status={at && at.status === "on_time" ? "good" : "watch"}
                label={at ? t(at.status === "late" ? "checkedInLate" : "checkedInOnTime") : t("notCheckedIn")}
                testId="check-in-state"
              />
              {at && <time className="font-mono tabular-nums text-ink-2" data-testid="check-in-time">{time}</time>}
              {at && d.ended_at ? <StatusPill status="good" label={t("workEnded")} testId="work-ended" /> : at && route.data && !demo && !phoneApp && <PingStatus />}
            </div>
            <p className="mt-3">{at ? t("nextShops") : t(phoneApp ? "nextStartWork" : "nextCheckIn", { market: d.market })}</p>
          </Card>
          <Problem />
          <LinkButton href="/sr/month" kind="secondary" size="lg">{t("moTitle")}</LinkButton>
          {(at || (route.data && !demo && !phoneApp)) && <BottomBar>
            <BarAction>
              {at ? (
                <LinkButton href="/sr/shops" size="lg">{t("goShops")}</LinkButton>
              ) : (
                <Button size="lg" onClick={checkIn} loading={busy} testId="check-in">{busy ? t("checkingIn") : reply ? t("retry") : t("checkIn")}</Button>
              )}
            </BarAction>
          </BottomBar>}
        </>
      )}
    </Page>
  );
}
