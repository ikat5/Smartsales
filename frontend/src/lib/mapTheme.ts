// Map raster paint, chrome and choropleth ramps for both themes (SALESGATE.md 5.6).
import type { Theme } from "./theme";

export function rasterPaint(t: Theme): Record<string, number> {
  return t === "dark"
    ? {
        "raster-saturation": -1,
        "raster-opacity": 0.55,
        "raster-brightness-min": 1,
        "raster-brightness-max": 0,
        "raster-contrast": -0.15,
      }
    : {
        "raster-saturation": -0.5,
        "raster-opacity": 0.9,
        "raster-brightness-min": 0,
        "raster-brightness-max": 1,
        "raster-contrast": 0,
      };
}

export function mapChrome(t: Theme): { bg: string; label: string; halo: string; markerStroke: string } {
  return t === "dark"
    ? { bg: "#0C193B", label: "#F6F8FB", halo: "#0C193B", markerStroke: "#0C193B" }
    : { bg: "#F6F8FB", label: "#0C193B", halo: "#FFFFFF", markerStroke: "#FFFFFF" };
}

export const RAMP = ["#f7fcf5", "#c7e9c0", "#74c476", "#31a354", "#006d2c"];
export const RAMP_DARK = ["#16254A", "#12403A", "#1A5A4C", "#237A66", "#34D399"];
export const rampFor = (t: Theme) => (t === "dark" ? RAMP_DARK : RAMP);
