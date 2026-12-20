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
