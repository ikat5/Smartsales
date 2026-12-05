export type Rgba = [number, number, number, number]

export function hexToRgba(hex: string, alpha = 255): Rgba {
  const n = Number.parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, alpha]
}

/** One hue, light to dark (dark theme: dark to light), so "more" always stands out from the ground. */
const DENSITY = {
  light: ['#cfe8e5', '#93c9c4', '#4fa39d', '#17776f', '#06453f'],
  dark: ['#1d4642', '#2a6f69', '#3f9a92', '#73c6be', '#c0efe9'],
} as const

export const densityRamp = (theme: 'light' | 'dark') => DENSITY[theme]

/** Square-root scale: Dhaka has about 20 times the shops of a hill district and would otherwise flatten the rest. */
export function densityColor(share: number, theme: 'light' | 'dark'): Rgba {
  const ramp = DENSITY[theme]
  const step = Math.min(ramp.length - 1, Math.floor(Math.sqrt(share) * ramp.length))
  // A light tint preserves the roads and labels baked into the street tiles below.
  return hexToRgba(ramp[step] ?? ramp[0], 48)
}
