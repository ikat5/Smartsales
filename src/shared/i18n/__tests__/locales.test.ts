import { expect, it } from 'vitest'
import { localeResources } from '@/test-utils'
import { NAMESPACES } from '../namespaces'

function flatten(value: unknown, prefix = ''): [string, string][] {
  if (typeof value === 'string') return [[prefix, value]]
  return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) =>
    flatten(v, prefix ? `${prefix}.${k}` : k),
  )
}

const placeholders = (text: string) => (text.match(/\{\{\w+\}\}/g) ?? []).sort()

it.each(NAMESPACES)('%s has the same keys and placeholders in Bangla and English', (namespace) => {
  const { en, bn } = localeResources()
  const english = new Map(flatten(en?.[namespace] ?? {}))
  const bangla = new Map(flatten(bn?.[namespace] ?? {}))
  expect([...bangla.keys()].sort()).toEqual([...english.keys()].sort())
  for (const [key, text] of english) {
    expect(placeholders(bangla.get(key) ?? ''), key).toEqual(placeholders(text))
    expect(bangla.get(key), key).not.toBe('')
  }
})
