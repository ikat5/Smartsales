"use client";
import { StatusPill } from "@/components/kit/status-pill";
import { useLang } from "@/lib/i18n";
import { digits } from "@/lib/order";
import { hhmm } from "@/lib/tracking";

export type SrToday = { name: string | null; market: string | null; start?: string | null; attendance: { status: "on_time" | "late"; checked_in_at: string; distance_m: number } | null; ended_at?: string | null; holiday?: string | null };

/** Checked in or not, when, and whether the work has ended. */
export function DayState({ d }: { d: SrToday }) {
  const { t, lang } = useLang();
  const at = d.attendance;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <StatusPill status={at?.status === "on_time" ? "good" : "watch"} label={at ? t(at.status === "late" ? "checkedInLate" : "checkedInOnTime") : t("notCheckedIn")} testId="check-in-state" />
      {at && <time className="tabular-nums text-ink-2" data-testid="check-in-time">{digits(hhmm(at.checked_in_at), lang)}</time>}
      {at && d.ended_at && <StatusPill status="good" label={t("workEnded")} testId="work-ended" />}
    </div>
  );
}
