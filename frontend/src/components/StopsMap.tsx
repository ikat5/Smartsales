"use client";
import { useEffect, useRef, useState } from "react";
import type { Map as MLMap } from "maplibre-gl";
import { MapView, fitTo, setLayer } from "@/components/MapView";
import { MOVED } from "@/components/dayLayers";
import { mapChrome } from "@/lib/mapTheme";
import { fc, markFor } from "@/lib/supply";
import { useTheme } from "@/lib/theme";

type Stop = { id: number; lon?: number | null; lat?: number | null; moved_from?: string | null };
/** Numbered stops of a planned route, a moved one in yellow. No line between them: the road is not known yet, and only real roads are drawn. */
export function StopsMap({ stops, label, className = "h-[220px]" }: { stops: Stop[]; label: string; className?: string }) {
  const [map, setMap] = useState<MLMap | null>(null);
  const theme = useTheme(), fitted = useRef("");
  useEffect(() => {
    if (!map) return;
    const mark = markFor(theme), chrome = mapChrome(theme);
    const at = stops.map((s, i) => ({ ...s, n: i + 1 })).filter((s) => s.lon != null && s.lat != null);
    setLayer(map, "stops", fc(at.map((s) => ({ type: "Feature", properties: { n: String(s.n), m: s.moved_from ? 1 : 0 }, geometry: { type: "Point", coordinates: [s.lon!, s.lat!] } }))), [
      { id: "stops-c", type: "circle", paint: { "circle-radius": 13, "circle-color": ["case", ["==", ["get", "m"], 1], MOVED, mark.live], "circle-stroke-color": chrome.markerStroke, "circle-stroke-width": 2 } },
      { id: "stops-n", type: "symbol", layout: { "text-field": ["get", "n"], "text-size": 12, "text-font": ["Noto Sans Regular"], "text-allow-overlap": true }, paint: { "text-color": ["case", ["==", ["get", "m"], 1], chrome.label, chrome.markerStroke] } },
    ]);
    const key = at.map((s) => s.id).sort().join();
    if (fitted.current !== key && at.length) { fitted.current = key; fitTo(map, at.map((s) => [s.lon!, s.lat!] as [number, number]), 44, 16); }
  }, [map, stops, theme]);
  return <div className="ap-map"><MapView onReady={setMap} className={className} label={label} /></div>;
}
