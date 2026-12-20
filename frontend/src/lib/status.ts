export type Status = "good" | "watch" | "problem";

/**
 * A value against its configured limits (from the API or config, never typed into the UI).
 * Past `problem` is a problem; past `watch` (when given) is watch; reaching a line exactly is not past it.
 * No value or no limit gives no status, so a missing figure never shows as "On track".
 */
export function statusFor(value: number | null | undefined, limit: { problem: number; watch?: number } | null | undefined, better: "lower" | "higher"): Status | null {
  if (value == null || Number.isNaN(value) || !limit || Number.isNaN(limit.problem)) return null;
  const past = (line: number) => (better === "lower" ? value > line : value < line);
  if (past(limit.problem)) return "problem";
  if (limit.watch != null && past(limit.watch)) return "watch";
  return "good";
}
