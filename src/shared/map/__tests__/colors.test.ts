import { expect, it } from 'vitest'
import { densityColor } from '../colors'

it.each(['light', 'dark'] as const)(
  'preserves at least 75 percent of the basemap beneath every density level in %s mode',
  (theme) => {
    for (const share of [0, 0.05, 0.25, 0.5, 1]) {
      const alpha = densityColor(share, theme)[3] / 255
      expect(1 - alpha).toBeGreaterThanOrEqual(0.75)
      expect(alpha).toBeGreaterThan(0)
    }
    // Density still uses different hues for sparse and busy areas.
    expect(densityColor(0, theme).slice(0, 3)).not.toEqual(densityColor(1, theme).slice(0, 3))
  },
)
