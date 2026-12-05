import { describe, expect, it } from 'vitest'
import { escapeCsvCell, toCsv } from '../csv'

describe('escapeCsvCell', () => {
  it.each(['=1+1', '+8801', '-5', '@SUM(A1)', '\tx', '\rx'])('neutralises %j', (value) => {
    expect(escapeCsvCell(value).replace(/^"/, '').startsWith("'")).toBe(true)
  })
  it('quotes separators, quotes and new lines', () => {
    expect(escapeCsvCell('a,b')).toBe('"a,b"')
    expect(escapeCsvCell('say "hi"')).toBe('"say ""hi"""')
    expect(escapeCsvCell('=HYPERLINK("http://x","y")')).toBe('"\'=HYPERLINK(""http://x"",""y"")"')
  })
  it('leaves ordinary text, numbers and empty values alone', () => {
    expect(escapeCsvCell('মায়ের দোয়া স্টোর')).toBe('মায়ের দোয়া স্টোর')
    expect(escapeCsvCell(42)).toBe('42')
    expect(escapeCsvCell(undefined)).toBe('')
  })
})

it('joins rows with CRLF', () => {
  expect(
    toCsv([
      ['a', 1],
      ['b', null],
    ]),
  ).toBe('a,1\r\nb,')
})
