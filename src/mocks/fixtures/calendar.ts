import type { Holiday } from '@/shared/api/generated/model'
import { addDays, addMonths, monthPeriod, weekday } from '@/shared/lib/dates'
import { scenarioIs } from '../scenarios'

/** Fixed so that every run, screenshot and test sees the same plan. */
export const businessDate = () => (scenarioIs('eid_in_m2') ? '2027-01-10' : '2026-12-06')
export const planMonth = (horizon: 'M1' | 'M2') =>
  addMonths(businessDate().slice(0, 7), horizon === 'M1' ? 1 : 2)
export const lastMonth = () => monthPeriod(addMonths(businessDate().slice(0, 7), -1))

export const holidays: Holiday[] = [
  {
    id: 'hol-1',
    name: 'Victory Day',
    nameBn: 'বিজয় দিবস',
    start: '2026-12-16',
    end: '2026-12-16',
    tentative: false,
  },
  {
    id: 'hol-2',
    name: 'Shab-e-Barat',
    nameBn: 'শবে বরাত',
    start: '2027-01-24',
    end: '2027-01-24',
    tentative: true,
  },
  {
    id: 'hol-3',
    name: 'Language Martyrs’ Day',
    nameBn: 'শহীদ দিবস ও আন্তর্জাতিক মাতৃভাষা দিবস',
    start: '2027-02-21',
    end: '2027-02-21',
    tentative: false,
  },
  {
    id: 'hol-4',
    name: 'Eid-ul-Fitr',
    nameBn: 'ঈদুল ফিতর',
    start: '2027-03-09',
    end: '2027-03-12',
    tentative: true,
  },
  {
    id: 'hol-5',
    name: 'Independence Day',
    nameBn: 'স্বাধীনতা দিবস',
    start: '2027-03-26',
    end: '2027-03-26',
    tentative: false,
  },
  {
    id: 'hol-6',
    name: 'Pohela Boishakh',
    nameBn: 'পহেলা বৈশাখ',
    start: '2027-04-14',
    end: '2027-04-14',
    tentative: false,
  },
]

export const isDayOff = (date: string) =>
  weekday(date) === 5 || holidays.some((h) => h.start <= date && date <= h.end)

export function workingDays(from: string, to: string): string[] {
  const days: string[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) if (!isDayOff(d)) days.push(d)
  return days
}

const EPOCH = Date.UTC(2026, 0, 1)
export const dayNumber = (iso: string) => (Date.parse(`${iso}T00:00:00Z`) - EPOCH) / 86_400_000
