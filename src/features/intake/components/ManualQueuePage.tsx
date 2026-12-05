import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Can } from '@/entities/session/PermissionGate'
import { ManualQueueReason, type ManualQueueItem } from '@/shared/api/generated/model'
import { Drawer } from '@/shared/components/Drawer'
import { FilterBar, SearchFilter, SelectFilter } from '@/shared/components/FilterBar'
import { FormField } from '@/shared/components/FormField'
import { PageHeader } from '@/shared/components/PageHeader'
import { ReasonDialog } from '@/shared/components/ReasonDialog'
import { EmptyState, QueryView } from '@/shared/components/states'
import { DISTRICTS } from '@/shared/geo/districts'
import { useFormat } from '@/shared/i18n/useFormat'
import { parseCoordinates } from '@/shared/lib/coordinates'
import { DataTable, type Column } from '@/shared/table/DataTable'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { useManualQueue, useSetShopLocation } from '../api'
import type { QueueSearch } from '../model'

interface ManualQueuePageProps {
  search: QueueSearch
  onSearch: (search: QueueSearch) => void
}

export function ManualQueuePage({ search, onSearch }: ManualQueuePageProps) {
  const { t } = useTranslation(['intake', 'common'])
  const f = useFormat()
  const [selected, setSelected] = useState<ManualQueueItem | null>(null)
  const { query, source } = useManualQueue(search)
  const columns = useMemo(
    (): Column<ManualQueueItem>[] => [
      {
        id: 'shop',
        header: t('shop'),
        width: 260,
        cell: ({ shop }) => (
          <>
            <span className="block truncate font-medium">{f.pick(shop.name, shop.nameBn)}</span>
            <span className="text-xs text-muted-foreground">{shop.code}</span>
          </>
        ),
      },
      { id: 'reason', header: t('reason'), cell: (i) => t(`reasons.${i.reason}`), width: 170 },
      {
        id: 'importance',
        header: t('importance'),
        cell: (i) => t(`common:importance.${i.shop.importance}`),
        width: 110,
      },
      {
        id: 'type',
        header: t('type'),
        cell: (i) => t(`common:shopType.${i.shop.type}`),
        width: 130,
      },
      {
        id: 'district',
        header: t('district'),
        cell: (i) => f.district(i.shop.district),
        width: 130,
      },
    ],
    [t, f],
  )
  const set = (patch: Partial<QueueSearch>) => onSearch({ ...search, ...patch })
  return (
    <div className="flex h-full flex-col">
      <PageHeader title={t('queueTitle')} description={t('queueDescription')} />
      <FilterBar active={Object.values(search).some(Boolean)} onClear={() => onSearch({})}>
        <SearchFilter label={t('queueSearch')} value={search.q} onChange={(q) => set({ q })} />
        <SelectFilter
          label={t('reason')}
          value={search.reason}
          onChange={(reason) => set({ reason })}
          options={Object.values(ManualQueueReason).map((r) => ({
            value: r,
            label: t(`reasons.${r}`),
          }))}
        />
        <SelectFilter
          label={t('district')}
          value={search.district}
          onChange={(district) => set({ district })}
          options={DISTRICTS.map((d) => ({ value: d.name, label: f.district(d.name) }))}
        />
      </FilterBar>
      <QueryView query={query}>
        {() => (
          <DataTable
            label={t('queueTitle')}
            columns={columns}
            source={source}
            getRowId={(i) => i.shop.id}
            rowName={(i) => f.pick(i.shop.name, i.shop.nameBn)}
            onOpenRow={setSelected}
            className="min-h-80 flex-1"
            empty={<EmptyState title={t('queueEmptyTitle')}>{t('queueEmpty')}</EmptyState>}
          />
        )}
      </QueryView>
      {selected && <QueueDrawer item={selected} onClose={() => setSelected(null)} />}
    </div>
  )
}

function QueueDrawer({ item, onClose }: { item: ManualQueueItem; onClose: () => void }) {
  const { t } = useTranslation(['intake', 'common'])
  const f = useFormat()
  const { shop } = item
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const save = useSetShopLocation()
  const location = parseCoordinates(text)
  const details: [string, string][] = [
    [t('reason'), t(`reasons.${item.reason}`)],
    [t('type'), t(`common:shopType.${shop.type}`)],
    [t('importance'), t(`common:importance.${shop.importance}`)],
    [t('district'), f.district(shop.district)],
    [
      t('currentLocation'),
      shop.location ? `${shop.location.lat}, ${shop.location.lng}` : t('common:notAvailable'),
    ],
  ]
  if (item.note) details.push([t('note'), item.note])
  return (
    <Drawer
      open
      onClose={onClose}
      title={f.pick(shop.name, shop.nameBn)}
      description={shop.code}
      footer={
        <Can permission="territory.edit" otherwise="disable">
          <Button onClick={() => setEditing(true)}>{t('setLocation')}</Button>
        </Can>
      }
    >
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
        {details.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted-foreground">{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <ReasonDialog
        open={editing}
        onClose={() => setEditing(false)}
        title={t('setLocation')}
        confirmLabel={t('common:save')}
        pending={save.isPending}
        ready={location !== null}
        onConfirm={(reason) =>
          location &&
          save.mutate(
            { id: shop.id, data: { location, reason } },
            {
              onSuccess: () => {
                toast.success(t('locationSaved'))
                onClose()
              },
            },
          )
        }
      >
        <FormField
          label={t('coordinates')}
          help={t('coordinatesHelp')}
          error={text && !location ? t('coordinatesError') : undefined}
        >
          {(p) => (
            <Input
              {...p}
              inputMode="decimal"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          )}
        </FormField>
      </ReasonDialog>
    </Drawer>
  )
}
