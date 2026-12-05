import { expect, it } from 'vitest'
import { fieldChanges } from '../lib/changes'

it('lists only fields that differ, for objects, plain values and missing sides', () => {
  expect(fieldChanges({ value: 50, locked: false }, { value: 45, locked: false })).toEqual([
    { field: 'value', before: '50', after: '45' },
  ])
  expect(fieldChanges(undefined, { roles: ['manager'] })).toEqual([
    { field: 'roles', before: undefined, after: '["manager"]' },
  ])
  expect(fieldChanges('a', 'b')).toEqual([{ field: 'value', before: 'a', after: 'b' }])
  expect(fieldChanges(undefined, null)).toEqual([])
})
