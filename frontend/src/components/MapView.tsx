"use client";
import { useEffect, useRef } from "react";
import type { Map as MLMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

// OpenStreetMap raster basemap (needs internet; attribution shown on the map).
const STYLE = {
  version: 8 as const,
  sources: {
    osm: {
      type: "raster" as const,
      tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      tileSize: 256,
      maxzoom: 19,
      attribution: "© OpenStreetMap contributors",
    },
  },
  layers: [{ id: "osm", type: "raster" as const, source: "osm", paint: { "raster-saturation": -0.6, "raster-opacity": 0.85 } }],
};

export function MapView({ onReady, className = "h-[420px]", center = [91.75, 24.75], zoom = 7.6, label = "Map" }: { onReady: (m: MLMap) => void; className?: string; center?: [number, number]; zoom?: number; label?: string }) {
  const el = useRef<HTMLDivElement>(null);
  const ready = useRef(onReady);
  ready.current = onReady;
  useEffect(() => {
    let map: MLMap | undefined;
    let dead = false;
    // The box can change size after the map is made (layout settles, cards wrap); keep the canvas in step.
    const ro = new ResizeObserver(() => map?.resize());
    if (el.current) ro.observe(el.current);
    import("maplibre-gl").then(({ Map, NavigationControl, setWorkerUrl }) => {
      if (dead || !el.current) return;
      setWorkerUrl("/maplibre-gl-worker.mjs"); // copied from node_modules by `npm run worker` (bundling breaks the default path)
      map = new Map({ container: el.current, style: STYLE, center, zoom, attributionControl: { compact: true } });
      map.addControl(new NavigationControl({ showCompass: false }), "top-right");
      map.on("load", () => ready.current(map!));
    });
    return () => {
      dead = true;
      ro.disconnect();
      map?.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <div ref={el} className={`w-full overflow-hidden rounded-lg border border-slate-200 ${className}`} role="region" aria-label={label} data-testid="map" />;
}

type GJ = GeoJSON.FeatureCollection;

/** Add or replace a GeoJSON source and its layers. */
export function setLayer(map: MLMap, id: string, data: GJ, layers: Record<string, unknown>[]) {
  const src = map.getSource(id) as { setData?: (d: GJ) => void } | undefined;
  if (src?.setData) src.setData(data);
  else map.addSource(id, { type: "geojson", data });
  for (const l of layers) {
    const lid = (l as { id: string }).id;
    if (map.getLayer(lid)) map.removeLayer(lid);
    map.addLayer({ ...(l as object), source: id } as Parameters<MLMap["addLayer"]>[0]);
  }
}

/** A layer that writes each point's `name` next to its dot. Names that would overlap appear on zooming in. */
export const nameLayer = (id: string, offset: unknown = 1) => ({
  id, type: "symbol",
  layout: { "text-field": ["get", "name"], "text-size": 11, "text-font": ["Noto Sans Regular"], "text-variable-anchor": ["top", "bottom", "left", "right"], "text-radial-offset": offset, "text-justify": "auto" },
  paint: { "text-color": "#111827", "text-halo-color": "#fff", "text-halo-width": 1.5 },
});

/** Uploaded text (shop names) must be escaped before it goes into a popup's HTML. */
export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function fitTo(map: MLMap, pts: [number, number][], pad = 40) {
  if (!pts.length) return;
  let [x0, y0, x1, y1] = [pts[0][0], pts[0][1], pts[0][0], pts[0][1]];
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  map.fitBounds([[x0, y0], [x1, y1]], { padding: pad, maxZoom: 13, duration: 0 });
}

/** The old name, kept for pages that import it: the key is the always-visible kit MapLegend. */
export { MapLegend as Legend } from "./kit/map-legend";

export const RAMP = ["#f7fcf5", "#c7e9c0", "#74c476", "#31a354", "#006d2c"];
/** Step colour expression for a 0-100 value. */
export const ramp100 = (prop: string) => ["step", ["coalesce", ["get", prop], 0], RAMP[0], 20, RAMP[1], 40, RAMP[2], 60, RAMP[3], 80, RAMP[4]];
