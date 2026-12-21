"use client";
import { useEffect, useState } from "react";
import { StatusPill } from "@/components/kit/status-pill";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { digits } from "@/lib/order";
import { DEFAULT_INTERVAL_S, intervalFrom, msUntilNextPing, pingNote, type PingReply, type PingState } from "@/lib/tracking";
import { getPosition } from "@/lib/useLocation";

/** Sends the phone's location every interval while this page is open and in front (the location gate guards the page). */
export function PingStatus() {
  const { t, lang } = useLang();
  const [s, setS] = useState<PingState & { time: string }>({ sentAt: null, stored: false, failed: false, time: "" });

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last: number | null = null;
    let interval = DEFAULT_INTERVAL_S;
    let busy = false;
    let dead = false;
    const schedule = () => {
      clearTimeout(timer);
      if (!dead && !busy && document.visibilityState === "visible") timer = setTimeout(send, msUntilNextPing(last, Date.now(), interval));
    };
    async function send() {
      busy = true;
      last = Date.now();
      try {
        const r = await api<PingReply>("/field/sr/ping", { method: "POST", json: await getPosition() });
        interval = intervalFrom(r, interval);
        if (!dead) setS({ sentAt: last, stored: r.stored, failed: false, time: new Date(last).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka" }) });
      } catch {
        if (!dead) setS((x) => ({ ...x, failed: true })); // a refusal also blocks the page through the gate
      } finally {
        busy = false;
        schedule();
      }
    }
    document.addEventListener("visibilitychange", schedule);
    schedule();
    return () => {
      dead = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, []);

  const { key, status } = pingNote(s);
  return <StatusPill status={status} label={t(key, { time: digits(s.time, lang) })} testId="ping-status" />;
}
