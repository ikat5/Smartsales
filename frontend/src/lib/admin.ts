import { plural } from "@/lib/format";
import type { Status } from "@/lib/status";

export type CompanyRow = { id: string; slug: string; name: string; created_at: string; users: number; shops: number; products: number; sales_rows: number; sales_weeks: number; last_upload: string | null; engines_done: number; last_run: string | null };
export type UpdateWindow = { interval_days: number; last_update_at: string | null; next_update_at: string | null; open: boolean };

/** Plain-language status of a company's data and analysis. Only a finished analysis is "good"; the rest is waiting. */
export const companyStatus = (c: CompanyRow): { status: Status; label: string } =>
  !c.sales_rows ? { status: "watch", label: "Waiting for data" } : c.engines_done >= 5 ? { status: "good", label: "Analysed" } : { status: "watch", label: "Data in, not analysed" };

/** An analysis run or upload status as a pill: finished is good, failed or rejected is a problem, anything else (or no run) is watch. */
export function jobStatus(s: string | null | undefined): { status: Status; label: string } {
  if (!s) return { status: "watch", label: "Not run" };
  if (s === "succeeded") return { status: "good", label: "Done" };
  const label = (s[0].toUpperCase() + s.slice(1)).replaceAll("_", " ");
  return { status: s === "loaded" ? "good" : s === "failed" || s === "rejected" ? "problem" : "watch", label };
}

/** The delete button unlocks only on the exact name (case counts); spaces around a pasted name are ignored. */
export const confirmMatches = (typed: string, expected: string) => !!expected && typed.trim() === expected;

/** When the company may next send data, as a sentence. Rounds up, so a window is never promised early. `now` is passed in. */
export function windowSentence(w: UpdateWindow, now: Date): string {
  const open = "The company can send an update now.";
  if (w.open) return open;
  if (!w.next_update_at) return "Updates are closed. No date is set.";
  const ms = new Date(w.next_update_at).getTime() - now.getTime();
  if (!(ms > 0)) return open;
  const minutes = Math.ceil(ms / 60_000);
  if (minutes < 60) return `Next update opens in ${plural(minutes, "minute", "minutes")}.`;
  const hours = Math.ceil(minutes / 60);
  if (hours < 24) return `Next update opens in ${plural(hours, "hour", "hours")}.`;
  return `Next update opens in ${plural(Math.ceil(hours / 24), "day", "days")}.`;
}
