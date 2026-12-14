import { expect, it } from 'vitest'
import { nearest } from '../districtCentres'

it('names the closest district centre', () => {
  const centres = [
    { name: 'Dhaka', lng: 90.4, lat: 23.8 },
    { name: 'Chittagong', lng: 91.8, lat: 22.4 },
  ]
  expect(nearest(centres, 91.7, 22.3)).toBe('Chittagong')
  expect(nearest(centres, 90.3, 23.9)).toBe('Dhaka')
})
