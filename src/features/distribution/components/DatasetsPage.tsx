import { useTranslation } from 'react-i18next'
import { SourceChip } from '@/shared/components/Figure'
import { PageHeader } from '@/shared/components/PageHeader'
import { Panel } from '@/shared/components/Panel'
import { QueryView } from '@/shared/components/states'
import { PlainTable } from '@/shared/table/PlainTable'
import { useDatasets } from '../api'

/** Where every number comes from, with licence and limits. */
export function DatasetsPage() {
  const { t } = useTranslation('distribution')
  return (
    <div className="space-y-4">
      <PageHeader title={t('datasetsTitle')} description={t('datasetsDescription')} />
      <Panel title={t('datasetsTitle')} flush>
        <QueryView query={useDatasets()}>
          {(rows) => (
            <PlainTable
              label={t('datasetsTitle')}
              rows={rows}
              getRowId={(r) => r.key}
              columns={[
                {
                  id: 'name',
                  header: t('dataset'),
                  cell: (r) => (
                    <div>
                      <p className="font-medium">{r.name}</p>
                      <p className="text-xs text-muted-foreground">{r.source}</p>
                    </div>
                  ),
                },
                { id: 'label', header: t('label'), cell: (r) => <SourceChip label={r.label} /> },
                { id: 'licence', header: t('licence'), cell: (r) => r.licence },
                { id: 'used', header: t('usedFor'), cell: (r) => r.usedFor },
                { id: 'limit', header: t('limitation'), cell: (r) => r.limitation },
              ]}
            />
          )}
        </QueryView>
      </Panel>
    </div>
  )
}
