import { Link } from '@tanstack/react-router'
import { cn } from 'cn'
import { CircleCheckIcon, TriangleAlertIcon } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useSelection } from '@/entities/plan/selection'
import {
  FairnessDimension,
  type FairnessReport,
  type ShopType,
  type UrbanRural,
} from '@/shared/api/generated/model'
import { PageHeader } from '@/shared/components/PageHeader'
import { QueryView } from '@/shared/components/states'
import { StatusPill } from '@/shared/components/StatusPill'
import { useFormat } from '@/shared/i18n/useFormat'
import { DataTable, type Column } from '@/shared/table/DataTable'
import { localRows } from '@/shared/table/usePagedRows'
import { Alert, AlertDescription, AlertTitle } from '@/shared/ui/alert'
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group'
import { useFairness } from '../api'
import { judge, type JudgedRow } from '../model'

interface FairnessPageProps {
  by: FairnessDimension
  onBy: (by: FairnessDimension) => void
}

export function FairnessPage({ by, onBy }: FairnessPageProps) {
  const { t } = useTranslation('reports')
  const { planVersionId } = useSelection()
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title={t('fairness.title')}
        description={t('fairness.description')}
        actions={
          <Link to="/targets" className="text-primary underline underline-offset-4">
            {t('fairness.openTargets')}
          </Link>
        }
      />
      <ToggleGroup
        aria-label={t('fairness.dimension.label')}
        variant="outline"
        className="mb-3"
        value={[by]}
        onValueChange={([v]) => v && onBy(v as FairnessDimension)}
      >
        {Object.values(FairnessDimension).map((d) => (
          <ToggleGroupItem key={d} value={d} className="bg-card">
            {t(`fairness.dimension.${d}`)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <QueryView query={useFairness(planVersionId, by)}>
        {(report) => <Report report={report} />}
      </QueryView>
    </div>
  )
}

function Report({ report }: { report: FairnessReport }) {
  const { t } = useTranslation(['reports', 'common'])
  const f = useFormat()
  const { dimension, tolerance, overallTargetToActual } = report
  const rows = useMemo(() => judge(report), [report])
  const flagged = rows.filter((r) => r.verdict !== 'normal').length
  const scale = Math.max(tolerance * 1.5, ...rows.map((r) => Math.abs(r.difference)))

  const columns = useMemo((): Column<JudgedRow>[] => {
    const groupName = (group: string) => {
      if (dimension === 'district') return f.district(group)
      return dimension === 'shop_type'
        ? t(`common:shopType.${group as ShopType}`)
        : t(`common:urbanRural.${group as UrbanRural}`)
    }
    return [
      {
        id: 'group',
        header: t(`fairness.dimension.${dimension}`),
        width: 160,
        cell: (r) => <span className="font-medium">{groupName(r.group)}</span>,
      },
      {
        id: 'shops',
        header: t('fairness.shops'),
        width: 80,
        align: 'end',
        cell: (r) => f.number(r.shops),
      },
      {
        id: 'ratio',
        header: t('fairness.ratio'),
        width: 120,
        align: 'end',
        cell: (r) => f.percent(r.targetToActual),
      },
      {
        id: 'difference',
        header: t('fairness.difference'),
        width: 240,
        cell: (r) => (
          <span className="flex w-full items-center gap-2">
            <span className="w-12 shrink-0 text-right">
              {f.signed(r.difference, { style: 'percent', maximumFractionDigits: 0 })}
            </span>
            <span aria-hidden className="relative h-5 flex-1">
              <span
                className="absolute inset-y-0 bg-muted"
                style={{
                  left: `${50 - (tolerance / scale) * 50}%`,
                  width: `${(tolerance / scale) * 100}%`,
                }}
              />
              <span className="absolute inset-y-0 left-1/2 w-px bg-muted-foreground/50" />
              <span
                className={cn(
                  'absolute top-1/2 size-2.5 -translate-1/2 rounded-full ring-2 ring-card',
                  r.verdict === 'normal' ? 'bg-muted-foreground' : 'bg-warning',
                )}
                style={{ left: `${50 + (r.difference / scale) * 48}%` }}
              />
            </span>
          </span>
        ),
      },
      {
        id: 'verdict',
        header: t('fairness.verdict'),
        width: 150,
        cell: (r) =>
          r.verdict === 'normal' ? (
            <span className="text-muted-foreground">{t('fairness.normal')}</span>
          ) : (
            <StatusPill tone="warning">{t(`fairness.${r.verdict}`)}</StatusPill>
          ),
      },
      {
        id: 'low',
        header: t('fairness.low'),
        width: 110,
        align: 'end',
        cell: (r) => f.percent(r.lowConfidenceShare),
      },
      {
        id: 'override',
        header: t('fairness.override'),
        width: 110,
        align: 'end',
        cell: (r) => f.percent(r.overrideShare),
      },
      {
        id: 'wape',
        header: t('fairness.wape'),
        width: 100,
        align: 'end',
        cell: (r) => f.percent(r.wape),
      },
    ]
  }, [t, f, dimension, tolerance, scale])

  return (
    <>
      <Alert className={cn('mb-3', flagged > 0 && 'border-warning/40 bg-warning-surface')}>
        {flagged > 0 ? <TriangleAlertIcon /> : <CircleCheckIcon />}
        <AlertTitle>
          {flagged > 0
            ? t('fairness.flagged', { n: f.number(flagged), all: f.number(rows.length) })
            : t('fairness.noneFlagged', { all: f.number(rows.length) })}
        </AlertTitle>
        <AlertDescription className="text-foreground">
          {t('fairness.overallHelp', {
            p: f.percent(overallTargetToActual),
            tolerance: f.percent(tolerance),
          })}{' '}
          {flagged > 0 && t('fairness.flaggedHelp')}
        </AlertDescription>
      </Alert>
      <DataTable
        label={t('fairness.title')}
        columns={columns}
        source={localRows(rows)}
        getRowId={(r) => r.group}
        rowName={(r) => r.group}
        rowHeight={40}
        className="min-h-60 flex-1"
      />
    </>
  )
}
