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

export function stamp(iso?: string | null) {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export const minutesToClock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(Math.round(m % 60)).padStart(2, "0")}`;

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
