import { cn } from 'cn'
import { ArrowLeftRightIcon } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { usePlans } from '@/entities/plan/plan'
import { PlanDiffKind, type PlanDiff, type PlanDiffRow } from '@/shared/api/generated/model'
import { PageHeader } from '@/shared/components/PageHeader'
import { Panel } from '@/shared/components/Panel'
import { SelectMenu } from '@/shared/components/SelectMenu'
import { QueryView } from '@/shared/components/states'
import { useFormat } from '@/shared/i18n/useFormat'
import { DataTable, type Column } from '@/shared/table/DataTable'
import { localRows } from '@/shared/table/usePagedRows'
import { Button } from '@/shared/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group'
import { usePlanDiff } from '../api'
import { KpiCompare } from './KpiCompare'

interface VersionDiffProps {
  baseId: string
  otherId: string
  kind: PlanDiffKind
  onVersions: (baseId: string, otherId: string) => void
  onKind: (kind: PlanDiffKind) => void
}

export function VersionDiff({ baseId, otherId, kind, onVersions, onKind }: VersionDiffProps) {
  const { t } = useTranslation('plans')
  const f = useFormat()
  const options = (usePlans().data ?? []).map((p) => ({
    value: p.id,
    label: `v${f.number(p.number)} · ${p.name}`,
  }))
  return (
    <>
      <PageHeader title={t('diff.title')} description={t('diff.description')} />
      <div className="mb-4 flex flex-wrap items-end gap-2">
        <SelectMenu
          label={t('diff.base')}
          value={baseId}
          onChange={(id) => onVersions(id, otherId)}
          options={options}
          className="w-72"
        />
        <Button
          variant="outline"
          size="icon"
          aria-label={t('diff.swap')}
          onClick={() => onVersions(otherId, baseId)}
        >
          <ArrowLeftRightIcon />
        </Button>
        <SelectMenu
          label={t('diff.other')}
          value={otherId}
          onChange={(id) => onVersions(baseId, id)}
          options={options}
          className="w-72"
        />
      </div>
      <QueryView query={usePlanDiff(baseId, otherId)}>
        {(diff) => (
          <div className="grid items-start gap-4 xl:grid-cols-[2fr_3fr]">
            <Panel title={t('diff.summary')}>
              <KpiCompare base={diff.base} other={diff.other} />
            </Panel>
            <Rows diff={diff} kind={kind} onKind={onKind} />
          </div>
        )}
      </QueryView>
    </>
  )
}

const share = (r: PlanDiffRow) => (r.after - r.before) / Math.max(1, r.before)

function Rows({
  diff,
  kind,
  onKind,
}: { diff: PlanDiff } & Pick<VersionDiffProps, 'kind' | 'onKind'>) {
  const { t } = useTranslation('plans')
  const f = useFormat()
  const rows = useMemo(
    () =>
      diff.rows
        .filter((r) => r.kind === kind && r.before !== r.after)
        .sort((a, b) => Math.abs(share(b)) - Math.abs(share(a))),
    [diff, kind],
  )
  const largest = rows[0] ? Math.abs(share(rows[0])) : 1
  const { base, other } = diff
  const columns = useMemo((): Column<PlanDiffRow>[] => {
    const header = (n: number) => (
      <span>
        v{f.number(n)}{' '}
        <span className="block font-normal text-muted-foreground">{t(`diff.unit.${kind}`)}</span>
      </span>
    )
    return [
      { id: 'name', header: t('diff.name'), width: 190, cell: (r) => r.entity.name },
      {
        id: 'before',
        header: header(base.number),
        width: 95,
        align: 'end',
        cell: (r) => f.number(r.before),
      },
      {
        id: 'after',
        header: header(other.number),
        width: 95,
        align: 'end',
        cell: (r) => <strong className="font-medium">{f.number(r.after)}</strong>,
      },
      {
        id: 'change',
        header: t('diff.change'),
        width: 210,
        cell: (r) => (
          <span className="flex w-full items-center gap-2">
            <span className="w-14 shrink-0 text-right">
              {f.signed(share(r), { style: 'percent', maximumFractionDigits: 1 })}
            </span>
            <span aria-hidden className="relative h-4 flex-1">
              <span className="absolute inset-y-0 left-1/2 w-px bg-border" />
              <span
                className={cn(
                  'absolute inset-y-0.5',
                  share(r) > 0
                    ? 'left-1/2 rounded-r-sm bg-primary'
                    : 'right-1/2 rounded-l-sm bg-warning',
                )}
                style={{ width: `${(Math.abs(share(r)) / largest) * 50}%` }}
              />
            </span>
          </span>
        ),
      },
    ]
  }, [t, f, kind, base.number, other.number, largest])
  return (
    <div className="min-w-0">
      <ToggleGroup
        aria-label={t('diff.kind.label')}
        variant="outline"
        className="mb-2"
        value={[kind]}
        onValueChange={([v]) => v && onKind(v as PlanDiffKind)}
      >
        {Object.values(PlanDiffKind).map((k) => (
          <ToggleGroupItem key={k} value={k} className="bg-card">
            {t(`diff.kind.${k}`)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <DataTable
        label={t(`diff.kind.${kind}`)}
        columns={columns}
        source={localRows(rows)}
        getRowId={(r) => r.entity.id}
        rowName={(r) => r.entity.name}
        rowHeight={40}
        className="h-[calc(100dvh-16rem)] min-h-80"
        empty={<p className="p-8 text-center text-muted-foreground">{t('diff.none')}</p>}
      />
    </div>
  )
}
