"use client";
import { useEffect, useRef } from "react";
import type { Map as MLMap, MapMouseEvent, Popup } from "maplibre-gl";
import { mapChrome, rampFor, rasterPaint } from "@/lib/mapTheme";
import { markFor } from "@/lib/supply";
import { currentTheme, useTheme, type Theme } from "@/lib/theme";
import "maplibre-gl/dist/maplibre-gl.css";

// OpenStreetMap raster basemap (needs internet; attribution shown on the map).
const styleFor = (t: Theme) => ({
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
  layers: [{ id: "osm", type: "raster" as const, source: "osm", paint: rasterPaint(t) }],
});

export function MapView({ onReady, className = "h-[420px]", center = [91.75, 24.75], zoom = 7.6, label = "Map" }: { onReady: (m: MLMap) => void; className?: string; center?: [number, number]; zoom?: number; label?: string }) {
  const el = useRef<HTMLDivElement>(null);
  const ready = useRef(onReady);
  ready.current = onReady;
  const theme = useTheme();
  const themeNow = useRef(theme);
  themeNow.current = theme;
  const mapRef = useRef<MLMap | undefined>(undefined);
  useEffect(() => {
    let map: MLMap | undefined;
    let dead = false;
    // The box can change size after the map is made (layout settles, cards wrap); keep the canvas in step.
    const ro = new ResizeObserver(() => map?.resize());
    if (el.current) ro.observe(el.current);
    import("maplibre-gl").then(({ Map, NavigationControl, setWorkerUrl }) => {
      if (dead || !el.current) return;
      setWorkerUrl("/maplibre-gl-worker.mjs"); // copied from node_modules by `npm run worker` (bundling breaks the default path)
      map = new Map({ container: el.current, style: styleFor(themeNow.current), center, zoom, attributionControl: { compact: true } });
      map.addControl(new NavigationControl({ showCompass: false }), "top-right");
      map.on("load", () => { mapRef.current = map; ready.current(map!); });
    });
    return () => {
      dead = true;
      ro.disconnect();
      map?.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // A theme switch recolours the tiles and the labels and dots this file made, without a reload.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return; // set on load, so the style exists
    const c = mapChrome(theme);
    for (const [k, v] of Object.entries(rasterPaint(theme))) map.setPaintProperty("osm", k as "raster-opacity", v);
    for (const l of map.getStyle().layers) {
      if (l.type === "circle") map.setPaintProperty(l.id, "circle-stroke-color", c.markerStroke);
      else if (l.type === "symbol" && l.id.endsWith("-t")) { map.setPaintProperty(l.id, "text-color", c.label); map.setPaintProperty(l.id, "text-halo-color", c.halo); }
    }
  }, [theme]);
  return <div ref={el} className={`map-box w-full rounded-lg border border-[var(--sg-hairline)] ${className}`} style={{ background: mapChrome(theme).bg }} role="region" aria-label={label} data-testid="map" />;
}

type GJ = GeoJSON.FeatureCollection;

/** Add or replace a GeoJSON source and its layers. `opts` (such as clustering) count only when the source is new. */
export function setLayer(map: MLMap, id: string, data: GJ, layers: Record<string, unknown>[], opts: object = {}) {
  const src = map.getSource(id) as { setData?: (d: GJ) => void } | undefined;
  if (src?.setData) src.setData(data);
  else map.addSource(id, { type: "geojson", data, ...opts });
  for (const l of layers) {
    const lid = (l as { id: string }).id;
    if (map.getLayer(lid)) map.removeLayer(lid);
    map.addLayer({ ...(l as object), source: id } as Parameters<MLMap["addLayer"]>[0]);
  }
}

/** A layer that writes each point's `name` next to its dot. Names that would overlap appear on zooming in. */
export const nameLayer = (id: string, offset: unknown = 1) => {
  const c = mapChrome(currentTheme());
  return {
  id, type: "symbol",
  layout: { "text-field": ["get", "name"], "text-size": 11, "text-font": ["Noto Sans Regular"], "text-variable-anchor": ["top", "bottom", "left", "right"], "text-radial-offset": offset, "text-justify": "auto" },
  paint: { "text-color": c.label, "text-halo-color": c.halo, "text-halo-width": 1.5 },
  };
};

/** Uploaded text (shop names) must be escaped before it goes into a popup's HTML. */
export { esc } from "@/lib/supply";

export function fitTo(map: MLMap, pts: [number, number][], pad = 40, maxZoom = 13) {
  if (!pts.length) return;
  let [x0, y0, x1, y1] = [pts[0][0], pts[0][1], pts[0][0], pts[0][1]];
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  map.fitBounds([[x0, y0], [x1, y1]], { padding: pad, maxZoom, duration: 0 });
}

/** Points of one kind (shops, dealers): grouped with a count when far out, single dots when near, names only when nearer still. */
export function setPoints(map: MLMap, id: string, data: GJ, color: string | unknown[], { r = 6, namesFrom = 12, cluster = true, groupColor }: { r?: number; namesFrom?: number; cluster?: boolean; groupColor?: string } = {}) {
  const one = ["!", ["has", "point_count"]], stroke = mapChrome(currentTheme()).markerStroke;
  setLayer(map, id, data, [
    { id: `${id}-cluster`, type: "circle", filter: ["has", "point_count"], paint: { "circle-radius": ["interpolate", ["linear"], ["get", "point_count"], 2, 11, 50, 20], "circle-color": groupColor ?? color, "circle-opacity": 0.85, "circle-stroke-color": stroke, "circle-stroke-width": 2 } },
    { id: `${id}-count`, type: "symbol", filter: ["has", "point_count"], layout: { "text-field": ["to-string", ["get", "point_count"]], "text-size": 12, "text-font": ["Noto Sans Regular"], "text-allow-overlap": true }, paint: { "text-color": mapChrome(currentTheme()).markerStroke } },
    { id: `${id}-c`, type: "circle", filter: one, paint: { "circle-radius": r, "circle-color": color, "circle-stroke-color": stroke, "circle-stroke-width": 1.5 } },
    { ...nameLayer(`${id}-t`), filter: one, minzoom: namesFrom },
  ], cluster ? { cluster: true, clusterRadius: 36, clusterMaxZoom: 11 } : {});
}

/** Small arrows along a line, in the direction of travel. */
export const arrowLayer = (id: string, color: string) => ({
  id, type: "symbol",
  layout: { "symbol-placement": "line", "symbol-spacing": 90, "text-field": "▶", "text-size": 12, "text-font": ["Noto Sans Regular"], "text-keep-upright": false, "text-max-angle": 180, "text-allow-overlap": true, "text-ignore-placement": true },
  paint: { "text-color": color, "text-halo-color": mapChrome(currentTheme()).halo, "text-halo-width": 2 },
});

/** The factory (dark) and planned warehouses (grey) as a building sign, not a dot. */
export function setFactories(map: MLMap, id: string, data: GJ) {
  const t = currentTheme(), m = markFor(t), edge = mapChrome(t).markerStroke;
  for (const [name, color] of [[`factory-icon-${t}`, m.factory], [`depot-icon-${t}`, m.depot]]) {
    if (map.hasImage(name)) continue;
    const c = document.createElement("canvas");
    c.width = c.height = 52;
    const g = c.getContext("2d");
    if (!g) return;
    g.fillStyle = edge; g.fillRect(0, 0, 52, 52);
    g.fillStyle = color; g.fillRect(3, 3, 46, 46);
    g.fillStyle = edge; g.beginPath(); // a saw-tooth roof and a chimney
    for (const [x, y] of [[10, 42], [10, 26], [20, 19], [20, 26], [30, 19], [30, 26], [34, 23], [34, 10], [42, 10], [42, 42]]) g.lineTo(x, y);
    g.fill();
    map.addImage(name, g.getImageData(0, 0, 52, 52), { pixelRatio: 2 });
  }
  setLayer(map, id, data, [
    { id: `${id}-c`, type: "symbol", layout: { "icon-image": ["match", ["get", "kind"], "factory", `factory-icon-${t}`, `depot-icon-${t}`], "icon-allow-overlap": true } },
    { ...nameLayer(`${id}-t`, 1.6), minzoom: 8 },
  ]);
}

/**
 * Information cards: on hover with a mouse, on tap or click they stay open. `html` gives the card per layer id, first match on top.
 * Call once per map; it reads `html()` each time, so it always shows the latest data. Clicking a group zooms into it.
 */
export function popupCards(map: MLMap, html: () => Record<string, (p: Record<string, unknown>) => string | null>) {
  let hover: Popup | undefined, pinned: Popup | undefined, last = "";
  const lib = import("maplibre-gl");
  const hit = (e: MapMouseEvent) => {
    const cards = html();
    for (const [layer, card] of Object.entries(cards)) {
      if (!map.getLayer(layer)) continue;
      const f = map.queryRenderedFeatures(e.point, { layers: [layer] })[0];
      const body = f && card(f.properties as Record<string, unknown>);
      if (body) return { body, at: f.geometry.type === "Point" ? (f.geometry.coordinates as [number, number]) : e.lngLat };
    }
    return null;
  };
  map.on("mousemove", (e) => {
    const h = hit(e);
    map.getCanvas().style.cursor = h ? "pointer" : "";
    if ((h?.body ?? "") === last) return;
    last = h?.body ?? "";
    hover?.remove();
    if (h && !pinned?.isOpen()) void lib.then(({ Popup: P }) => { if (h.body === last) hover = new P({ closeButton: false, closeOnClick: false, maxWidth: "330px", offset: 10 }).setLngLat(h.at).setHTML(h.body).addTo(map); });
  });
  map.on("click", (e) => {
    const groups = map.getStyle().layers.map((l) => l.id).filter((l) => l.endsWith("-cluster"));
    const h = hit(e);
    const g = !h && groups.length ? map.queryRenderedFeatures(e.point, { layers: groups })[0] : undefined;
    if (g) return void map.easeTo({ center: (g.geometry as GeoJSON.Point).coordinates as [number, number], zoom: Math.min(map.getZoom() + 2.5, 14) });
    pinned?.remove();
    if (!h) return;
    hover?.remove();
    void lib.then(({ Popup: P }) => { pinned = new P({ maxWidth: "330px", offset: 10 }).setLngLat(h.at).setHTML(h.body).addTo(map); });
  });
}

/** The old name, kept for pages that import it: the key is the always-visible kit MapLegend. */
export { MapLegend as Legend } from "./kit/map-legend";

export { RAMP, RAMP_DARK, rampFor } from "@/lib/mapTheme";
/** Step colour expression for a 0-100 value. */
export const ramp100 = (prop: string, t: Theme = currentTheme()) => { const R = rampFor(t); return ["step", ["coalesce", ["get", prop], 0], R[0], 20, R[1], 40, R[2], 60, R[3], 80, R[4]]; };
