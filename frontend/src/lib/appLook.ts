// Small rules of the app screens, apart from the components so they can be tested.
export type RingTone = "good" | "wait" | "bad";
/** Green is fine, orange needs a look (stopped), red is a problem (work not started). */
export const ringTone = (done: number, all: number, stopped = false, started = true): RingTone => (!started || (all > 0 && !done && stopped) ? "bad" : stopped ? "wait" : "good");

/** The amount typed on the number pad: whole taka, at most 9 digits, no leading zeros. */
export function pressKey(typed: string, key: string): string {
  if (key === "<") return typed.slice(0, -1);
  return (typed + key).replace(/^0+/, "").slice(0, 9);
}

const at = (iso: string) => new Date(iso);
/** "2:28 PM" in Dhaka. */
export const clock12 = (iso: string) => at(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Dhaka" }).replace(/\s/g, " ");
/** "Monday, 28 December" or "সোমবার, 28 ডিসেম্বর"; the caller turns the digits. */
export function longDay(day: string, lang: "bn" | "en"): string {
  const d = new Date(`${day}T00:00:00Z`), f = (o: Intl.DateTimeFormatOptions) => d.toLocaleDateString(lang === "bn" ? "bn-BD-u-nu-latn" : "en-GB", { ...o, timeZone: "UTC" });
  return `${f({ weekday: "long" })}, ${d.getUTCDate()} ${f({ month: "long" })}`;
}
/** "280 m" or "1.2 km". */
export const metresText = (m: number) => (m < 950 ? `${Math.round(m / 10) * 10}` : (m / 1000).toFixed(1));
