import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { Horizon, ScenarioKind, type ForecastScenario } from '@/shared/api/generated/model'
import { NumberWithMeta } from '@/shared/components/NumberWithMeta'
import { PageHeader } from '@/shared/components/PageHeader'
import { Panel } from '@/shared/components/Panel'
import { QueryView } from '@/shared/components/states'
import { useFormat, useLanguage } from '@/shared/i18n/useFormat'
import { buttonVariants } from '@/shared/ui/button'
import { useScenarios } from '../api'

export function ScenariosPage() {
  const { t } = useTranslation('forecast')
  return (
    <>
      <PageHeader title={t('scenariosTitle')} description={t('scenariosDescription')} />
      <QueryView query={useScenarios()}>
        {(scenarios) => (
          <div className="grid gap-4 xl:grid-cols-2">
            {Object.values(Horizon).map((month) => (
              <MonthPanel key={month} scenarios={scenarios.filter((s) => s.month === month)} />
            ))}
          </div>
        )}
      </QueryView>
    </>
  )
}

function MonthPanel({ scenarios }: { scenarios: readonly ForecastScenario[] }) {
  const { t } = useTranslation('forecast')
  const f = useFormat()
  const language = useLanguage()
  const first = scenarios[0]
  if (!first) return null
  const max = Math.max(...scenarios.map((s) => s.demand.value))
  return (
    <Panel title={f.period(first.demand.period)} description={t('netHelp')}>
      <div className="divide-y">
        {Object.values(ScenarioKind).map((kind) => {
          const s = scenarios.find((x) => x.scenario === kind)
          if (!s) return null
          const name = t(`scenario.${kind}`)
          const numbers = [
            { label: t('demand'), measure: s.demand },
            { label: t('net'), measure: s.netRequirement },
          ]
          return (
            <section key={kind} aria-label={name} className="py-4 first:pt-1 last:pb-0">
              <div className="mb-2 flex items-baseline justify-between gap-3">
                <h3 className="font-medium">{name}</h3>
                <Link
                  to="/forecast/production"
                  search={{ scenario: kind }}
                  aria-label={t('openScenario', { name })}
                  className={buttonVariants({ variant: 'link', size: 'sm' })}
                >
                  {t('openProduction')}
                </Link>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                {numbers.map(({ label, measure }) => (
                  <div key={label}>
                    <h4 className="text-xs text-muted-foreground">{label}</h4>
                    <NumberWithMeta {...measure} />
                    <span
                      aria-hidden
                      className="mt-2 block h-2 rounded-r-sm bg-nt-forecast"
                      style={{ width: `${(measure.value / max) * 100}%` }}
                    />
                  </div>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                {t('assumption')}: {s.assumption[language]}
              </p>
            </section>
          )
        })}
      </div>
    </Panel>
  )
}
