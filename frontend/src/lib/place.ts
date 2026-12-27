// The area of a point on the map (GET /geo/place): from our own boundaries, no other company is asked.
import { api } from "./api";

export type PlaceInfo = {
  known: boolean; area: string | null; upazila: string | null; city: string | null; district: string | null; division: string | null;
  near: { name: string; kind: string; m: number } | null; address: string;
};
type At = { lon: number; lat: number };
export const placeKey = (p: At) => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`; // about 1 m

const seen = new Map<string, Promise<PlaceInfo>>();
export function findPlace(p: At): Promise<PlaceInfo> {
  const key = placeKey(p), had = seen.get(key);
  if (had) return had;
  const got = api<PlaceInfo>(`/geo/place?lon=${p.lon.toFixed(6)}&lat=${p.lat.toFixed(6)}`);
  seen.set(key, got);
  got.catch(() => seen.delete(key));
  return got;
}
/** "Ward 3, Sylhet Sadar, Sylhet", each name once. */
export const areaText = (p: PlaceInfo) => [...new Set([p.area, p.upazila ?? p.city, p.district, p.division].filter(Boolean))].join(", ");
/** An empty address, or one that we wrote before, gets the new one. What a person typed stays. */
export const fillAddress = (now: string, ours: string, next: string) => (next && (!now.trim() || now === ours) ? next : now);
