"use client";
import { useState } from "react";
import type { Map as MLMap } from "maplibre-gl";
import { useEffect } from "react";
import { hereAt, hereLayers, walkedColor } from "@/components/dayLayers";
import { MapView, fitTo, setLayer } from "@/components/MapView";
import { mapChrome } from "@/lib/mapTheme";
import { fc, markFor } from "@/lib/supply";
import { useTheme } from "@/lib/theme";

type Place = { lon: number; lat: number };
/** A small map of one place and where the person stands. No line between them: only real roads are drawn. */
export function PlaceMap({ place, me, label, className = "h-[150px]" }: { place: Place; me: Place | null; label: string; className?: string }) {
  const [map, setMap] = useState<MLMap | null>(null);
  const theme = useTheme();
  useEffect(() => {
    if (!map) return;
    const mark = markFor(theme), stroke = mapChrome(theme).markerStroke;
    setLayer(map, "place", fc([{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [place.lon, place.lat] } }]), [{ id: "place-c", type: "circle", paint: { "circle-radius": 13, "circle-color": mark.dealer, "circle-stroke-color": stroke, "circle-stroke-width": 3 } }]);
    setLayer(map, "me", hereAt(me), hereLayers("me", walkedColor(theme === "dark", mark.live), stroke));
    fitTo(map, [[place.lon, place.lat], ...(me ? [[me.lon, me.lat] as [number, number]] : [])], 36, 17);
  }, [map, place.lon, place.lat, me, theme]);
  return <div className="ap-place"><MapView onReady={setMap} className={className} center={[place.lon, place.lat]} zoom={16} label={label} /></div>;
}
