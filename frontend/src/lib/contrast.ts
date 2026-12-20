const HEX = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function linear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance of "#RGB" or "#RRGGBB". Throws on anything else. */
export function luminance(hex: string): number {
  const m = HEX.exec(hex);
  if (!m) throw new Error(`Expected "#RGB" or "#RRGGBB", got "${hex}"`);
  const raw = m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1];
  const r = linear(parseInt(raw.slice(0, 2), 16));
  const g = linear(parseInt(raw.slice(2, 4), 16));
  const b = linear(parseInt(raw.slice(4, 6), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two hex colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const RGB_COMMA = /^rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)(?:\s*,\s*([0-9.]+%?))?\s*\)$/i;
const RGB_SPACE = /^rgba?\(\s*([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)(?:\s*\/\s*([0-9.]+%?))?\s*\)$/i;

/** Parses "rgb(r, g, b)", "rgba(r, g, b, a)" and the space syntax "rgb(r g b / a)"; null for anything else. */
export function parseRgb(css: string): { r: number; g: number; b: number; a: number } | null {
  const s = css.trim();
  if (s.toLowerCase() === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  const m = RGB_COMMA.exec(s) ?? RGB_SPACE.exec(s);
  if (!m) return null;
  const r = Number(m[1]);
  const g = Number(m[2]);
  const b = Number(m[3]);
  const a = m[4] === undefined ? 1 : m[4].endsWith("%") ? Number(m[4].slice(0, -1)) / 100 : Number(m[4]);
  if (![r, g, b, a].every(Number.isFinite)) return null;
  return { r, g, b, a };
}

/** Blends a translucent colour over an opaque one; returns "#rrggbb". */
export function composite(
  top: { r: number; g: number; b: number; a: number },
  under: { r: number; g: number; b: number },
): string {
  const ch = (t: number, u: number) =>
    Math.max(0, Math.min(255, Math.round(t * top.a + u * (1 - top.a))))
      .toString(16)
      .padStart(2, "0");
  return `#${ch(top.r, under.r)}${ch(top.g, under.g)}${ch(top.b, under.b)}`;
}

/** 3.0 for large text (≥ 24 px, or ≥ 18.66 px and weight ≥ 700), else 4.5. */
export function minContrast(fontPx: number, weight: number): number {
  return fontPx >= 24 || (fontPx >= 18.66 && weight >= 700) ? 3 : 4.5;
}
