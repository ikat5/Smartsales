import { expect, it } from 'vitest'
import { safeRedirect } from '../lib/redirect'

it.each([
  [undefined, '/'],
  ['https://evil.test/', '/'],
  ['//evil.test/x', '/'],
  ['/\\evil.test', '/'],
  ['javascript:alert(1)', '/'],
  ['/targets?confidence=low#top', '/targets?confidence=low#top'],
])('%s becomes %s', (input, expected) => {
  expect(safeRedirect(input)).toBe(expected)
})
