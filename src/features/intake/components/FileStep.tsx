import { CheckIcon, FileUpIcon, XIcon } from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import type { AppConfig, Dataset } from '@/shared/api/generated/model'
import { useFormat } from '@/shared/i18n/useFormat'
import { Alert, AlertDescription } from '@/shared/ui/alert'
import type { FileCheck } from '../model'

interface FileStepProps {
  dataset: Dataset
  config: AppConfig
  file: File | null
  check: FileCheck | null
  onFile: (file: File) => void
}

export function FileStep({ dataset, config, file, check, onFile }: FileStepProps) {
  const { t } = useTranslation('intake')
  const f = useFormat()
  const id = useId()
  const definition = config.datasets.find((d) => d.dataset === dataset)
  const size = f.number(config.maxUploadBytes / 1024 / 1024)
  const maxRows = f.number(config.maxUploadRows)
  return (
    <div className="space-y-4">
      <div>
        <input
          id={id}
          type="file"
          accept=".csv,.xlsx"
          aria-describedby={`${id}-help`}
          className="peer sr-only"
          onChange={(e) => {
            const next = e.target.files?.[0]
            if (next) onFile(next)
            // Lets the same file be chosen again after it was fixed.
            e.target.value = ''
          }}
        />
        <label
          htmlFor={id}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            const next = e.dataTransfer.files[0]
            if (next) onFile(next)
          }}
          className="flex cursor-pointer items-center gap-3 rounded-md border border-dashed px-4 py-5 peer-focus-visible:ring-2 peer-focus-visible:ring-ring hover:bg-muted"
        >
          <FileUpIcon aria-hidden className="size-5 text-primary" />
          <span>
            <span className="block font-medium">{file ? file.name : t('chooseFile')}</span>
            <span id={`${id}-help`} className="text-xs text-muted-foreground">
              {check?.rows !== undefined
                ? t('fileRows', { n: f.number(check.rows) })
                : t('fileHelp', { size, rows: maxRows })}
            </span>
          </span>
        </label>
      </div>

      {check?.problem && (
        <Alert variant="destructive">
          <AlertDescription>
            {t(`fileError.${check.problem}`, { size, n: f.number(check.rows ?? 0), max: maxRows })}
          </AlertDescription>
        </Alert>
      )}

      <div>
        <h3 className="mb-1.5 text-xs font-medium">{t('requiredColumns')}</h3>
        <ul className="flex flex-wrap gap-1.5">
          {definition?.requiredColumns.map((c) => {
            const missing = check?.missing.includes(c)
            return (
              <li
                key={c}
                className="inline-flex items-center gap-1 rounded-sm bg-muted px-1.5 py-0.5"
              >
                {check?.columns &&
                  (missing ? (
                    <XIcon aria-hidden className="size-3.5 text-destructive" />
                  ) : (
                    <CheckIcon aria-hidden className="size-3.5 text-success" />
                  ))}
                <code className="text-xs">{c}</code>
                {check?.columns && (
                  <span className="sr-only">{missing ? t('columnMissing') : t('columnFound')}</span>
                )}
              </li>
            )
          })}
        </ul>
        <p className="mt-2 text-xs text-muted-foreground">
          {t('optionalColumns')}: {definition?.optionalColumns.join(', ')}
        </p>
      </div>

      {file && check?.sample && check.sample.length > 0 && (
        <figure className="min-w-0">
          <figcaption className="mb-1.5 text-xs font-medium">
            {t('previewTitle', { name: file.name })}
          </figcaption>
          <div
            role="region"
            aria-label={t('previewTitle', { name: file.name })}
            tabIndex={0}
            className="overflow-x-auto rounded-md border"
          >
            <table className="w-full text-xs">
              <thead className="bg-muted">
                <tr>
                  {check.columns?.map((c, i) => (
                    <th
                      key={i}
                      scope="col"
                      className="px-2 py-1.5 text-left font-medium whitespace-nowrap"
                    >
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {check.sample.map((row, r) => (
                  <tr key={r} className="border-t">
                    {row.map((cell, c) => (
                      <td key={c} className="max-w-48 truncate px-2 py-1.5">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </figure>
      )}
      {file && check && !check.problem && !check.columns && (
        <p className="text-muted-foreground">{t('previewExcel')}</p>
      )}
    </div>
  )
}
