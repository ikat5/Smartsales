// Distinct colours for territories (colour-blind friendly first, then extras).
export const PALETTE = ["#0072b2", "#e69f00", "#009e73", "#cc79a7", "#d55e00", "#56b4e9", "#7f3c8d", "#11a579", "#e73f74", "#3969ac", "#f2b701", "#80ba5a", "#008695", "#cf1c90", "#4b4b8f"];
export const colourFor = (ids: string[]) => Object.fromEntries(ids.map((id, i) => [id, PALETTE[i % PALETTE.length]]));
