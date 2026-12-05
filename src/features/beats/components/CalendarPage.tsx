import { ChevronLeftIcon, ChevronRightIcon, RouteIcon } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Can } from '@/entities/session/PermissionGate'
import { useConfig } from '@/entities/session/session'
import { useSalesmen } from '@/entities/territory/territory'
import { PageHeader } from '@/shared/components/PageHeader'
import { SelectMenu } from '@/shared/components/SelectMenu'
import { EmptyState, QueryView } from '@/shared/components/states'
import { useFormat } from '@/shared/i18n/useFormat'
import { addDays, startOfWeek } from '@/shared/lib/dates'
import { Button } from '@/shared/ui/button'
import { useBeats } from '../api'
import type { CalendarSearch } from '../model'
import { BeatCalendar } from './BeatCalendar'
import { OptimizeDialog } from './OptimizeDialog'

const DAYS = 28

interface CalendarPageProps {
  search: CalendarSearch
  onSearch: (patch: Partial<CalendarSearch>) => void
}

export function CalendarPage({ search, onSearch }: CalendarPageProps) {
  const { t } = useTranslation('beats')
  const f = useFormat()
  const { businessDate } = useConfig()
  const salesmen = useSalesmen()
  const salesman = salesmen.data?.find((s) => s.id === search.salesman) ?? salesmen.data?.[0]
  const start = startOfWeek(search.start ?? businessDate)
  const end = addDays(start, DAYS - 1)
  const beats = useBeats(salesman?.id, start, end)
  const [optimizing, setOptimizing] = useState(false)
  return (
    <>
      <PageHeader
        title={t('calendarTitle')}
        description={t('calendarDescription')}
        actions={
          salesman && (
            <Can permission="beat.optimize">
              <Button onClick={() => setOptimizing(true)}>
                <RouteIcon />
                {t('optimize')}
              </Button>
            </Can>
          )
        }
      />
      <QueryView query={salesmen}>
        {(list) =>
          salesman ? (
            <>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                {list.length > 1 && (
                  <SelectMenu
                    label={t('salesman')}
                    hideLabel
                    value={salesman.id}
                    onChange={(id) => onSearch({ salesman: id })}
                    options={list.map((s) => ({ value: s.id, label: s.name }))}
                    className="w-56"
                  />
                )}
                <Button
                  variant="outline"
                  onClick={() => onSearch({ start: addDays(start, -DAYS) })}
                >
                  <ChevronLeftIcon />
                  {t('previousWeeks')}
                </Button>
                <Button variant="outline" onClick={() => onSearch({ start: undefined })}>
                  {t('today')}
                </Button>
                <Button variant="outline" onClick={() => onSearch({ start: addDays(start, DAYS) })}>
                  {t('nextWeeks')}
                  <ChevronRightIcon />
                </Button>
                <p className="ml-1 text-muted-foreground">
                  {f.date(start)} – {f.date(end)}
                </p>
              </div>
              <QueryView query={beats}>
                {(data) => (
                  <BeatCalendar
                    start={start}
                    days={DAYS}
                    today={businessDate}
                    salesman={salesman}
                    beats={data}
                  />
                )}
              </QueryView>
            </>
          ) : (
            <EmptyState title={t('noRoute')} />
          )
        }
      </QueryView>
      {optimizing && salesman && (
        <OptimizeDialog
          open
          onClose={() => setOptimizing(false)}
          salesman={salesman}
          firstDay={startOfWeek(addDays(businessDate, 7))}
        />
      )}
    </>
  )
}
