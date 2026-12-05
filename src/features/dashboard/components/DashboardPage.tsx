import { Link, type LinkProps } from '@tanstack/react-router'
import {
  ChevronRightIcon,
  CircleCheckIcon,
  ClipboardCheckIcon,
  ClockAlertIcon,
  GaugeIcon,
  ListTodoIcon,
  MapPinOffIcon,
  RouteOffIcon,
  type LucideIcon,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { usePlans } from '@/entities/plan/plan'
import { useSelection } from '@/entities/plan/selection'
import type { Overview } from '@/shared/api/generated/model'
import { KpiCard } from '@/shared/components/KpiCard'
import { NumberWithMeta } from '@/shared/components/NumberWithMeta'
import { PageHeader } from '@/shared/components/PageHeader'
import { Panel } from '@/shared/components/Panel'
import { QueryView } from '@/shared/components/states'
import { useFormat } from '@/shared/i18n/useFormat'
import { monthPeriod } from '@/shared/lib/dates'
import { useOverview } from '../api'
import { SalesTrend } from './SalesTrend'

interface Task {
  key: string
  icon: LucideIcon
  title: string
  help: string
  link: LinkProps
}

function useTasks(o: Overview): Task[] {
  const { t } = useTranslation('dashboard')
  const f = useFormat()
  const waiting = usePlans().data?.find((p) => p.status === 'pending_approval')
  const tasks: (Task | false | undefined)[] = [
    o.planAwaitingApproval &&
      waiting && {
        key: 'approval',
        icon: ClipboardCheckIcon,
        title: t('task.approval'),
        help: t('task.approvalHelp'),
        link: { to: '/plans/$planId/approve', params: { planId: waiting.id } },
      },
    o.lowConfidenceTargets > 0 && {
      key: 'low',
      icon: GaugeIcon,
      title: t('task.low', { n: f.number(o.lowConfidenceTargets) }),
      help: t('task.lowHelp'),
      link: { to: '/targets', search: { confidence: 'low' } },
    },
    o.pendingTargets > 0 && {
      key: 'pending',
      icon: ListTodoIcon,
      title: t('task.pending', { n: f.number(o.pendingTargets) }),
      help: t('task.pendingHelp'),
      link: { to: '/targets', search: { review: 'pending' } },
    },
    o.overShiftSalesmen > 0 && {
      key: 'overShift',
      icon: ClockAlertIcon,
      title: t('task.overShift', { n: f.number(o.overShiftSalesmen) }),
      help: t('task.overShiftHelp'),
      link: { to: '/beats/workload' },
    },
    o.deferredVisits > 0 && {
      key: 'deferred',
      icon: RouteOffIcon,
      title: t('task.deferred', { n: f.number(o.deferredVisits) }),
      help: t('task.deferredHelp'),
      link: { to: '/beats/deferred' },
    },
    o.locationCoverage < 1 && {
      key: 'location',
      icon: MapPinOffIcon,
      title: t('task.location', { p: f.percent(1 - o.locationCoverage) }),
      help: t('task.locationHelp'),
      link: { to: '/data/coverage' },
    },
  ]
  return tasks.filter((x) => Boolean(x)) as Task[]
}

export function DashboardPage() {
  const { t } = useTranslation('dashboard')
  const f = useFormat()
  const selection = useSelection()
  return (
    <>
      <PageHeader
        title={t('title')}
        description={t('description', { month: f.period(monthPeriod(selection.month)) })}
      />
      <QueryView query={useOverview(selection)}>{(data) => <View overview={data} />}</QueryView>
    </>
  )
}

function View({ overview }: { overview: Overview }) {
  const { t } = useTranslation('dashboard')
  const { t: common } = useTranslation()
  const tasks = useTasks(overview)
  const numbers = [
    overview.approvedTarget,
    overview.forecast,
    overview.feasibleProduction,
    overview.actualSales,
  ]
  return (
    <div className="grid items-start gap-4 xl:grid-cols-[2fr_3fr]">
      <Panel title={t('todo')} flush>
        {tasks.length === 0 ? (
          <p className="flex items-center gap-2 border-t p-4 text-muted-foreground">
            <CircleCheckIcon aria-hidden className="size-4 text-success" />
            {t('todoEmpty')}
          </p>
        ) : (
          <ul className="divide-y border-t">
            {tasks.map(({ key, icon: Icon, title, help, link }) => (
              <li key={key}>
                <Link
                  {...link}
                  className="flex items-start gap-3 px-4 py-3 outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                >
                  <Icon
                    aria-hidden
                    className="mt-0.5 size-4 shrink-0 text-primary"
                    strokeWidth={1.75}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{title}</span>
                    <span className="block text-xs text-muted-foreground">{help}</span>
                  </span>
                  <ChevronRightIcon
                    aria-hidden
                    className="size-4 shrink-0 self-center text-muted-foreground"
                  />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <div className="min-w-0 space-y-4">
        <section aria-labelledby="numbers">
          <h2 id="numbers" className="font-semibold">
            {t('numbers')}
          </h2>
          <p className="mb-2 text-xs text-muted-foreground">{t('numbersHelp')}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {numbers.map((m) => (
              <KpiCard key={m.type} title={common(`numberType.${m.type}`)}>
                <NumberWithMeta {...m} />
              </KpiCard>
            ))}
          </div>
        </section>
        <Panel title={t('trend')}>
          <SalesTrend trend={overview.trend} />
        </Panel>
      </div>
    </div>
  )
}
