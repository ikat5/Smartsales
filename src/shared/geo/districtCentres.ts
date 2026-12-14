import { useQuery } from '@tanstack/react-query'

export interface Centre {
  name: string
  lng: number
  lat: number
}

/** Middle of each district's bounding box: good enough to name the district a point falls near. */
export const useDistrictCentres = () =>
  useQuery({
    queryKey: ['static', 'district-centres'],
    staleTime: Infinity,
    queryFn: async (): Promise<Centre[]> => {
      const geo = (await import('./bd-districts.json')).default as {
        features: { properties: { name: string }; geometry: { coordinates: unknown } }[]
      }
      return geo.features.map((f) => {
        const xs: number[] = []
        const ys: number[] = []
        const walk = (v: unknown) => {
          if (Array.isArray(v) && typeof v[0] === 'number') {
            xs.push(v[0])
            ys.push(v[1] as number)
          } else if (Array.isArray(v)) v.forEach(walk)
        }
        walk(f.geometry.coordinates)
        return {
          name: f.properties.name,
          lng: (Math.min(...xs) + Math.max(...xs)) / 2,
          lat: (Math.min(...ys) + Math.max(...ys)) / 2,
        }
      })
    },
  })

export function nearest(centres: readonly Centre[], lng: number, lat: number): string {
  let best = ''
  let gap = Infinity
  for (const c of centres) {
    const d = (c.lng - lng) ** 2 + (c.lat - lat) ** 2
    if (d < gap) [best, gap] = [c.name, d]
  }
  return best
}
