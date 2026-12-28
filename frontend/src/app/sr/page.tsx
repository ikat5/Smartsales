"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { NewsBell } from "@/components/NewsBell";
import { useOutbox } from "@/components/Outbox";
import { PingStatus } from "@/components/PingStatus";
import { Glyph } from "@/components/app/Glyph";
import { Ring, SyncLine } from "@/components/app/patterns";
import { Tiles, type Tile } from "@/components/app/Tiles";
import { WorkGraph } from "@/components/app/WorkGraph";
import { ErrorBox, Loading } from "@/components/ui";
import { clock12, longDay } from "@/lib/appLook";
import { useLang } from "@/lib/i18n";
import { dhakaToday } from "@/lib/inbox";
import { digits } from "@/lib/order";
import type { WorkDay } from "@/lib/pastDays";
import { inPhoneApp } from "@/lib/phoneApp";
import { progress, type RouteMap } from "@/lib/routeMap";
import { useApi } from "@/lib/useApi";
import type { SrToday } from "./DayState";
import { EmergencyLine } from "./EmergencyLine";
import { LoadFailed } from "./LoadFailed";

/** The first page after sign-in: the state of today, every function as a box, and the last days as a graph. */
export default function SrHomePage() {
  const { t, lang } = useLang();
  const router = useRouter();
  const today = useApi<SrToday>("/field/sr/today");
  const route = useApi<RouteMap>("/field/sr/route-map").data; // only for the count; the page works without it
  const past = useApi<{ days: WorkDay[] }>("/field/sr/history?days=7");
  const items = useOutbox();
  const [day, setDay] = useState<string | null>(null);
  useEffect(() => { // the app was cut off while working: the daily page shows where the day stopped
    const go = () => router.replace("/sr/shops?resumed=1");
    if (new URLSearchParams(window.location.search).get("resumed") === "1") go();
    window.addEventListener("ss_resumed", go);
    return () => window.removeEventListener("ss_resumed", go);
  }, [router]);

  if (today.error) return <LoadFailed error={`${t("loadError")} ${today.error}`} onRetry={today.reload} />;
  if (!today.data) return <Loading what={t("homeTab")} />;
  const d = today.data, at = d.attendance, p = progress(route?.shops ?? []), refused = items.filter((i) => i.error).length;
  const state = d.ended_at ? t("workEnded") : at ? t("workOn", { time: clock12(at.checked_in_at) }) : t("workNot");
  const tiles: Tile[] = [
    { href: "/sr/shops", icon: "route", label: t("dailyWork"), tone: "green" },
    { href: "/sr/new-order", icon: "receipt", label: t("shopOrder"), tone: "sun" },
    { href: "/sr/orders", icon: "truck", label: t("bringOrders"), tone: "navy" },
    { href: "/sr/history", icon: "calendar", label: t("pastWork"), tone: "green" },
    { href: "/sr/closing", icon: "box", label: t("goGoods"), tone: "navy" },
    { href: "/sr/verify", icon: "shop", label: t("meNewShops"), tone: "sun" },
    { href: "/sr/month", icon: "wallet", label: t("moTitle"), tone: "green" },
    { href: "/sr/emergency", icon: "warn", label: t("emTitle"), tone: "rose" },
    { href: "/sr/day-end", icon: "check", label: t("finishDay"), tone: "navy" },
    { href: "/sr/me", icon: "me", label: t("meSettings"), tone: "sun" },
  ];
  return (
    <div data-ready="1">
      <div className="ap-head">
        <div className="mx-auto max-w-[600px]">
          <div className="flex min-h-12 items-center justify-between gap-3"><h1 className="ap-title min-w-0 truncate">{d.name ?? t("homeTab")}</h1><NewsBell role="sr" /></div>
          <p className="ap-text opacity-85">{digits(longDay(dhakaToday(), lang), lang)}</p>
          <p className="ap-name" data-testid="work-state">{digits(state, lang)}</p>
        </div>
      </div>
      <div className="ap-sheet"><div className="ap-screen !px-0 !pt-0 space-y-6" style={{ paddingBottom: "calc(24px + var(--menu, 64px))" }}>
        <Link href="/sr/shops" className="ap-today" data-testid="today-card">
          {p.n > 0 ? <Ring done={p.done} all={p.n} size={58} track="var(--paper)">{digits(`${p.done}/${p.n}`, lang)}</Ring> : <Glyph name="route" size={34} />}
          <span className="min-w-0 flex-1"><b className="ap-heading block">{t("dailyWork")}</b>
            <span className="ap-detail block break-words">{d.holiday && !d.market ? t("holToday", { name: d.holiday }) : !d.market ? t("noShopsGiven") : p.n ? digits(`${d.market}, ${t("dayOf", { done: p.done, n: p.n })}`, lang) : d.market}</span></span>
          <Glyph name="right" size={20} />
        </Link>
        <EmergencyLine />
        {items.length > 0 && <SyncLine waiting={items.length - refused} refused={refused} onFix={() => router.push("/sr/me")} />}
        <Tiles items={tiles} label={t("homeTab")} />
        {at && !d.ended_at && route && !route.demo && !inPhoneApp() && <PingStatus />}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3"><h2 className="ap-heading">{t("pastWork")}</h2><Link href={day ? `/sr/history?day=${day}` : "/sr/history"} className="ap-link">{t("seeAll")}</Link></div>
          {past.error ? <ErrorBox error={past.error} /> : past.data?.days ? <WorkGraph days={past.data.days} value={day} onChange={setDay} /> : <p className="ap-detail">{t("loading")}…</p>}
        </section>
      </div></div>
    </div>
  );
}
