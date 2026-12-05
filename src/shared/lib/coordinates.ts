import type { LatLng } from '@/shared/api/generated/model'
import { toLatinDigits } from './format'

const BD = { south: 20.5, north: 26.7, west: 88, east: 92.8 }

/** Reads "23.7808, 90.4070" (Latin or Bangla digits). Returns null when it is not a point in Bangladesh. */
export function parseCoordinates(text: string): LatLng | null {
  const latin = toLatinDigits(text)
  const match = /^\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(latin)
  if (!match) return null
  const lat = Number(match[1])
  const lng = Number(match[2])
  return lat >= BD.south && lat <= BD.north && lng >= BD.west && lng <= BD.east
    ? { lat, lng }
    : null
}
