import type { Theme } from "./theme";

// Distinct colours for territories (colour-blind friendly first, then extras).
export const PALETTE = ["#0072b2", "#e69f00", "#009e73", "#cc79a7", "#d55e00", "#56b4e9", "#7f3c8d", "#11a579", "#e73f74", "#3969ac", "#f2b701", "#80ba5a", "#008695", "#cf1c90", "#4b4b8f"];
export const PALETTE_DARK = ["#56B4E9", "#E69F00", "#2FD6A6", "#E6A3C8", "#FF8A4C", "#9FD8F5", "#B38AD6", "#4FD1A5", "#FF7AA3", "#8FB0E8", "#F2C94C", "#A6D98A", "#3FC6D6", "#FF6EC7", "#A3A3E6"];
export const paletteFor = (t: Theme) => (t === "dark" ? PALETTE_DARK : PALETTE);
export const colourFor = (ids: string[], t: Theme = "light") => {
  const p = paletteFor(t);
  return Object.fromEntries(ids.map((id, i) => [id, p[i % p.length]]));
};
