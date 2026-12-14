import { expect, it } from 'vitest'
import { placeName } from '../places'

const words = { factory: 'Factory', distributor: 'Distributor', returns: 'Returns from' }

it('names planner codes in plain words', () => {
  expect(placeName('factory', words)).toBe('Factory')
  expect(placeName('org_16', words)).toBe('Distributor 16')
  expect(placeName('returns org_39', words)).toBe('Returns from Distributor 39')
  expect(placeName('Dhaka hub', words)).toBe('Dhaka hub')
})
