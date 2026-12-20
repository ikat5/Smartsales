"use client";
import { useApi } from "./useApi";

export type UnitProps = { id: string; name: string; level: string; district_id: string | null; upazila_id: string | null; zone: string | null; population: number | null; pop_tag: string; geom_tag: string; lon: number; lat: number };
export type UnitFC = GeoJSON.FeatureCollection<GeoJSON.Geometry | null, UnitProps>;

export const useUnits = (level: "division" | "district" | "upazila" | "city_corporation" | "union_or_ward", geometry = false) =>
  useApi<UnitFC>(`/geo/units?level=${level}&geometry=${geometry}`);

/** "Zone A (Sylhet)": zone letters named by the districts that fall in them (from data, not code). */
export function zoneNames(districts?: UnitFC): Record<string, string> {
  const out: Record<string, string[]> = {};
  for (const f of districts?.features ?? []) {
    const z = f.properties.zone;
    if (z) (out[z] ??= []).push(f.properties.name);
  }
  return Object.fromEntries(Object.entries(out).map(([z, n]) => [z, `Zone ${z} (${n.sort().join(", ")})`]));
}
