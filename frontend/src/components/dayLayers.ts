import type { Map as MLMap } from "maplibre-gl";
import { arrowLayer, nameLayer, setLayer } from "@/components/MapView";
import type { mapChrome } from "@/lib/mapTheme";
import { routeLine, routeShops, startOf, startPoint, visitedLine, type RouteMap } from "@/lib/routeMap";
import { fc, type MarkPalette } from "@/lib/supply";
import { pathLine } from "@/lib/tracking";

export const MOVED = "#FFC42E"; // the yellow of a stop from an earlier day (app.css --sun-500)
/** The walked path has its own blue: darker on the light map. */
export const walkedColor = (dark: boolean, live: string) => (dark ? live : "#1d4ed8");

type Colors = { mark: MarkPalette; chrome: ReturnType<typeof mapChrome>; walked: string };

/** One salesman's day: market, planned road, visited road, walked way and numbered shops. The salesman and the dealer see the same map. */
export function drawDay(map: MLMap, d: RouteMap, { mark, chrome, walked }: Colors) {
  const round = { "line-join": "round", "line-cap": "round" };
  setLayer(map, "sr-fence", fc(d.market?.fence ? [{ type: "Feature", geometry: d.market.fence, properties: {} }] : []), [{ id: "sr-fence-l", type: "line", paint: { "line-color": mark.depot, "line-width": 1.5, "line-dasharray": [3, 2] } }]);
  setLayer(map, "sr-plan", routeLine(d), [{ id: "sr-plan-l", type: "line", paint: { "line-color": mark.chain, "line-width": 2.5, "line-dasharray": [2, 1.5] } }]);
  setLayer(map, "sr-path", visitedLine(d), [{ id: "sr-path-l", type: "line", layout: round, paint: { "line-color": mark.visited, "line-width": 4 } }, arrowLayer("sr-path-a", mark.visited)]);
  setLayer(map, "sr-walk", pathLine(d.path), [{ id: "sr-walk-l", type: "line", layout: round, paint: { "line-color": walked, "line-width": 4 } }, arrowLayer("sr-walk-a", walked)]);
  setLayer(map, "sr-start", startPoint(startOf(d)), [{ id: "sr-start-c", type: "circle", paint: { "circle-radius": 9, "circle-color": mark.depot, "circle-stroke-color": chrome.markerStroke, "circle-stroke-width": 2 } }, nameLayer("sr-start-t", 1.3)]);
  const st = ["get", "st"];
  setLayer(map, "sr-shops", routeShops(d.shops), [
    { id: "sr-shops-r", type: "circle", filter: ["==", st, "next"], paint: { "circle-radius": 17, "circle-color": mark.dealer, "circle-opacity": 0.35 } },
    { id: "sr-shops-c", type: "circle", paint: { "circle-radius": 11, "circle-color": ["match", st, "ordered", mark.visited, "open", mark.live, "no_order", mark.depot, ["case", ["==", ["get", "m"], 1], MOVED, mark.pending]], "circle-stroke-color": chrome.markerStroke, "circle-stroke-width": 2 } },
    { id: "sr-shops-n", type: "symbol", layout: { "text-field": ["get", "n"], "text-size": 11, "text-font": ["Noto Sans Regular"], "text-allow-overlap": true }, paint: { "text-color": chrome.markerStroke } },
    nameLayer("sr-shops-t", 1.3),
  ]);
}

/** The salesman: a dot, and an arrow in the direction of travel once it is known. */
export function hereLayers(id: string, color: string, stroke: string) {
  return [
    { id: `${id}-r`, type: "circle", paint: { "circle-radius": 20, "circle-color": color, "circle-opacity": 0.25 } },
    { id: `${id}-a`, type: "symbol", filter: ["has", "deg"], layout: { "text-field": "▲", "text-size": 20, "text-font": ["Noto Sans Regular"], "text-offset": [0, -0.95], "text-rotate": ["get", "deg"], "text-rotation-alignment": "map", "text-allow-overlap": true, "text-ignore-placement": true }, paint: { "text-color": color, "text-halo-color": stroke, "text-halo-width": 1.5 } },
    { id: `${id}-c`, type: "circle", paint: { "circle-radius": 8, "circle-color": color, "circle-stroke-color": stroke, "circle-stroke-width": 3 } },
  ];
}
export const hereAt = (p: { lon: number; lat: number } | null, deg?: number | null) =>
  fc(p ? [{ type: "Feature", geometry: { type: "Point", coordinates: [p.lon, p.lat] }, properties: deg == null ? {} : { deg } }] : []);
