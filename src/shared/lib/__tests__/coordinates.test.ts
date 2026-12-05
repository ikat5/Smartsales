import { expect, it } from 'vitest'
import { parseCoordinates } from '../coordinates'

it.each([
  ['23.7808, 90.4070', { lat: 23.7808, lng: 90.407 }],
  [' ২৩.৭৮, ৯০.৪০ ', { lat: 23.78, lng: 90.4 }],
  ['90.4070, 23.7808', null],
  ['23.78', null],
  ['51.5, -0.12', null],
  ['abc', null],
])('%s', (text, expected) => {
  expect(parseCoordinates(text)).toEqual(expected)
})
