import { expect, it } from 'vitest'
import { cn } from '../cn'

it('lets the last conflicting utility win', () => {
  expect(cn('p-2', false, 'p-4')).toBe('p-4')
})
