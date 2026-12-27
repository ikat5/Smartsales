"use client";
import { useEffect, useState } from "react";
import { useLang } from "@/lib/i18n";
import { dhakaToday } from "@/lib/inbox";
import { routeChanges, routeMark, type Stop } from "@/lib/srDay";

const KEY = "ss_route:";

/** "Your route changed" and what changed, until the salesman has seen it. */
export function RouteChanged({ stops, fresh }: { stops: Stop[]; fresh: boolean }) {
  const { t } = useLang();
  const [news, setNews] = useState<ReturnType<typeof routeChanges>>(null);
  const key = KEY + dhakaToday();
  useEffect(() => {
    if (!fresh || !stops.length) return;
    const old = localStorage.getItem(key);
    if (old === null) {
      Object.keys(localStorage).filter((k) => k.startsWith(KEY)).forEach((k) => localStorage.removeItem(k)); // marks of other days
      localStorage.setItem(key, routeMark(stops));
    } else setNews(routeChanges(old, stops));
  }, [stops, fresh, key]);
  if (!news) return null;
  const seen = () => { localStorage.setItem(key, routeMark(stops)); setNews(null); };
  return (
    <section className="ap-block" role="status" data-testid="route-changed">
      <div className="min-w-0 flex-1">
        <h2 className="ap-name">{t("rtChanged")}</h2>
        {news.added.length > 0 && <p className="ap-detail break-words">{t("rtAdded", { shops: news.added.join(", ") })}</p>}
        {news.gone.length > 0 && <p className="ap-detail break-words">{t("rtGone", { shops: news.gone.join(", ") })}</p>}
        {news.order && <p className="ap-detail">{t("rtOrder")}</p>}
      </div>
      <button type="button" className="ap-link" onClick={seen} data-testid="route-seen">{t("rtOk")}</button>
    </section>
  );
}
