import { describe, expect, it } from 'vitest'
import {
  formatClock,
  formatDuration,
  formatMoney,
  formatNumber,
  formatPercent,
  formatPeriod,
  formatRange,
  formatSigned,
  roundEstimate,
  type FormatContext,
  parseWholeNumber,
} from '../format'

const en: FormatContext = { language: 'en', digits: 'latn' }
const bn: FormatContext = { language: 'bn', digits: 'beng' }

describe('format', () => {
  it('groups thousands in English and lakh/crore in Bangla', () => {
    expect(formatNumber(719817, en)).toBe('719,817')
    expect(formatNumber(719817, bn)).toBe('৭,১৯,৮১৭')
    expect(formatNumber(12345678, bn)).toBe('১,২৩,৪৫,৬৭৮')
  })
  it('keeps digits independent of language', () => {
    expect(formatNumber(719817, { language: 'bn', digits: 'latn' })).toBe('7,19,817')
    expect(formatNumber(719817, { language: 'en', digits: 'beng' })).toBe('৭১৯,৮১৭')
  })
  it('shows ranges with an en dash and no false precision', () => {
    expect(formatRange(1203.6, 1448, en)).toBe('1,200–1,450')
    expect(roundEstimate(12837)).toBe(12800)
    expect(roundEstimate(0)).toBe(0)
  })
  it('uses crore and lakh for money', () => {
    expect(formatMoney(124_000_000, en)).toBe('৳12.4 crore')
    expect(formatMoney(320_000, bn)).toBe('৳৩.২ লাখ')
    expect(formatMoney(8500, en)).toBe('৳8,500')
  })
  it('formats durations', () => {
    expect(formatDuration(465, en)).toBe('7 h 45 min')
    expect(formatDuration(480, en)).toBe('8 h')
    expect(formatDuration(0, en)).toBe('0 min')
    expect(formatDuration(59.7, en)).toBe('1 h')
  })
  it('formats percentages and signed values', () => {
    expect(formatPercent(0.183, en)).toBe('18%')
    expect(formatSigned(5, en)).toBe('+5')
    expect(formatSigned(-5, en)).toBe('-5')
    expect(formatSigned(0, en)).toBe('0')
  })
  it('names months, months ranges and days', () => {
    expect(formatPeriod({ start: '2027-01-01', end: '2027-01-31', grain: 'month' }, en)).toBe(
      'Jan 2027',
    )
    expect(formatPeriod({ start: '2027-01-01', end: '2027-02-28', grain: 'month' }, en)).toBe(
      'Jan 2027 – Feb 2027',
    )
    expect(formatPeriod({ start: '2026-12-06', end: '2026-12-06', grain: 'day' }, en)).toBe(
      '6 Dec 2026',
    )
    expect(formatPeriod({ start: '2027-01-01', end: '2027-01-31', grain: 'month' }, bn)).toContain(
      '২০২৭',
    )
  })
  it('keeps clock times in Dhaka time', () => {
    expect(formatClock('14:05', en)).toBe('14:05')
    expect(formatClock('16:41', bn)).toBe('বিকাল ৪:৪১')
  })
})

describe('parseWholeNumber', () => {
  it.each([
    ['1200', 1200],
    ['1,20,000', 120000],
    ['১,২০০', 1200],
    ['0', 0],
    ['', null],
    ['-5', null],
    ['1.5', null],
    ['12abc', null],
  ])('%s', (text, expected) => {
    expect(parseWholeNumber(text)).toBe(expected)
  })
})
