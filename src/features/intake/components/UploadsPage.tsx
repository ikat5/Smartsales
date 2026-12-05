import { useNavigate } from '@tanstack/react-router'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Can } from '@/entities/session/PermissionGate'
import type { Upload } from '@/shared/api/generated/model'
import { PageHeader } from '@/shared/components/PageHeader'
import { QueryView } from '@/shared/components/states'
import { StatusPill } from '@/shared/components/StatusPill'
import { useFormat } from '@/shared/i18n/useFormat'
import { DataTable, type Column } from '@/shared/table/DataTable'
import { useUploads } from '../api'
import { UPLOAD_TONE } from '../model'
import { UploadWizard } from './UploadWizard'

export function UploadsPage() {
  const { t } = useTranslation('intake')
  const f = useFormat()
  const navigate = useNavigate()
  const { query, source } = useUploads()
  const columns = useMemo(
    (): Column<Upload>[] => [
      {
        id: 'file',
        header: t('column.file'),
        cell: (u) => <span className="font-medium">{u.fileName}</span>,
        width: 260,
      },
      {
        id: 'dataset',
        header: t('column.dataset'),
        cell: (u) => t(`dataset.${u.dataset}`),
        width: 120,
      },
      {
        id: 'rows',
        header: t('column.rows'),
        cell: (u) => (u.rows === undefined ? '–' : f.number(u.rows)),
        width: 110,
        align: 'end',
      },
      {
        id: 'issues',
        header: t('column.issues'),
        cell: (u) => f.number(u.issues.length),
        width: 100,
        align: 'end',
      },
      {
        id: 'status',
        header: t('column.status'),
        cell: (u) => (
          <StatusPill tone={UPLOAD_TONE[u.status]}>{t(`status.${u.status}`)}</StatusPill>
        ),
        width: 160,
      },
    ],
    [t, f],
  )
  return (
    <>
      <PageHeader title={t('uploadsTitle')} description={t('uploadsDescription')} />
      <Can permission="data.upload">
        <UploadWizard />
      </Can>
      <h2 className="mt-6 mb-2 font-semibold">{t('historyTitle')}</h2>
      <QueryView query={query}>
        {() => (
          <DataTable
            label={t('historyTitle')}
            columns={columns}
            source={source}
            getRowId={(u) => u.id}
            rowName={(u) => u.fileName}
            onOpenRow={(u) =>
              void navigate({ to: '/data/uploads/$uploadId', params: { uploadId: u.id } })
            }
            className="max-h-96"
            empty={<p className="p-6 text-center text-muted-foreground">{t('historyEmpty')}</p>}
          />
        )}
      </QueryView>
    </>
  )
}
