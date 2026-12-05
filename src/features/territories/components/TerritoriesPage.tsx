import { LassoIcon, ScaleIcon } from 'lucide-react'
import { lazy, Suspense, useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useJobTray } from '@/entities/job/job'
import { useSelection } from '@/entities/plan/selection'
import { Can } from '@/entities/session/PermissionGate'
import { useTerritories } from '@/entities/territory/territory'
import { ShopStatus, ShopType, type SelectShopsResult } from '@/shared/api/generated/model'
import { SelectFilter } from '@/shared/components/FilterBar'
import { PageHeader } from '@/shared/components/PageHeader'
import { ReasonDialog } from '@/shared/components/ReasonDialog'
import { QueryView } from '@/shared/components/states'
import { useFormat } from '@/shared/i18n/useFormat'
import { LayerToggle } from '@/shared/map/LayerToggle'
import { Button } from '@/shared/ui/button'
import { Skeleton } from '@/shared/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs'
import { useRebalanceTerritories, useSelectShopsInPolygon } from '../api'
import type { TerritoriesSearch } from '../model'
import { BalanceScorecard } from './BalanceScorecard'
import { SelectionActions } from './SelectionActions'
import { ShopDrawer } from './ShopDrawer'
import { TerritoryList } from './TerritoryList'
import type { MapLayerKey } from './TerritoryMap'

// The map libraries are the heaviest code in the app; the list is usable before they arrive.
const TerritoryMap = lazy(() => import('./TerritoryMap'))

const NO_SHOPS: SelectShopsResult['shops'] = []
const LIST_PREVIEW = 100

interface TerritoriesPageProps {
  search: TerritoriesSearch
  onSearch: (patch: Partial<TerritoriesSearch>) => void
}

export function TerritoriesPage({ search, onSearch }: TerritoriesPageProps) {
  const { t } = useTranslation(['territories', 'common'])
  const f = useFormat()
  const { planVersionId } = useSelection()
  const query = useTerritories(planVersionId)
  const [tab, setTab] = useState<'list' | 'balance'>('list')
  const [shown, setShown] = useState<Record<MapLayerKey, boolean>>({
    borders: true,
    shops: true,
    labels: true,
  })
  const [drawing, setDrawing] = useState(false)
  const [rebalancing, setRebalancing] = useState(false)
  const select = useSelectShopsInPolygon()
  const rebalance = useRebalanceTerritories()
  const track = useJobTray((s) => s.track)

  const { type, status, territory, shop } = search
  const filters = useMemo(() => ({ type, status }), [type, status])
  const selectTerritory = useCallback(
    (id: string | undefined) => onSearch({ territory: id }),
    [onSearch],
  )
  const openShop = useCallback((id: string) => onSearch({ shop: id }), [onSearch])
  const selection = select.data

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title={t('title')}
        description={t('description')}
        actions={
          <Can permission="territory.edit">
            <Button variant="outline" onClick={() => setRebalancing(true)}>
              <ScaleIcon />
              {t('rebalance')}
            </Button>
          </Can>
        }
      />
      <QueryView query={query}>
        {(territories) => (
          <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[1fr_22rem]">
            <div className="flex min-h-96 min-w-0 flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <SelectFilter
                  label={t('filterType')}
                  value={type}
                  onChange={(v) => onSearch({ type: v })}
                  options={Object.values(ShopType).map((v) => ({
                    value: v,
                    label: t(`common:shopType.${v}`),
                  }))}
                />
                <SelectFilter
                  label={t('filterStatus')}
                  value={status}
                  onChange={(v) => onSearch({ status: v })}
                  options={Object.values(ShopStatus).map((v) => ({
                    value: v,
                    label: t(`common:shopStatus.${v}`),
                  }))}
                />
                <LayerToggle
                  layers={(['borders', 'shops', 'labels'] as const).map((key) => ({
                    key,
                    label: t(`layer.${key}`),
                  }))}
                  shown={shown}
                  onToggle={(key, on) => setShown((s) => ({ ...s, [key]: on }))}
                />
                <Button
                  variant={drawing ? 'default' : 'outline'}
                  aria-pressed={drawing}
                  onClick={() => setDrawing(!drawing)}
                >
                  <LassoIcon />
                  {drawing ? t('lassoStop') : t('lasso')}
                </Button>
              </div>
              <div className="min-h-0 flex-1">
                <Suspense fallback={<Skeleton className="size-full min-h-72" />}>
                  <TerritoryMap
                    territories={territories}
                    selectedId={territory}
                    filters={filters}
                    shown={shown}
                    highlighted={selection?.shops ?? NO_SHOPS}
                    onTerritory={selectTerritory}
                    onShop={openShop}
                    lasso={
                      drawing
                        ? {
                            onCancel: () => setDrawing(false),
                            onFinish: (polygon) => {
                              setDrawing(false)
                              select.mutate({ data: { polygon, ...filters } })
                            },
                          }
                        : undefined
                    }
                  />
                </Suspense>
              </div>
            </div>

            <aside className="flex min-h-96 flex-col overflow-hidden rounded-md border bg-card px-4 pt-3">
              {selection ? (
                <section
                  aria-label={t('selection.title')}
                  className="flex min-h-0 flex-1 flex-col gap-3 pb-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-semibold" role="status">
                      {t('selection.count', { n: f.number(selection.shops.length) })}
                    </h2>
                    <Button size="sm" variant="ghost" onClick={() => select.reset()}>
                      {t('selection.clear')}
                    </Button>
                  </div>
                  {selection.truncated && (
                    <p className="text-xs text-warning">
                      {t('selection.truncated', {
                        total: f.number(selection.total),
                        n: f.number(selection.shops.length),
                      })}
                    </p>
                  )}
                  {selection.shops.length === 0 ? (
                    <p className="text-muted-foreground">{t('selection.empty')}</p>
                  ) : (
                    <SelectionActions
                      shops={selection.shops}
                      territories={territories}
                      onDone={() => select.reset()}
                    />
                  )}
                  <ul className="-mx-4 min-h-0 flex-1 divide-y overflow-y-auto border-t">
                    {selection.shops.slice(0, LIST_PREVIEW).map((s) => (
                      <li key={s.id}>
                        <button
                          type="button"
                          onClick={() => openShop(s.id)}
                          className="flex w-full justify-between gap-3 px-4 py-1.5 text-left outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                        >
                          <span className="truncate">{f.pick(s.name, s.nameBn)}</span>
                          <span className="text-xs whitespace-nowrap text-muted-foreground">
                            {t(`common:importance.${s.importance}`)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : (
                <Tabs
                  value={tab}
                  onValueChange={(v) => setTab(v as typeof tab)}
                  className="min-h-0 flex-1"
                >
                  <TabsList>
                    <TabsTrigger value="list">{t('tabs.list')}</TabsTrigger>
                    <TabsTrigger value="balance">{t('tabs.balance')}</TabsTrigger>
                  </TabsList>
                  <TabsContent value="list" className="flex min-h-0 flex-1">
                    <TerritoryList
                      territories={territories}
                      selectedId={territory}
                      onSelect={selectTerritory}
                    />
                  </TabsContent>
                  <TabsContent value="balance" className="min-h-0 flex-1 overflow-y-auto pb-4">
                    <BalanceScorecard
                      planVersionId={planVersionId}
                      territories={territories}
                      onTerritory={(id) => {
                        selectTerritory(id)
                        setTab('list')
                      }}
                    />
                  </TabsContent>
                </Tabs>
              )}
            </aside>
            {shop && (
              <ShopDrawer
                shopId={shop}
                territories={territories}
                onClose={() => onSearch({ shop: undefined })}
              />
            )}
          </div>
        )}
      </QueryView>
      <ReasonDialog
        open={rebalancing}
        onClose={() => setRebalancing(false)}
        title={t('rebalanceTitle')}
        description={t('rebalanceBody')}
        confirmLabel={t('start')}
        pending={rebalance.isPending}
        onConfirm={(reason) =>
          rebalance.mutate(
            { data: { reason } },
            {
              onSuccess: ({ jobId }) => {
                track(jobId)
                setRebalancing(false)
              },
            },
          )
        }
      />
    </div>
  )
}
