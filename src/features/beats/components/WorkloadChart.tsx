import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import type { WorkloadRow } from '@/shared/api/generated/model'
import { useFormat } from '@/shared/i18n/useFormat'

/** A table whose middle column is drawn: the numbers stay readable without seeing the bars. */
export function WorkloadChart({ rows }: { rows: readonly WorkloadRow[] }) {
  const { t } = useTranslation('beats')
  const f = useFormat()
  const sorted = [...rows].sort((a, b) => b.medianDayMinutes - a.medianDayMinutes)
  const max = Math.max(...rows.map((r) => Math.max(r.worstDayMinutes, r.shiftMinutes))) * 1.03
  const at = (minutes: number) => `${(minutes / max) * 100}%`
  return (
    <div className="rounded-md border bg-card">
      <ul aria-hidden className="flex flex-wrap gap-x-5 gap-y-1 border-b px-4 py-2 text-xs">
        <li className="flex items-center gap-1.5">
          <span className="h-2.5 w-5 rounded-r-sm bg-primary" />
          {t('usualDay')}
        </li>
        <li className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full border-2 border-foreground bg-card" />
          {t('worstDay')}
        </li>
        <li className="flex items-center gap-1.5">
          <span className="h-3.5 w-0.5 bg-destructive" />
          {t('shift')}
        </li>
      </ul>
      <div role="region" aria-label={t('workloadTitle')} tabIndex={0} className="overflow-x-auto">
        <table className="w-full min-w-3xl">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-4 py-2 text-left font-medium">
                {t('salesman')}
              </th>
              <th scope="col" className="w-2/5 py-2 text-left font-medium">
                {t('workingDay')}
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                {t('usualDay')}
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                {t('worstDay')}
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                {t('travelPerDay')}
              </th>
              <th scope="col" className="px-4 py-2 text-right font-medium">
                {t('visitsPerWeek')}
              </th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => {
              const over = r.medianDayMinutes > r.shiftMinutes
              return (
                <tr key={r.salesman.id} className="border-t">
                  <th scope="row" className="px-4 py-1.5 text-left font-normal whitespace-nowrap">
                    <Link
                      to="/beats/calendar"
                      search={{ salesman: r.salesman.id }}
                      className="rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {r.salesman.name}
                    </Link>
                  </th>
                  <td>
                    <div aria-hidden className="relative h-5">
                      <span
                        className={
                          over
                            ? 'absolute top-1 h-3 rounded-r-sm bg-warning'
                            : 'absolute top-1 h-3 rounded-r-sm bg-primary'
                        }
                        style={{ width: at(r.medianDayMinutes) }}
                      />
                      <span
                        className="absolute inset-y-0 w-0.5 bg-destructive"
                        style={{ left: at(r.shiftMinutes) }}
                      />
                      <span
                        className="absolute top-1/2 size-2.5 -translate-1/2 rounded-full border-2 border-foreground bg-card"
                        style={{ left: at(r.worstDayMinutes) }}
                      />
                    </div>
                  </td>
                  <td
                    className={
                      over
                        ? 'px-3 text-right font-medium whitespace-nowrap text-warning'
                        : 'px-3 text-right whitespace-nowrap'
                    }
                  >
                    {f.duration(r.medianDayMinutes)}
                    {over && <span className="block text-xs">{t('overShift')}</span>}
                  </td>
                  <td className="px-3 text-right whitespace-nowrap">
                    {f.duration(r.worstDayMinutes)}
                  </td>
                  <td className="px-3 text-right whitespace-nowrap">
                    {f.duration(r.travelMinutesPerDay)}
                  </td>
                  <td className="px-4 text-right">{f.number(r.visitsPerWeek)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
