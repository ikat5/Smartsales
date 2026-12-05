import { Link } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ForecastDetail as Detail, Horizon } from '@/shared/api/generated/model'
import { NumberWithMeta } from '@/shared/components/NumberWithMeta'
import { Panel } from '@/shared/components/Panel'
import { QueryView } from '@/shared/components/states'
import { useFormat } from '@/shared/i18n/useFormat'
import { buttonVariants } from '@/shared/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group'
import { useForecast } from '../api'
import { fanRows } from '../lib/fan'
import { AccuracyTable } from './AccuracyTable'
import { FanChart } from './FanChart'

export function ForecastDetail({ productId }: { productId: string }) {
  return (
    <QueryView query={useForecast(productId)}>{(detail) => <View detail={detail} />}</QueryView>
  )
}

function View({ detail }: { detail: Detail }) {
  const { t } = useTranslation(['forecast', 'common'])
  const f = useFormat()
  const [pastHorizon, setPastHorizon] = useState<Horizon>('M1')
  const rows = useMemo(() => fanRows(detail, pastHorizon), [detail, pastHorizon])
  const { product, m1, m2 } = detail
  const name = f.pick(product.name, product.nameBn)
  const holidays = [...m1.holidayEffects, ...m2.holidayEffects]
  const months = [m1, m2].flatMap((forecast) => {
    const point = forecast.points.find((p) => p.actual === undefined)
    if (!point) return []
    const same = (m: { period: { start: string } }) => m.period.start === point.period.start
    return [
      {
        forecast,
        point,
        approved: detail.approvedTargets.find(same),
        feasible: detail.feasibleProduction.find(same),
      },
    ]
  })
  return (
    <div className="min-w-0 space-y-4">
      <Panel
        title={name}
        description={`${product.sku} · ${product.category}`}
        actions={
          <Link
            to="/forecast/production"
            search={{ q: product.sku }}
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            {t('openProduction')}
          </Link>
        }
      >
        <h3 className="font-medium">{t('numbersTitle')}</h3>
        <p className="text-xs text-muted-foreground">{t('numbersHelp')}</p>
        <div className="mt-3 divide-y">
          {months.map(({ forecast, point, approved, feasible }) => (
            <section
              key={forecast.horizon}
              aria-label={f.period(point.period)}
              className="grid gap-4 py-4 first:pt-0 last:pb-0 sm:grid-cols-3"
            >
              <NumberWithMeta
                value={point.p50}
                unit={product.unit}
                type="forecast"
                period={point.period}
                source={{ kind: 'model', ref: forecast.modelVersion }}
                range={{ p10: point.p10, p50: point.p50, p90: point.p90 }}
              />
              {approved && <NumberWithMeta {...approved} />}
              {feasible && <NumberWithMeta {...feasible} />}
            </section>
          ))}
        </div>
      </Panel>
      <Panel title={t('chartTitle')}>
        <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
          <span id="past-horizon">{t('horizon')}</span>
          <ToggleGroup
            aria-labelledby="past-horizon"
            size="sm"
            variant="outline"
            value={[pastHorizon]}
            onValueChange={([v]) => v && setPastHorizon(v as Horizon)}
          >
            <ToggleGroupItem value="M1">{t('horizonM1')}</ToggleGroupItem>
            <ToggleGroupItem value="M2">{t('horizonM2')}</ToggleGroupItem>
          </ToggleGroup>
        </div>
        <FanChart rows={rows} productName={name} unit={product.unit} />
      </Panel>
      <div className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]">
        <Panel title={t('accuracyTitle')} description={t('accuracyHelp')}>
          <AccuracyTable detail={detail} />
        </Panel>
        <Panel title={t('holidays')}>
          {holidays.length === 0 ? (
            <p className="text-muted-foreground">{t('noHolidays')}</p>
          ) : (
            <ul className="space-y-1.5">
              {holidays.map((h) => (
                <li key={`${h.name}${h.period.start}`}>
                  {t('holidayEffect', {
                    name: f.pick(h.name, h.nameBn),
                    p: f.signed(h.effectPct / 100, { style: 'percent', maximumFractionDigits: 0 }),
                  })}
                  <span className="block text-xs text-muted-foreground">
                    {h.period.start === h.period.end
                      ? f.date(h.period.start)
                      : `${f.date(h.period.start)} – ${f.date(h.period.end)}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  )
}
