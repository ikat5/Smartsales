import { translate, type Lang } from "./i18n";

export type CheckInReply = {
  result: "on_time" | "late" | "too_far" | "already";
  status: "on_time" | "late" | null;
  market: string;
  radius_m: number;
  work_start: string;
  distance_m: number;
  checked_in_at: string | null;
};

/** One sentence for the SR after pressing Check in. Times are Bangladesh time, whatever the phone's zone. */
export function checkInMessage(r: CheckInReply, lang: Lang): string {
  const vars = { market: r.market, start: r.work_start, radius: r.radius_m, distance: Math.round(r.distance_m) };
  if (r.result === "on_time") return translate(lang, "ciOnTime", vars);
  if (r.result === "late") return translate(lang, "ciLate", vars);
  if (r.result === "too_far") return translate(lang, "ciTooFar", vars);
  const time = r.checked_in_at
    ? new Date(r.checked_in_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka" })
    : "";
  return translate(lang, "ciAlready", { time, status: translate(lang, r.status === "late" ? "ciLateWord" : "ciOnTimeWord") });
}

/** Only an accepted check-in (new or earlier) counts as being at work; a refusal asks the SR to retry. */
export const isCheckedIn = (r: CheckInReply) => r.result !== "too_far";
