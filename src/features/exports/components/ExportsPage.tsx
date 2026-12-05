import { DownloadIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { isJobActive, isJobSuccess } from '@/entities/job/job'
import type { ExportRecord } from '@/shared/api/generated/model'
import { PageHeader } from '@/shared/components/PageHeader'
import { Panel } from '@/shared/components/Panel'
import { QueryView } from '@/shared/components/states'
import { StatusPill } from '@/shared/components/StatusPill'
import { useFormat } from '@/shared/i18n/useFormat'
import { Button } from '@/shared/ui/button'
import { useDownloadExport, useExports } from '../api'
import { ExportForm } from './ExportForm'

export function ExportsPage() {
  const { t } = useTranslation('exports')
  return (
    <>
      <PageHeader title={t('title')} description={t('description')} />
      <div className="grid items-start gap-4 xl:grid-cols-[2fr_3fr]">
        <ExportForm />
        <Panel title={t('list')} flush>
          <QueryView query={useExports()}>
            {(records) =>
              records.length === 0 ? (
                <p className="border-t p-4 text-muted-foreground">{t('empty')}</p>
              ) : (
                <ul className="divide-y border-t">
                  {records.map((r) => (
                    <ExportItem key={r.id} record={r} />
                  ))}
                </ul>
              )
            }
          </QueryView>
        </Panel>
      </div>
    </>
  )
}

function ExportItem({ record: r }: { record: ExportRecord }) {
  const { t } = useTranslation('exports')
  const f = useFormat()
  const download = useDownloadExport()
  const name = t(`kind.${r.kind}`)
  const ready = isJobSuccess(r.status)
  const extra = [r.includePersonal && t('personal'), r.includeLocation && t('location')].filter(
    Boolean,
  )
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{name}</p>
        <p className="text-xs text-muted-foreground">
          {f.dateTime(r.createdAt)}
          {r.rows !== undefined && ` · ${t('rows')}: ${f.number(r.rows)}`}
          {` · ${t('contains')}: ${extra.join(', ') || t('none')}`}
        </p>
      </div>
      <StatusPill tone={ready ? 'success' : isJobActive(r.status) ? 'info' : 'danger'}>
        {t(ready ? 'ready' : isJobActive(r.status) ? 'preparing' : 'failed')}
      </StatusPill>
      {ready && (
        <Button
          variant="outline"
          size="sm"
          aria-label={t('downloadKind', { name })}
          disabled={download.isPending}
          onClick={() => download.mutate(r)}
        >
          <DownloadIcon />
          {t('download')}
        </Button>
      )}
    </li>
  )
}
