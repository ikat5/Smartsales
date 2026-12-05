import { cn } from 'cn'
import { CheckIcon } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useJob, useJobTray } from '@/entities/job/job'
import { useConfig } from '@/entities/session/session'
import type { Dataset } from '@/shared/api/generated/model'
import { NetworkError } from '@/shared/api/http'
import { Panel } from '@/shared/components/Panel'
import { useFormat } from '@/shared/i18n/useFormat'
import { Alert, AlertDescription } from '@/shared/ui/alert'
import { Button } from '@/shared/ui/button'
import { Progress } from '@/shared/ui/progress'
import { useCreateUpload, useImportUpload, useUpload } from '../api'
import { checkFile, type FileCheck } from '../model'
import { FileStep } from './FileStep'
import { ValidationReport } from './ValidationReport'

const STEPS = ['dataset', 'file', 'check', 'review', 'import'] as const
type Step = (typeof STEPS)[number]
const DATASETS: Dataset[] = ['shops', 'products', 'sales', 'inventory']

export function UploadWizard() {
  const { t } = useTranslation(['intake', 'common'])
  const f = useFormat()
  const config = useConfig()
  const [picked, setPicked] = useState<'dataset' | 'file'>('dataset')
  const [dataset, setDataset] = useState<Dataset>('shops')
  const [file, setFile] = useState<File | null>(null)
  const [check, setCheck] = useState<FileCheck | null>(null)
  const [uploadFraction, setUploadFraction] = useState(0)
  const [uploadId, setUploadId] = useState<string>()
  const [importJobId, setImportJobId] = useState<string>()
  const abort = useRef<AbortController>(null)
  const heading = useRef<HTMLHeadingElement>(null)

  const create = useCreateUpload()
  const start = useImportUpload()
  const track = useJobTray((s) => s.track)
  const { data: upload } = useUpload(uploadId)
  const { data: checkJob } = useJob(upload?.jobId)
  const { data: importJob } = useJob(importJobId)

  // The step follows from what has happened, so it cannot disagree with the server.
  const step: Step =
    importJobId || upload?.status === 'imported'
      ? 'import'
      : upload && upload.status !== 'validating'
        ? 'review'
        : create.isPending || uploadId
          ? 'check'
          : picked
  const index = STEPS.indexOf(step)

  const goTo = (next: 'dataset' | 'file') => {
    setPicked(next)
    heading.current?.focus()
  }

  const chooseFile = (next: File, forDataset = dataset) => {
    setFile(next)
    setCheck(null)
    create.reset()
    void checkFile(next, forDataset, config).then(setCheck)
  }

  const send = () => {
    if (!file) return
    abort.current = new AbortController()
    setUploadFraction(0)
    create.mutate(
      { dataset, file, onProgress: setUploadFraction, signal: abort.current.signal },
      { onSuccess: (u) => setUploadId(u.id) },
    )
  }

  const reset = () => {
    setPicked('dataset')
    setFile(null)
    setCheck(null)
    setUploadId(undefined)
    setImportJobId(undefined)
    create.reset()
    start.reset()
  }

  const failed = create.isError && !(create.error instanceof DOMException)

  return (
    <Panel title={t('newUpload')}>
      <ol className="mb-5 flex flex-wrap gap-x-5 gap-y-2">
        {STEPS.map((s, i) => (
          <li
            key={s}
            aria-current={s === step ? 'step' : undefined}
            className={cn('flex items-center gap-2', i > index && 'text-muted-foreground')}
          >
            <span
              aria-hidden
              className={cn(
                'flex size-5 items-center justify-center rounded-full border text-xs tabular-nums',
                i < index && 'border-primary bg-primary text-primary-foreground',
                i === index && 'border-primary font-semibold text-primary',
              )}
            >
              {i < index ? <CheckIcon className="size-3" /> : f.number(i + 1)}
            </span>
            <span className={cn(i === index && 'font-medium')}>{t(`steps.${s}`)}</span>
          </li>
        ))}
      </ol>
      <h3 ref={heading} tabIndex={-1} className="sr-only" aria-live="polite">
        {t('stepLabel', {
          n: f.number(index + 1),
          total: f.number(STEPS.length),
          name: t(`steps.${step}`),
        })}
      </h3>

      {step === 'dataset' && (
        <fieldset>
          <legend className="mb-2 font-medium">{t('datasetQuestion')}</legend>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {DATASETS.map((d) => (
              <label
                key={d}
                className="cursor-pointer rounded-md border p-3 hover:bg-muted has-checked:border-primary has-checked:bg-accent has-focus-visible:ring-2 has-focus-visible:ring-ring"
              >
                <input
                  type="radio"
                  name="dataset"
                  value={d}
                  checked={dataset === d}
                  onChange={() => setDataset(d)}
                  className="sr-only"
                />
                <span className="block font-medium">{t(`dataset.${d}`)}</span>
                <span className="text-xs text-muted-foreground">{t(`datasetHelp.${d}`)}</span>
              </label>
            ))}
          </div>
          <div className="mt-4 flex justify-end">
            <Button
              onClick={() => {
                if (file) chooseFile(file)
                goTo('file')
              }}
            >
              {t('common:next')}
            </Button>
          </div>
        </fieldset>
      )}

      {step === 'file' && (
        <>
          <FileStep
            dataset={dataset}
            config={config}
            file={file}
            check={check}
            onFile={chooseFile}
          />
          {failed && (
            <Alert variant="destructive" className="mt-3">
              <AlertDescription>
                {create.error instanceof NetworkError
                  ? t('common:error.network')
                  : create.error.message}
              </AlertDescription>
            </Alert>
          )}
          <div className="mt-4 flex justify-between">
            <Button variant="outline" onClick={() => goTo('dataset')}>
              {t('common:back')}
            </Button>
            <Button disabled={!file || !check || check.problem !== undefined} onClick={send}>
              {t('upload')}
            </Button>
          </div>
        </>
      )}

      {step === 'check' && (
        <div className="max-w-lg space-y-2">
          <p className="font-medium">
            {uploadId ? t('checking') : t('uploading', { name: file?.name ?? '' })}
          </p>
          <Progress
            aria-label={uploadId ? t('checking') : t('uploading', { name: file?.name ?? '' })}
            value={uploadId ? (checkJob?.progress ?? 0) : uploadFraction * 100}
          />
          <p className="text-xs text-muted-foreground">{t('checkingHelp')}</p>
          {!uploadId && (
            <Button variant="outline" size="sm" onClick={() => abort.current?.abort()}>
              {t('cancelUpload')}
            </Button>
          )}
        </div>
      )}

      {step === 'review' && upload && (
        <>
          <ValidationReport upload={upload} />
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <Button variant="outline" onClick={reset}>
              {t('startOver')}
            </Button>
            {upload.status === 'valid' && (
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs text-muted-foreground">{t('importHelp')}</span>
                <Button
                  disabled={start.isPending}
                  onClick={() =>
                    start.mutate(
                      { id: upload.id },
                      {
                        onSuccess: ({ jobId }) => {
                          setImportJobId(jobId)
                          track(jobId)
                        },
                      },
                    )
                  }
                >
                  {t('import', { n: f.number(upload.rows ?? 0) })}
                </Button>
              </div>
            )}
          </div>
        </>
      )}

      {step === 'import' && upload && (
        <div className="space-y-3" role="status">
          {upload.status === 'imported' ? (
            <>
              <Alert>
                <CheckIcon />
                <AlertDescription>
                  {t('imported', { n: f.number(upload.rows ?? 0), name: upload.fileName })}
                </AlertDescription>
              </Alert>
              <Button variant="outline" onClick={reset}>
                {t('startOver')}
              </Button>
            </>
          ) : importJob?.status === 'cancelled' || importJob?.status === 'failed' ? (
            <Button variant="outline" onClick={() => setImportJobId(undefined)}>
              {t('common:back')}
            </Button>
          ) : (
            <div className="max-w-lg space-y-2">
              <p className="font-medium">{t('importing')}</p>
              <Progress aria-label={t('importing')} value={importJob?.progress ?? 0} />
            </div>
          )}
        </div>
      )}
    </Panel>
  )
}
