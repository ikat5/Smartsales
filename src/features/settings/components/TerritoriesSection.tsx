import { LockIcon } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useSelection } from '@/entities/plan/selection'
import { useById, useSalesmen, useTerritories } from '@/entities/territory/territory'
import type { Territory } from '@/shared/api/generated/model'
import { QueryView } from '@/shared/components/states'
import { useFormat } from '@/shared/i18n/useFormat'
import { DataTable, type Column } from '@/shared/table/DataTable'
import { localRows } from '@/shared/table/usePagedRows'
import { SectionIntro } from './SectionIntro'

export function TerritoriesSection({ onOpen }: { onOpen: (id: string) => void }) {
  const { t } = useTranslation('settings')
  const f = useFormat()
  const query = useTerritories(useSelection().planVersionId)
  const salesman = useById(useSalesmen().data)
  const columns = useMemo(
    (): Column<Territory>[] => [
      {
        id: 'name',
        header: t('territories.name'),
        width: 200,
        cell: (x) => <span className="font-medium">{x.name}</span>,
      },
      {
        id: 'salesman',
        header: t('territories.salesman'),
        width: 220,
        cell: (x) =>
          salesman(x.salesmanId)?.name ?? (
            <span className="text-muted-foreground">{t('territories.none')}</span>
          ),
      },
      {
        id: 'shops',
        header: t('territories.shops'),
        width: 100,
        align: 'end',
        cell: (x) => f.number(x.shopCount),
      },
      {
        id: 'state',
        header: t('territories.state'),
        width: 160,
        cell: (x) =>
          x.locked ? (
            <span className="inline-flex items-center gap-1">
              <LockIcon aria-hidden className="size-3.5" />
              {t('territories.locked')}
            </span>
          ) : (
            <span className="text-muted-foreground">{t('territories.open')}</span>
          ),
      },
    ],
    [t, f, salesman],
  )
  return (
    <>
      <SectionIntro>{t('territories.help')}</SectionIntro>
      <QueryView query={query}>
        {(territories) => (
          <DataTable
            label={t('section.territories')}
            columns={columns}
            source={localRows(territories)}
            getRowId={(x) => x.id}
            rowName={(x) => x.name}
            onOpenRow={(x) => onOpen(x.id)}
            className="min-h-80 flex-1"
          />
        )}
      </QueryView>
    </>
  )
}
