import { Link } from '@tanstack/react-router'
import { LockIcon, LockOpenIcon, TriangleAlertIcon, UserRoundIcon } from 'lucide-react'
import { lazy, Suspense, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { useSelection } from '@/entities/plan/selection'
import { useConfig } from '@/entities/session/session'
import { Can } from '@/entities/session/PermissionGate'
import { useById, useSalesmen, useTerritories } from '@/entities/territory/territory'
import {
  LocationStatus,
  ShopImportance,
  type Shop,
  type Territory,
} from '@/shared/api/generated/model'
import { FilterBar, SearchFilter, SelectFilter } from '@/shared/components/FilterBar'
import { KpiCard } from '@/shared/components/KpiCard'
import { PageHeader } from '@/shared/components/PageHeader'
import { ReasonDialog } from '@/shared/components/ReasonDialog'
import { SelectMenu } from '@/shared/components/SelectMenu'
import { QueryView } from '@/shared/components/states'
import { StatusPill } from '@/shared/components/StatusPill'
import { useFormat } from '@/shared/i18n/useFormat'
import { DataTable, type Column } from '@/shared/table/DataTable'
import { Alert, AlertDescription } from '@/shared/ui/alert'
import { Button, buttonVariants } from '@/shared/ui/button'
import { Skeleton } from '@/shared/ui/skeleton'
import { useTerritory, useTerritoryShops, useUpdateTerritories } from '../api'
import type { TerritoryShopsSearch } from '../model'
import { SelectionActions } from './SelectionActions'
import { ShopDrawer } from './ShopDrawer'

const TerritoryMap = lazy(() => import('./TerritoryMap'))
const ALL_LAYERS = { borders: true, shops: true, labels: true }
const ignore = () => {}

interface TerritoryPageProps {
  territoryId: string
  search: TerritoryShopsSearch
  onSearch: (search: TerritoryShopsSearch) => void
}

export function TerritoryPage({ territoryId, ...rest }: TerritoryPageProps) {
  return (
    <QueryView query={useTerritory(territoryId)}>
      {(territory) => <TerritoryView key={territory.id} territory={territory} {...rest} />}
    </QueryView>
  )
}

function TerritoryView({
  territory,
  search,
  onSearch,
}: { territory: Territory } & Omit<TerritoryPageProps, 'territoryId'>) {
  const { t } = useTranslation(['territories', 'common'])
  const f = useFormat()
  const { planVersionId } = useSelection()
  const { businessDate } = useConfig()
  const territories = useTerritories(planVersionId).data ?? []
  const salesmen = useSalesmen().data
  const salesman = useById(salesmen)(territory.salesmanId)
  const { query, source } = useTerritoryShops(territory.id, search)
  const update = useUpdateTerritories()
  const [dialog, setDialog] = useState<'lock' | 'salesman' | null>(null)
  const [nextSalesman, setNextSalesman] = useState('')
  const [selected, setSelected] = useState<ReadonlyMap<string, Shop>>(new Map())
  const [openShop, setOpenShop] = useState<string>()
  const filters = useMemo(() => ({ territoryId: territory.id }), [territory.id])
  const highlighted = useMemo(() => [...selected.values()], [selected])

  const columns = useMemo(
    (): Column<Shop>[] => [
      {
        id: 'shop',
        header: t('detail.shop'),
        width: 240,
        cell: (s) => (
          <>
            <span className="block truncate font-medium">{f.pick(s.name, s.nameBn)}</span>
            <span className="text-xs text-muted-foreground">{s.code}</span>
          </>
        ),
      },
      {
        id: 'importance',
        header: t('shop.importance'),
        cell: (s) => t(`common:importance.${s.importance}`),
        width: 110,
      },
      {
        id: 'visits',
        header: t('shop.visits'),
        cell: (s) => f.number(s.visitFrequencyPerMonth),
        width: 110,
        align: 'end',
      },
      {
        id: 'type',
        header: t('shop.type'),
        cell: (s) => t(`common:shopType.${s.type}`),
        width: 120,
      },
      {
        id: 'location',
        header: t('detail.location'),
        cell: (s) => t(`common:locationStatus.${s.locationStatus}`),
        width: 130,
      },
    ],
    [t, f],
  )

  const shift = salesman?.shiftMinutes ?? 480
  const { medianDayMinutes, worstDayMinutes, visitsPerWeek } = territory.workload
  const save = (change: { locked?: boolean; salesmanId?: string; reason: string }) =>
    update.mutate(
      { ids: [territory.id], change },
      {
        onSuccess: () => {
          toast.success(t('detail.saved'))
          setDialog(null)
        },
      },
    )
  const set = (patch: Partial<TerritoryShopsSearch>) => onSearch({ ...search, ...patch })

  return (
    <>
      <PageHeader
        title={
          <span className="flex items-center gap-2.5">
            <span
              aria-hidden
              className="size-4 rounded-[3px] ring-1 ring-foreground/20"
              style={{ background: territory.color }}
            />
            {territory.name}
            <StatusPill>{territory.locked ? t('locked') : t('unlocked')}</StatusPill>
          </span>
        }
        description={salesman ? `${t('detail.salesman')}: ${salesman.name}` : t('noSalesman')}
        actions={
          <>
            {salesman && (
              <Link
                to="/beats/calendar"
                search={{ salesman: salesman.id, start: businessDate }}
                className={buttonVariants({ variant: 'outline' })}
              >
                {t('detail.routes')}
              </Link>
            )}
            <Can permission="territory.edit">
              <Button variant="outline" onClick={() => setDialog('salesman')}>
                <UserRoundIcon />
                {t('detail.changeSalesman')}
              </Button>
              <Button variant="outline" onClick={() => setDialog('lock')}>
                {territory.locked ? <LockOpenIcon /> : <LockIcon />}
                {territory.locked ? t('detail.unlock') : t('detail.lock')}
              </Button>
            </Can>
          </>
        }
      />
      {medianDayMinutes > shift && (
        <Alert className="mb-4 border-warning/40 bg-warning-surface">
          <TriangleAlertIcon />
          <AlertDescription className="text-foreground">
            {t('overShift', { shift: f.duration(shift) })}. {t('balance.infeasibleHelp')}
          </AlertDescription>
        </Alert>
      )}
      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          [t('detail.shops'), f.number(territory.shopCount)],
          [t('medianDay'), f.duration(medianDayMinutes)],
          [t('worstDay'), f.duration(worstDayMinutes)],
          [t('visitsPerWeek'), f.number(visitsPerWeek)],
        ].map(([label, value]) => (
          <KpiCard key={label} title={label ?? ''}>
            <p className="text-2xl font-semibold tabular-nums">{value}</p>
          </KpiCard>
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <div className="h-80 xl:h-[34rem]">
          <Suspense fallback={<Skeleton className="size-full" />}>
            <TerritoryMap
              territories={territories.length > 0 ? territories : [territory]}
              selectedId={territory.id}
              filters={filters}
              shown={ALL_LAYERS}
              highlighted={highlighted}
              onTerritory={ignore}
              onShop={setOpenShop}
            />
          </Suspense>
        </div>
        <section className="flex min-w-0 flex-col">
          <FilterBar active={Object.values(search).some(Boolean)} onClear={() => onSearch({})}>
            <SearchFilter
              label={t('detail.search')}
              value={search.q}
              onChange={(q) => set({ q })}
            />
            <SelectFilter
              label={t('shop.importance')}
              value={search.importance}
              onChange={(importance) => set({ importance })}
              options={Object.values(ShopImportance).map((v) => ({
                value: v,
                label: t(`common:importance.${v}`),
              }))}
            />
            <SelectFilter
              label={t('detail.location')}
              value={search.location}
              onChange={(location) => set({ location })}
              options={Object.values(LocationStatus).map((v) => ({
                value: v,
                label: t(`common:locationStatus.${v}`),
              }))}
            />
          </FilterBar>
          {selected.size > 0 && (
            <div className="mb-3 flex flex-wrap items-center gap-3 rounded-md border bg-accent px-3 py-2">
              <p role="status" className="font-medium">
                {t('selection.count', { n: f.number(selected.size) })}
              </p>
              <SelectionActions
                shops={highlighted}
                territories={territories}
                onDone={() => setSelected(new Map())}
              />
              <Button size="sm" variant="ghost" onClick={() => setSelected(new Map())}>
                {t('selection.clear')}
              </Button>
            </div>
          )}
          <QueryView query={query}>
            {() => (
              <DataTable
                label={t('detail.shops')}
                columns={columns}
                source={source}
                getRowId={(s) => s.id}
                rowName={(s) => f.pick(s.name, s.nameBn)}
                onOpenRow={(s) => setOpenShop(s.id)}
                selection={{
                  ids: new Set(selected.keys()),
                  onToggle: (shop, on) => {
                    const next = new Map(selected)
                    if (on) next.set(shop.id, shop)
                    else next.delete(shop.id)
                    setSelected(next)
                  },
                }}
                className="h-[30rem]"
              />
            )}
          </QueryView>
        </section>
      </div>
      {openShop && (
        <ShopDrawer
          shopId={openShop}
          territories={territories}
          onClose={() => setOpenShop(undefined)}
        />
      )}

      <ReasonDialog
        open={dialog === 'lock'}
        onClose={() => setDialog(null)}
        title={t(territory.locked ? 'detail.unlockTitle' : 'detail.lockTitle', {
          name: territory.name,
        })}
        description={t('detail.lockHelp')}
        confirmLabel={territory.locked ? t('detail.unlock') : t('detail.lock')}
        pending={update.isPending}
        onConfirm={(reason) => save({ locked: !territory.locked, reason })}
      />
      <ReasonDialog
        open={dialog === 'salesman'}
        onClose={() => setDialog(null)}
        title={t('detail.changeSalesman')}
        description={t('detail.swapHelp')}
        confirmLabel={t('common:save')}
        pending={update.isPending}
        ready={nextSalesman !== ''}
        onConfirm={(reason) => save({ salesmanId: nextSalesman, reason })}
      >
        <SelectMenu
          label={t('detail.salesman')}
          value={nextSalesman}
          onChange={setNextSalesman}
          options={(salesmen ?? [])
            .filter((s) => s.id !== territory.salesmanId)
            .map((s) => ({ value: s.id, label: s.name }))}
          className="w-full"
        />
      </ReasonDialog>
    </>
  )
}
