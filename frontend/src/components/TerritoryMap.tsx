"use client";
import type { Map as MLMap, MapMouseEvent } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { MapView, fitTo, nameLayer, setLayer } from "@/components/MapView";
import { mapChrome } from "@/lib/mapTheme";
import { fc, markFor } from "@/lib/supply";
import type { MapDealer, Zone } from "@/lib/territory";
import { useTheme } from "@/lib/theme";

export type Dot = { lon: number; lat: number; name: string; tone: "mine" | "other" | "none" };
type Corner = [number, number];
const NO_AREAS: GeoJSON.Polygon[] = [], NO_ZONES: Zone[] = [];
const at = (p: { lon: number; lat: number }, properties: object): GeoJSON.Feature => ({ type: "Feature", properties, geometry: { type: "Point", coordinates: [p.lon, p.lat] } });

/** Every corner of a shape, for the camera. */
const corners = (g: GeoJSON.Geometry): Corner[] => (g.type === "Polygon" ? g.coordinates : g.type === "MultiPolygon" ? g.coordinates.flat() : []).flat() as Corner[];

/** Dealers, markets or shops as dots and the published areas as surfaces. `zones` are surfaces with a name on them, red when they have no dealer.
 * A guessed place of a dealer is a hollow circle. `focus`: when it changes, the camera goes to what is not quiet. `onCorner`: a tap adds a corner of the area `drawn`. */
export function TerritoryMap({ dealers, dots, areas = NO_AREAS, zones = NO_ZONES, focus = "", onDealer, drawn, onCorner, label, className }: { dealers: MapDealer[]; dots: Dot[]; areas?: GeoJSON.Polygon[]; zones?: Zone[]; focus?: string | number; onDealer?: (id: number) => void; drawn?: Corner[]; onCorner?: (p: Corner) => void; label: string; className?: string }) {
  const [map, setMap] = useState<MLMap | null>(null);
  const theme = useTheme(), fitted = useRef<string | number | null>(null), corner = useRef(onCorner), open = useRef(onDealer);
  corner.current = onCorner;
  open.current = onDealer;
  useEffect(() => {
    if (!map) return;
    const tap = (e: MapMouseEvent) => {
      if (corner.current) return corner.current([+e.lngLat.lng.toFixed(6), +e.lngLat.lat.toFixed(6)]);
      const hit = open.current && map.getLayer("dealers-c") ? map.queryRenderedFeatures(e.point, { layers: ["dealers-c"] })[0] : undefined;
      if (hit?.properties.id) open.current!(Number(hit.properties.id));
    };
    map.on("click", tap);
    return () => { map.off("click", tap); };
  }, [map]);
  useEffect(() => {
    if (!map) return;
    const m = markFor(theme), stroke = mapChrome(theme).markerStroke;
    const shapes = [...areas, ...(drawn && drawn.length > 2 ? [{ type: "Polygon" as const, coordinates: [[...drawn, drawn[0]]] }] : [])];
    const color = ["match", ["get", "tone"], "none", m.missed, "quiet", m.other, m.dealer];
    setLayer(map, "zone", fc(zones.map((z) => ({ type: "Feature", properties: { name: z.name, tone: z.tone }, geometry: z.shape }))), [
      { id: "zone-f", type: "fill", paint: { "fill-color": color, "fill-opacity": 0.14 } }, { id: "zone-l", type: "line", paint: { "line-color": color, "line-width": 2 } }, { ...nameLayer("zone-t"), minzoom: 10 }]);
    setLayer(map, "area", fc(shapes.map((geometry) => ({ type: "Feature", properties: {}, geometry }))), [
      { id: "area-f", type: "fill", paint: { "fill-color": m.dealer, "fill-opacity": 0.14 } }, { id: "area-l", type: "line", paint: { "line-color": m.dealer, "line-width": 2 } }]);
    setLayer(map, "corner", fc((drawn ?? []).map(([lon, lat]) => at({ lon, lat }, {}))), [{ id: "corner-c", type: "circle", paint: { "circle-radius": 5, "circle-color": m.dealer, "circle-stroke-color": stroke, "circle-stroke-width": 2 } }]);
    setLayer(map, "dots", fc(dots.map((d) => at(d, { name: d.name, tone: d.tone }))), [
      { id: "dots-c", type: "circle", paint: { "circle-radius": 6, "circle-color": ["match", ["get", "tone"], "mine", m.shop, "none", m.missed, m.other], "circle-stroke-color": stroke, "circle-stroke-width": 1.5 } }, { ...nameLayer("dots-t"), minzoom: 11 }]);
    setLayer(map, "dealers", fc(dealers.map((d) => at(d, { id: d.id ?? 0, name: d.name, guess: d.guess ? 1 : 0, quiet: d.quiet ? 1 : 0 }))), [{ id: "dealers-c", type: "circle", paint: { "circle-radius": 11, "circle-color": ["case", ["==", ["get", "guess"], 1], stroke, ["==", ["get", "quiet"], 1], m.other, m.dealer], "circle-stroke-color": ["case", ["==", ["get", "guess"], 0], stroke, ["==", ["get", "quiet"], 1], m.other, m.dealer], "circle-stroke-width": 3 } }, nameLayer("dealers-t", 1.4)]);
    const all: Corner[] = [...[...dealers.filter((d) => !d.quiet), ...dots.filter((d) => !focus || d.tone === "mine")].map((p): Corner => [p.lon, p.lat]), ...zones.filter((z) => z.tone === "mine" || (!focus && z.tone === "none")).flatMap((z) => corners(z.shape))];
    if (fitted.current !== focus && all.length) { fitted.current = focus; fitTo(map, all, 70, 14); }
  }, [map, dealers, dots, areas, zones, focus, drawn, theme]);
  return <MapView onReady={setMap} className={className} label={label} />;
}
