import { screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import type { Measured } from '@/shared/api/generated/model'
import { renderApp } from '@/test-utils'
import { NumberWithMeta } from '../NumberWithMeta'

const forecast: Measured = {
  value: 1327,
  unit: 'cartons',
  type: 'forecast',
  period: { start: '2027-01-01', end: '2027-01-31', grain: 'month' },
  source: { kind: 'model', ref: 'demand-lgbm' },
  range: { p10: 1203, p50: 1327, p90: 1448 },
  confidence: 'low',
}

it('writes out value, unit, type, period, source, range and confidence', async () => {
  const { container } = await renderApp(<NumberWithMeta {...forecast} />)
  for (const part of [
    '1,330',
    'cartons',
    'Forecast',
    'Jan 2027',
    'Model: demand-lgbm',
    '1,200–1,450',
    'Low confidence',
  ]) {
    expect(container).toHaveTextContent(part)
  }
})

it('keeps every digit of a measured number and of an exact forecast', async () => {
  const { container, unmount } = await renderApp(<NumberWithMeta {...forecast} exact />)
  expect(container).toHaveTextContent('1,327')
  unmount()
  const actual = await renderApp(
    <NumberWithMeta {...forecast} type="actual_sales" range={undefined} />,
  )
  expect(actual.container).toHaveTextContent('1,327')
  expect(actual.container).toHaveTextContent('Actual sales')
})

it('carries the metadata in table cells for screen readers', async () => {
  await renderApp(<NumberWithMeta {...forecast} variant="cell" />)
  expect(screen.getByText(/Forecast · Jan 2027 · cartons · Model: demand-lgbm/)).toBeInTheDocument()
})

it('uses Bangla words and digits', async () => {
  const { container } = await renderApp(<NumberWithMeta {...forecast} />, 'bn')
  expect(container).toHaveTextContent('১,৩৩০')
  expect(container).toHaveTextContent('কার্টন')
  expect(container).toHaveTextContent('১,২০০–১,৪৫০')
  expect(container).toHaveTextContent('কম নির্ভরযোগ্য')
})
