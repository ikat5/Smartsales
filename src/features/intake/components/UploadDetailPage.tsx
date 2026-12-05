import { useTranslation } from 'react-i18next'
import { useJobTray } from '@/entities/job/job'
import { Can } from '@/entities/session/PermissionGate'
import { PageHeader } from '@/shared/components/PageHeader'
import { Panel } from '@/shared/components/Panel'
import { QueryView } from '@/shared/components/states'
import { StatusPill } from '@/shared/components/StatusPill'
import { useFormat } from '@/shared/i18n/useFormat'
import { Button } from '@/shared/ui/button'
import { useImportUpload, useUpload } from '../api'
import { UPLOAD_TONE } from '../model'
import { ValidationReport } from './ValidationReport'

export function UploadDetailPage({ uploadId }: { uploadId: string }) {
  const { t } = useTranslation('intake')
  const f = useFormat()
  const query = useUpload(uploadId)
  const start = useImportUpload()
  const track = useJobTray((s) => s.track)
  return (
    <QueryView query={query}>
      {(upload) => (
        <>
          <PageHeader
            title={upload.fileName}
            description={
              <span className="flex items-center gap-2">
                {t(`dataset.${upload.dataset}`)}
                <StatusPill tone={UPLOAD_TONE[upload.status]}>
                  {t(`status.${upload.status}`)}
                </StatusPill>
              </span>
            }
            actions={
              upload.status === 'valid' && (
                <Can permission="data.upload" otherwise="disable">
                  <Button
                    disabled={start.isPending || start.isSuccess}
                    onClick={() =>
                      start.mutate({ id: upload.id }, { onSuccess: (j) => track(j.jobId) })
                    }
                  >
                    {t('import', { n: f.number(upload.rows ?? 0) })}
                  </Button>
                </Can>
              )
            }
          />
          <Panel title={t('reportTitle')}>
            {upload.status === 'validating' || upload.status === 'uploaded' ? (
              <p>{t('checking')}</p>
            ) : (
              <ValidationReport upload={upload} />
            )}
          </Panel>
        </>
      )}
    </QueryView>
  )
}
