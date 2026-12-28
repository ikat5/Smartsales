"use client";
import type { Map as MLMap, MapMouseEvent } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { MapView, fitTo, nameLayer, setLayer } from "@/components/MapView";
import { mapChrome } from "@/lib/mapTheme";
import { fc, markFor } from "@/lib/supply";
import { useTheme } from "@/lib/theme";

export type Dot = { lon: number; lat: number; name: string; tone: "mine" | "other" | "none" };
type Corner = [number, number];
const at = (p: { lon: number; lat: number }, properties: object): GeoJSON.Feature => ({ type: "Feature", properties, geometry: { type: "Point", coordinates: [p.lon, p.lat] } });

/** Dealers, markets or shops as dots and the published areas as surfaces. `onCorner`: a tap adds a corner of the area `drawn`. */
export function TerritoryMap({ dealers, dots, areas, drawn, onCorner, label, className }: { dealers: { lon: number; lat: number; name: string }[]; dots: Dot[]; areas: GeoJSON.Polygon[]; drawn?: Corner[]; onCorner?: (p: Corner) => void; label: string; className?: string }) {
  const [map, setMap] = useState<MLMap | null>(null);
  const theme = useTheme(), fitted = useRef(false), corner = useRef(onCorner);
  corner.current = onCorner;
  useEffect(() => {
    if (!map) return;
    const tap = (e: MapMouseEvent) => corner.current?.([+e.lngLat.lng.toFixed(6), +e.lngLat.lat.toFixed(6)]);
    map.on("click", tap);
    return () => { map.off("click", tap); };
  }, [map]);
  useEffect(() => {
    if (!map) return;
    const m = markFor(theme), stroke = mapChrome(theme).markerStroke;
    const shapes = [...areas, ...(drawn && drawn.length > 2 ? [{ type: "Polygon" as const, coordinates: [[...drawn, drawn[0]]] }] : [])];
    setLayer(map, "area", fc(shapes.map((geometry) => ({ type: "Feature", properties: {}, geometry }))), [
      { id: "area-f", type: "fill", paint: { "fill-color": m.dealer, "fill-opacity": 0.14 } }, { id: "area-l", type: "line", paint: { "line-color": m.dealer, "line-width": 2 } }]);
    setLayer(map, "corner", fc((drawn ?? []).map(([lon, lat]) => at({ lon, lat }, {}))), [{ id: "corner-c", type: "circle", paint: { "circle-radius": 5, "circle-color": m.dealer, "circle-stroke-color": stroke, "circle-stroke-width": 2 } }]);
    setLayer(map, "dots", fc(dots.map((d) => at(d, { name: d.name, tone: d.tone }))), [
      { id: "dots-c", type: "circle", paint: { "circle-radius": 6, "circle-color": ["match", ["get", "tone"], "mine", m.shop, "none", m.missed, m.other], "circle-stroke-color": stroke, "circle-stroke-width": 1.5 } }, { ...nameLayer("dots-t"), minzoom: 11 }]);
    setLayer(map, "dealers", fc(dealers.map((d) => at(d, { name: d.name }))), [{ id: "dealers-c", type: "circle", paint: { "circle-radius": 11, "circle-color": m.dealer, "circle-stroke-color": stroke, "circle-stroke-width": 3 } }, nameLayer("dealers-t", 1.4)]);
    const all: Corner[] = [...dealers, ...dots].map((p) => [p.lon, p.lat]);
    if (!fitted.current && all.length) { fitted.current = true; fitTo(map, all, 40, 14); }
  }, [map, dealers, dots, areas, drawn, theme]);
  return <MapView onReady={setMap} className={className} label={label} />;
}
