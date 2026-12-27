// Bangladeshi digit grouping (lakh/crore), e.g. 12,34,567.
const nf = (d: number) => new Intl.NumberFormat("en-IN", { maximumFractionDigits: d, minimumFractionDigits: 0 });

export const num = (v: number | null | undefined, d = 0) => (v == null || Number.isNaN(v) ? "–" : nf(d).format(v));
export const bdt = (v: number | null | undefined) => (v == null || Number.isNaN(v) ? "–" : "৳" + nf(0).format(v));
export const pct = (v: number | null | undefined, d = 1) => (v == null || Number.isNaN(v) ? "–" : nf(d).format(v) + "%");
export const wapePct = (v: number | null | undefined) => (v == null ? "–" : nf(1).format(v * 100) + "%");

export function shortDate(iso: string) {
  const d = new Date(iso.length === 10 ? iso + "T00:00:00" : iso);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/** Day and time. In Bangla with the Bangla month; `digits` changes the numbers. */
export function stamp(iso?: string | null, lang: "en" | "bn" = "en") {
  if (!iso) return "";
  const d = new Date(iso);
  if (lang === "bn") return `${d.getDate()} ${d.toLocaleDateString("bn-BD", { month: "long" })} ${d.getFullYear()}, ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
  return d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export const minutesToClock = (min: number) => {
  const m = Math.round(min); // round first: 719.7 is 12:00, not 11:60
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

export const OPTION_LABEL: Record<string, string> = {
  direct: "Courier from factory",
  local_distributor: "Local distributor",
  rented_warehouse: "Rented warehouse",
  own_warehouse: "Own (built) warehouse",
  shared_warehouse: "Shared 3PL warehouse",
  full_3pl: "Full 3PL",
  hub_cross_dock: "Hub + cross-dock",
};

export const longDate = (iso?: string | null) =>
  iso ? new Date(iso.length === 10 ? iso + "T00:00:00" : iso).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "–";

/** "6 days 3 hours", "5 hours 10 minutes", "12 minutes": time left until an update opens. */
export function timeLeft(seconds: number) {
  const d = Math.floor(seconds / 86400), h = Math.floor((seconds % 86400) / 3600), m = Math.ceil((seconds % 3600) / 60);
  const p = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  if (d) return h ? `${p(d, "day")} ${p(h, "hour")}` : p(d, "day");
  if (h) return m ? `${p(h, "hour")} ${p(m, "minute")}` : p(h, "hour");
  return p(Math.max(1, m), "minute");
}

/** "12% more than last week" for a tile; words instead of a percentage when there is nothing to divide by. */
export function deltaSentence(current: number | null | undefined, baseline: number | null | undefined, period = "last week"): { text: string; dir: "up" | "down" | "same" } | null {
  if (current == null || baseline == null || Number.isNaN(current) || Number.isNaN(baseline)) return null;
  if (current === baseline) return { text: `Same as ${period}`, dir: "same" };
  if (baseline === 0) return { text: `${current > 0 ? "Up" : "Down"} from none ${period}`, dir: current > 0 ? "up" : "down" };
  const change = ((current - baseline) / Math.abs(baseline)) * 100;
  const whole = Math.round(Math.abs(change)); // half away from zero, the same both ways
  if (whole === 0) return { text: `About the same as ${period}`, dir: "same" };
  return change > 0 ? { text: `${whole}% more than ${period}`, dir: "up" } : { text: `${whole}% less than ${period}`, dir: "down" };
}

const rules = new Intl.PluralRules("en");
/** "1 shop", "3 shops", with lakh grouping. */
/** How often a company may update: 0 gives "at any time", 1 gives "once a day", 7 gives "once every 7 days". */
export const howOften = (days: number) => (days === 0 ? "at any time" : days === 1 ? "once a day" : `once every ${days} days`);
export const plural = (n: number, one: string, other: string) => `${nf(0).format(n)} ${rules.select(n) === "one" ? one : other}`;
