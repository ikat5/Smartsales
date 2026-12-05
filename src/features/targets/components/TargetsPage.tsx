import { CalculatorIcon } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useJobTray } from '@/entities/job/job'
import { useSelection } from '@/entities/plan/selection'
import { Can } from '@/entities/session/PermissionGate'
import { useMe } from '@/entities/session/session'
import { useSalesmen, useTerritories } from '@/entities/territory/territory'
import {
  Confidence,
  ReviewStatus,
  TargetFlag,
  TargetLevel,
  type NumberType,
  type Period,
  type TargetRow,
} from '@/shared/api/generated/model'
import { ConfidenceChip } from '@/shared/components/ConfidenceChip'
import { FilterBar, SearchFilter, SelectFilter } from '@/shared/components/FilterBar'
import { NumberWithMeta } from '@/shared/components/NumberWithMeta'
import { PageHeader } from '@/shared/components/PageHeader'
import { ReasonDialog } from '@/shared/components/ReasonDialog'
import { SavedViews } from '@/shared/components/SavedViews'
import { EmptyState, QueryView } from '@/shared/components/states'
import { StatusPill } from '@/shared/components/StatusPill'
import { TypeBadge } from '@/shared/components/TypeBadge'
import { useFormat } from '@/shared/i18n/useFormat'
import { addMonths, monthPeriod } from '@/shared/lib/dates'
import { DataTable, type Column } from '@/shared/table/DataTable'
import { Button } from '@/shared/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group'
import { useAllocateTargets, useTargets } from '../api'
import { REVIEW_TONE, type TargetsSearch } from '../model'

interface TargetsPageProps {
  search: TargetsSearch
  onSearch: (search: TargetsSearch) => void
  onOpen: (targetId: string) => void
  openId?: string
  children?: ReactNode
}

export function TargetsPage({ search, onSearch, onOpen, openId, children }: TargetsPageProps) {
  const { t } = useTranslation(['targets', 'common'])
  const f = useFormat()
  const selection = useSelection()
  const me = useMe()
  const territories = useTerritories(selection.planVersionId).data ?? []
  const salesmen = useSalesmen().data ?? []
  const { query, source } = useTargets(selection, search)
  const level = search.level ?? 'shop'
  const [calculating, setCalculating] = useState(false)
  const allocate = useAllocateTargets()
  const track = useJobTray((s) => s.track)
  const period = monthPeriod(selection.month)
  const before =
    query.data?.items[0]?.target.actualLastPeriod?.period ??
    monthPeriod(addMonths(selection.month, -2))

  const columns = useMemo((): Column<TargetRow>[] => {
    const numberHeader = (type: NumberType, p: Period) => ({
      headerText: t(`common:numberType.${type}`),
      header: (
        <span className="inline-flex flex-col items-end">
          <TypeBadge type={type} />
          <span className="font-normal text-muted-foreground">
            {f.period(p)} · {t('common:unit.units')}
          </span>
        </span>
      ),
    })
    return [
      {
        id: 'name',
        header: t('name'),
        sortKey: 'name',
        width: 210,
        cell: (r) => (
          <>
            <span className="block truncate font-medium">{f.pick(r.name, r.nameBn)}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {r.code}
              {r.target.level === 'shop' && r.territory && ` · ${r.territory.name}`}
            </span>
          </>
        ),
      },
      {
        id: 'target',
        ...numberHeader('approved_target', period),
        sortKey: 'value',
        align: 'end',
        width: 150,
        cell: (r) => <NumberWithMeta {...r.target.final} variant="cell" className="font-medium" />,
      },
      {
        id: 'historical',
        ...numberHeader('historical_target', before),
        align: 'end',
        width: 140,
        cell: (r) =>
          r.target.historical ? (
            <NumberWithMeta {...r.target.historical} variant="cell" />
          ) : (
            <span className="text-muted-foreground">–</span>
          ),
      },
      {
        id: 'actual',
        ...numberHeader('actual_sales', before),
        align: 'end',
        width: 140,
        cell: (r) =>
          r.target.actualLastPeriod ? (
            <NumberWithMeta {...r.target.actualLastPeriod} variant="cell" />
          ) : (
            '–'
          ),
      },
      {
        id: 'change',
        header: <span title={t('changeHelp')}>{t('change')}</span>,
        headerText: t('change'),
        sortKey: 'change',
        align: 'end',
        width: 120,
        cell: ({ target: { final, actualLastPeriod } }) =>
          actualLastPeriod && actualLastPeriod.value > 0
            ? f.signed(final.value / actualLastPeriod.value - 1, {
                style: 'percent',
                maximumFractionDigits: 0,
              })
            : '–',
      },
      {
        id: 'confidence',
        header: t('confidence'),
        width: 110,
        cell: (r) => <ConfidenceChip level={r.target.confidence} short />,
      },
      {
        id: 'review',
        header: t('review'),
        width: 190,
        cell: ({ target }) => (
          <span className="flex flex-wrap gap-1">
            <StatusPill tone={REVIEW_TONE[target.reviewStatus]}>
              {t(`common:reviewStatus.${target.reviewStatus}`)}
            </StatusPill>
            {target.flags
              .filter((x) => x !== 'overridden' && x !== 'few_similar_shops')
              .map((x) => (
                <StatusPill key={x} tone={x === 'infeasible' ? 'danger' : 'warning'}>
                  {t(`flag.${x}`)}
                </StatusPill>
              ))}
          </span>
        ),
      },
    ]
    // Periods are rebuilt every render; their start dates are what changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, f, period.start, before.start])

  const set = (patch: Partial<TargetsSearch>) => onSearch({ ...search, ...patch })
  const { level: _level, sort: _sort, ...filters } = search
  const options = <T extends string>(values: Record<string, T>, label: (v: T) => string) =>
    Object.values(values).map((value) => ({ value, label: label(value) }))

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title={t('title')}
        description={t('description', { month: f.period(period) })}
        actions={
          <Can permission="target.override">
            <Button variant="outline" onClick={() => setCalculating(true)}>
              <CalculatorIcon />
              {t('calculate')}
            </Button>
          </Can>
        }
      />
      <FilterBar
        active={Object.values(filters).some(Boolean)}
        onClear={() => onSearch({ level: search.level, sort: search.sort })}
        trailing={
          <SavedViews
            page={`${me.tenantId}/targets`}
            current={search}
            onApply={(view) => onSearch(view)}
          />
        }
      >
        <ToggleGroup
          aria-label={t('level.label')}
          variant="outline"
          value={[level]}
          onValueChange={([next]) =>
            next &&
            set({ level: next === 'shop' ? undefined : (next as TargetLevel), sort: undefined })
          }
        >
          {Object.values(TargetLevel).map((l) => (
            <ToggleGroupItem key={l} value={l} className="bg-card">
              {t(`level.${l}`)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <SearchFilter label={t('search')} value={search.q} onChange={(q) => set({ q })} />
        {territories.length > 1 && (
          <SelectFilter
            label={t('territory')}
            value={search.territory}
            onChange={(territory) => set({ territory })}
            options={territories.map((x) => ({ value: x.id, label: x.name }))}
          />
        )}
        {level === 'shop' && (
          <>
            {salesmen.length > 1 && (
              <SelectFilter
                label={t('salesman')}
                value={search.salesman}
                onChange={(salesman) => set({ salesman })}
                options={salesmen.map((x) => ({ value: x.id, label: x.name }))}
              />
            )}
            <SelectFilter
              label={t('flagLabel')}
              value={search.flag}
              onChange={(flag) => set({ flag })}
              options={options(TargetFlag, (v) => t(`flag.${v}`))}
            />
            <SelectFilter
              label={t('review')}
              value={search.review}
              onChange={(review) => set({ review })}
              options={options(ReviewStatus, (v) => t(`common:reviewStatus.${v}`))}
            />
          </>
        )}
        <SelectFilter
          label={t('confidence')}
          value={search.confidence}
          onChange={(confidence) => set({ confidence })}
          options={options(Confidence, (v) => t(`common:confidenceShort.${v}`))}
        />
      </FilterBar>
      <QueryView query={query}>
        {() => (
          <DataTable
            label={t('title')}
            columns={columns}
            source={source}
            getRowId={(r) => r.target.id}
            rowName={(r) => f.pick(r.name, r.nameBn)}
            onOpenRow={(r) => onOpen(r.target.id)}
            activeRowId={openId}
            sort={search.sort}
            onSort={
              level === 'shop' ? (sort) => set({ sort: sort as TargetsSearch['sort'] }) : undefined
            }
            rowHeight={48}
            className="min-h-80 flex-1"
            empty={<EmptyState title={t('emptyTitle')}>{t('empty')}</EmptyState>}
          />
        )}
      </QueryView>
      {children}
      <ReasonDialog
        open={calculating}
        onClose={() => setCalculating(false)}
        title={t('calculateTitle')}
        description={t('calculateHelp')}
        confirmLabel={t('calculate')}
        pending={allocate.isPending}
        onConfirm={(reason) =>
          allocate.mutate(
            { data: { reason } },
            {
              onSuccess: ({ jobId }) => {
                track(jobId)
                setCalculating(false)
              },
            },
          )
        }
      />
    </div>
  )
}
