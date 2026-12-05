import type { LatLng } from '@/shared/api/generated/model'

const BD = { south: 20.5, north: 26.7, west: 88, east: 92.8 }
const LATIN = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
}

/** Reads "23.7808, 90.4070" (Latin or Bangla digits). Returns null when it is not a point in Bangladesh. */
export function parseCoordinates(text: string): LatLng | null {
  const latin = text.replace(/[০-৯]/g, (d) => LATIN[d as keyof typeof LATIN])
  const match = /^\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(latin)
  if (!match) return null
  const lat = Number(match[1])
  const lng = Number(match[2])
  return lat >= BD.south && lat <= BD.north && lng >= BD.west && lng <= BD.east
    ? { lat, lng }
    : null
}
