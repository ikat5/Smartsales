// Dealer areas and holidays: shapes of /trade/territories and /trade/holidays, and what a page does with them.
export type Place = { lon: number | null; lat: number | null };
export type AreaDealer = Place & { id: number; code: string; name: string; active: boolean; near?: { lon: number; lat: number } | null };
export type AreaMarket = Place & { id: number; name: string; dealer_id: number | null; shops: number; upazila: string | null; district: string | null; fence?: GeoJSON.Geometry | null };
export type Kind = "market" | "area" | "upazila" | "district";
export type Territory = {
  id: number; dealer_id: number | null; dealer: string | null; kind: Kind; name: string; from_day: string; to_day: string | null; origin: string; reason: string | null; published_at: string; published_by: string | null;
  applied: boolean; boundary: GeoJSON.Polygon | GeoJSON.MultiPolygon | null;
};
export type Territories = { dealers: AreaDealer[]; markets: AreaMarket[]; areas: Territory[]; waiting: Territory[]; history: Territory[] };
export type Why = "area" | "keep" | "near" | "balance" | "far" | "no_place";
export type Suggestion = { rows: { market_id: number; dealer_id: number | null; why: Why; km: number | null; changes: boolean }[]; without_place: string[] };
export const WHY: Record<Why, string> = {
  area: "Inside an area you published", keep: "Has it now, and nobody is much closer", near: "The closest dealer", balance: "A little farther, but with fewer shops", far: "No dealer is near enough", no_place: "A place is missing",
};
export type MyTerritory = {
  dealer: Place & { name: string; active: boolean };
  markets: (Place & { id: number; name: string; upazila: string | null; district: string | null; since: string | null; shops: { id: number; name: string; phone: string | null; lon: number | null; lat: number | null }[] })[];
  areas: { id: number; kind: Kind; name: string; from_day: string; applied: boolean; boundary: GeoJSON.Polygon | null }[];
};

export type MapDealer = { id?: number; lon: number; lat: number; name: string; guess?: boolean; quiet?: boolean };
export type Zone = { shape: GeoJSON.Geometry; name: string; tone: "mine" | "none" | "quiet" };
/** What the company's map shows: every working dealer (a registered place, or the middle of its markets as a guess) and each market or area with the name of its dealer.
 *  `only`: the dealer picked on the page; the others stay, but quiet. */
export function companyMap(d: Territories, only = 0) {
  const name = new Map(d.dealers.map((x) => [x.id, x.name]));
  const tone = (dealer: number | null) => (dealer === null ? "none" as const : only && dealer !== only ? "quiet" as const : "mine" as const);
  const whose = (place: string, dealer: number | null) => `${place}\n${name.get(dealer ?? 0) ?? "No dealer"}`;
  return {
    dealers: d.dealers.filter((x) => x.active).flatMap((x): MapDealer[] => {
      const at = x.lon != null && x.lat != null ? { lon: x.lon, lat: x.lat } : x.near;
      return at ? [{ id: x.id, lon: at.lon, lat: at.lat, name: x.name, guess: x.lon == null, quiet: !!only && only !== x.id }] : [];
    }),
    dots: d.markets.flatMap((x) => (x.lon != null && x.lat != null && !x.fence ? [{ lon: x.lon, lat: x.lat, name: whose(x.name, x.dealer_id), tone: tone(x.dealer_id) === "quiet" ? "other" as const : x.dealer_id ? "mine" as const : "none" as const }] : [])),
    zones: [...d.areas.flatMap((x): Zone[] => (x.boundary ? [{ shape: x.boundary, name: whose(x.name, x.dealer_id), tone: tone(x.dealer_id) }] : [])),
      ...d.markets.flatMap((x): Zone[] => (x.fence ? [{ shape: x.fence, name: whose(x.name, x.dealer_id), tone: tone(x.dealer_id) }] : []))],
  };
}
export const withoutPlace = (d: Territories) => d.dealers.filter((x) => x.active && x.lon == null);

export type Pick = Record<number, number | null>; // market: the dealer chosen on the page, null = nobody
/** Only the markets whose dealer changes. */
export const changed = (markets: AreaMarket[], pick: Pick) => markets.filter((m) => m.id in pick && pick[m.id] !== m.dealer_id).map((m) => ({ kind: "market" as const, market_id: m.id, dealer_id: pick[m.id] }));
/** The suggestion as choices; a market without an answer stays as it is. */
export const suggested = (s: Suggestion): Pick => Object.fromEntries(s.rows.filter((r) => r.changes && r.dealer_id !== null).map((r) => [r.market_id, r.dealer_id]));

export type Holiday = {
  id: number; name: string; day: string | null; weekday: number | null; from_day: string | null; to_day: string | null; dealers: number[] | null; areas: string[] | null; dealer_names: string[]; area_names: string[]; plans: number;
};
export type Coming = { day: string; name: string; markets: string[] | null };
export type HolidayForm = { name: string; how: "day" | "week"; day: string; weekday: number; from: string; to: string; who: "all" | "dealers" | "areas"; dealers: number[]; areas: string[] };
export const formOfHoliday = (h?: Holiday): HolidayForm => ({
  name: h?.name ?? "", how: h?.weekday != null ? "week" : "day", day: h?.day ?? "", weekday: h?.weekday ?? 4, from: "", to: h?.to_day ?? "",
  who: h?.dealers?.length ? "dealers" : h?.areas?.length ? "areas" : "all", dealers: h?.dealers ?? [], areas: h?.areas ?? [],
});
export function holidayPayload(f: HolidayForm): { error: string } | { json: Record<string, unknown> } {
  if (f.name.trim().length < 2) return { error: "Enter a name." };
  if (f.how === "day" && !f.day) return { error: "Pick the date." };
  if (f.who === "dealers" && !f.dealers.length) return { error: "Pick at least one dealer." };
  if (f.who === "areas" && !f.areas.length) return { error: "Pick at least one area." };
  return { json: { name: f.name.trim(), dealers: f.who === "dealers" ? f.dealers : [], areas: f.who === "areas" ? f.areas : [],
    ...(f.how === "day" ? { day: f.day } : { weekday: f.weekday, from_day: f.from || null, to_day: f.to || null }) } };
}
