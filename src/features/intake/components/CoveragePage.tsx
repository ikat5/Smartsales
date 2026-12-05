import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import type { CoverageRow } from '@/shared/api/generated/model'
import { KpiCard } from '@/shared/components/KpiCard'
import { PageHeader } from '@/shared/components/PageHeader'
import { Panel } from '@/shared/components/Panel'
import { QueryView } from '@/shared/components/states'
import { useFormat } from '@/shared/i18n/useFormat'
import { buttonVariants } from '@/shared/ui/button'
import { useCoverage } from '../api'

function CoverageTable({
  rows,
  label,
  nameOf,
}: {
  rows: CoverageRow[]
  label: string
  nameOf: (key: string) => string
}) {
  const { t } = useTranslation('intake')
  const f = useFormat()
  const worst = Math.max(...rows.map((r) => r.missing / r.total))
  return (
    <div role="region" aria-label={label} tabIndex={0} className="max-h-[32rem] overflow-auto">
      <table className="w-full">
        <thead className="sticky top-0 bg-card text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="px-4 py-1.5 text-left font-medium">
              {t('group')}
            </th>
            <th scope="col" className="px-2 py-1.5 text-right font-medium">
              {t('totalShops')}
            </th>
            <th scope="col" className="px-2 py-1.5 text-right font-medium">
              {t('suspect')}
            </th>
            <th scope="col" className="px-2 py-1.5 text-right font-medium">
              {t('missing')}
            </th>
            <th scope="col" className="w-2/5 px-4 py-1.5 text-left font-medium">
              {t('missingShare')}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const share = r.missing / r.total
            return (
              <tr key={r.key} className="border-t">
                <th scope="row" className="px-4 py-1.5 text-left font-normal">
                  {nameOf(r.key)}
                </th>
                <td className="px-2 text-right">{f.number(r.total)}</td>
                <td className="px-2 text-right">{f.number(r.suspect)}</td>
                <td className="px-2 text-right">{f.number(r.missing)}</td>
                <td className="px-4">
                  <span className="flex items-center gap-2">
                    <span
                      aria-hidden
                      className="h-2 rounded-r-sm bg-primary"
                      style={{ width: `${(share / worst) * 70}%` }}
                    />
                    {f.percent(share, 1)}
                  </span>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export function CoveragePage() {
  const { t } = useTranslation(['intake', 'common'])
  const f = useFormat()
  const query = useCoverage()
  return (
    <QueryView query={query}>
      {(c) => (
        <>
          <PageHeader
            title={t('coverageTitle')}
            description={t('coverageDescription', { date: f.date(c.asOf) })}
            actions={
              <Link
                to="/data/manual-queue"
                search={{ reason: 'missing_location' }}
                className={buttonVariants()}
              >
                {t('openQueue')}
              </Link>
            }
          />
          <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard title={t('totalShops')}>
              <p className="text-2xl font-semibold tabular-nums">{f.number(c.total)}</p>
            </KpiCard>
            {(['ok', 'missing', 'suspect'] as const).map((k) => (
              <KpiCard key={k} title={t(k === 'ok' ? 'located' : k)}>
                <p className="text-2xl font-semibold tabular-nums">{f.number(c[k])}</p>
                <p className="text-xs text-muted-foreground">
                  {t('ofAll', { p: f.percent(c[k] / c.total, 1) })}
                </p>
              </KpiCard>
            ))}
          </div>
          <div className="grid items-start gap-4 xl:grid-cols-[3fr_2fr]">
            <Panel title={t('byDistrict')} description={t('byDistrictHelp')} flush>
              <CoverageTable rows={c.byDistrict} label={t('byDistrict')} nameOf={f.district} />
            </Panel>
            <Panel title={t('byType')} flush>
              <CoverageTable
                rows={c.byType}
                label={t('byType')}
                nameOf={(k) => t(`common:shopType.${k as 'grocery'}`)}
              />
            </Panel>
          </div>
        </>
      )}
    </QueryView>
  )
}
