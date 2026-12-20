// Address search on OpenStreetMap data through Photon (photon.komoot.io): free, no key, made for search while typing.
// shortcut: the public Photon server has no uptime promise and blocks heavy use; host our own or buy a service when many companies use it.

export type Place = { name: string; area: string; lat: number; lon: number };

export const MIN_QUERY = 3;
const AREA = "90.9,23.9,92.6,25.3"; // Sylhet Division: west, south, east, north

/** The search address, or null while there is too little text to search. */
export function searchUrl(query: string): string | null {
  const q = query.trim();
  return q.length < MIN_QUERY ? null : `https://photon.komoot.io/api/?${new URLSearchParams({ q, limit: "8", lang: "en", bbox: AREA, lat: "24.9", lon: "91.87" })}`;
}

type Hit = { geometry?: { coordinates?: unknown[] }; properties?: Record<string, string | undefined> | null } | null;

/** The places in Photon's reply. `area` is the street, town and upazila that tell two places of one name apart. */
export function parsePlaces(reply: unknown): Place[] {
  const hits = (reply as { features?: unknown } | null)?.features;
  if (!Array.isArray(hits)) return [];
  const found = new Map<string, Place>();
  for (const h of hits as Hit[]) {
    const p = h?.properties ?? {}, [lon, lat] = h?.geometry?.coordinates ?? [];
    const name = p.name ?? (p.street && [p.housenumber, p.street].filter(Boolean).join(" "));
    if (!name || typeof lon !== "number" || typeof lat !== "number") continue;
    const parts = [p.name && p.street, p.city, p.county].filter((x): x is string => !!x && x !== name);
    const area = [...new Set(parts)].join(", ");
    const key = `${name}|${area}`;
    if (!found.has(key)) found.set(key, { name, area, lat: +lat.toFixed(6), lon: +lon.toFixed(6) });
  }
  return [...found.values()];
}
