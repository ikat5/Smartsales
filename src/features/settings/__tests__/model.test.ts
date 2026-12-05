import { describe, expect, it } from 'vitest'
import { holidayErrors, userForm, wholeNumberIn } from '../model'

describe('userForm', () => {
  const base = { name: 'Rina', email: 'rina@demo.bd', all: false, territories: ['ter-1'] }
  const problems = (v: object) =>
    userForm.safeParse({ ...base, roles: ['salesman'], ...v }).error?.issues.map((i) => i.message)

  it('accepts a salesman with chosen territories and a planner with all of them', () => {
    expect(problems({})).toBeUndefined()
    expect(problems({ roles: ['planner'], all: true, territories: [] })).toBeUndefined()
  })
  it('never lets a salesman see every territory', () => {
    expect(problems({ all: true })).toEqual(['salesmanScope'])
  })
  it('needs a role and a territory', () => {
    expect(problems({ roles: [], territories: [] })).toContain('rolesError')
    expect(problems({ territories: [] })).toEqual(['scopeError'])
  })
})

it('reads whole numbers inside the limits, in either script', () => {
  expect(wholeNumberIn('৪৮০', [60, 720])).toBe(480)
  expect(wholeNumberIn('59', [60, 720])).toBeNull()
  expect(wholeNumberIn('', [0, 5])).toBeNull()
})

it('checks holiday names and the order of dates', () => {
  const h = { name: 'Eid', nameBn: 'ঈদ', start: '2027-03-09', end: '2027-03-12', tentative: true }
  expect(holidayErrors(h)).toEqual({ name: false, dates: false })
  expect(holidayErrors({ ...h, nameBn: ' ', end: '2027-03-01' })).toEqual({
    name: true,
    dates: true,
  })
})
