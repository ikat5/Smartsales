import { CircleCheckIcon, DownloadIcon, OctagonXIcon, TriangleAlertIcon } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { Upload, UploadIssue } from '@/shared/api/generated/model'
import { useFormat } from '@/shared/i18n/useFormat'
import { downloadText, toCsv } from '@/shared/lib/csv'
import { DataTable, type Column } from '@/shared/table/DataTable'
import { localRows } from '@/shared/table/usePagedRows'
import { Alert, AlertDescription } from '@/shared/ui/alert'
import { Button } from '@/shared/ui/button'

export function ValidationReport({ upload }: { upload: Upload }) {
  const { t, i18n } = useTranslation('intake')
  const f = useFormat()
  const rows = f.number(upload.rows ?? 0)

  const columns = useMemo((): Column<UploadIssue>[] => {
    const codeLabel = (code: string) =>
      i18n.exists(`issueCode.${code}`, { ns: 'intake' })
        ? t(`issueCode.${code}` as 'issueCode.empty')
        : code
    return [
      { id: 'row', header: t('issue.row'), cell: (i) => f.number(i.row), width: 70, align: 'end' },
      {
        id: 'column',
        header: t('issue.column'),
        cell: (i) => <code className="text-xs">{i.column}</code>,
        width: 130,
      },
      { id: 'code', header: t('issue.code'), cell: (i) => codeLabel(i.code), width: 170 },
      // Cell text from the file is untrusted. React renders it as text; it must never reach innerHTML.
      {
        id: 'message',
        header: t('issue.message'),
        cell: (i) => <span title={i.message}>{i.message}</span>,
        width: 420,
      },
    ]
  }, [t, i18n, f])

  const invalid = upload.status === 'invalid'
  const clean = upload.issues.length === 0
  const Icon = invalid ? OctagonXIcon : clean ? CircleCheckIcon : TriangleAlertIcon

  return (
    <div className="space-y-3">
      <Alert variant={invalid ? 'destructive' : 'default'}>
        <Icon />
        <AlertDescription>
          {invalid
            ? t('schemaInvalid')
            : clean
              ? t('allGood', { n: rows })
              : t('withIssues', { issues: f.number(upload.issues.length), rows })}
        </AlertDescription>
      </Alert>
      {!clean && (
        <>
          <DataTable
            label={t('reportTitle')}
            columns={columns}
            source={localRows(upload.issues)}
            getRowId={(i) => `${i.row}:${i.column}:${i.code}`}
            rowName={(i) => f.number(i.row)}
            rowHeight={36}
            className="h-72"
          />
          <Button
            variant="outline"
            onClick={() =>
              downloadText(
                `${upload.fileName.replace(/\.\w+$/, '')}-problems.csv`,
                toCsv([
                  ['row', 'column', 'code', 'message'],
                  ...upload.issues.map((i) => [i.row, i.column, i.code, i.message]),
                ]),
              )
            }
          >
            <DownloadIcon />
            {t('downloadIssues')}
          </Button>
        </>
      )}
    </div>
  )
}
