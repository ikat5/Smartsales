import { cn } from 'cn'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useJobTray } from '@/entities/job/job'
import { useCan } from '@/entities/session/session'
import { ExportKind } from '@/shared/api/generated/model'
import { FormField } from '@/shared/components/FormField'
import { Panel } from '@/shared/components/Panel'
import { useFormat } from '@/shared/i18n/useFormat'
import { Button } from '@/shared/ui/button'
import { Checkbox } from '@/shared/ui/checkbox'
import { Label } from '@/shared/ui/label'
import { Textarea } from '@/shared/ui/textarea'
import { useCreateExport } from '../api'

const MIN_REASON = 10
/** Only these files have the column at all. */
const HAS_NAMES: readonly ExportKind[] = ['targets', 'beats', 'audit']
const HAS_LOCATION: readonly ExportKind[] = ['targets', 'beats', 'shops']

export function ExportForm() {
  const { t } = useTranslation('exports')
  const f = useFormat()
  const can = useCan()
  const [kind, setKind] = useState<ExportKind>('targets')
  const [names, setNames] = useState(false)
  const [location, setLocation] = useState(false)
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  const create = useCreateExport()
  const track = useJobTray((s) => s.track)

  const includePersonal = names && HAS_NAMES.includes(kind)
  const includeLocation = location && HAS_LOCATION.includes(kind)
  const needsReason = includePersonal || includeLocation
  const missing = needsReason && reason.trim().length < MIN_REASON
  const kinds = Object.values(ExportKind).filter((k) => k !== 'audit' || can('audit.view'))

  return (
    <Panel title={t('new')}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          setTouched(true)
          if (missing) return
          create.mutate(
            {
              data: {
                kind,
                includePersonal,
                includeLocation,
                ...(needsReason && { reason: reason.trim() }),
              },
            },
            {
              onSuccess: ({ jobId }) => {
                track(jobId)
                setReason('')
                setNames(false)
                setLocation(false)
                setTouched(false)
              },
            },
          )
        }}
      >
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">{t('kind.label')}</legend>
          <div className="space-y-1">
            {kinds.map((k) => (
              <label
                key={k}
                htmlFor={`kind-${k}`}
                className={cn(
                  'flex cursor-pointer items-start gap-2.5 rounded-md border px-3 py-2 has-focus-visible:ring-2 has-focus-visible:ring-ring',
                  k === kind ? 'border-primary bg-accent' : 'hover:bg-muted/60',
                )}
              >
                <input
                  type="radio"
                  id={`kind-${k}`}
                  name="kind"
                  className="mt-1 accent-primary outline-none"
                  checked={k === kind}
                  onChange={() => setKind(k)}
                />
                <span>
                  <span className="block font-medium">{t(`kind.${k}`)}</span>
                  <span className="block text-xs text-muted-foreground">{t(`kindHelp.${k}`)}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {(HAS_NAMES.includes(kind) || HAS_LOCATION.includes(kind)) && (
          <fieldset>
            <legend className="text-sm font-medium">{t('sensitive')}</legend>
            <p className="mb-1.5 text-xs text-muted-foreground">{t('sensitiveHelp')}</p>
            <div className="space-y-2">
              {HAS_NAMES.includes(kind) && (
                <div className="flex items-center gap-2">
                  <Checkbox id="names" checked={names} onCheckedChange={setNames} />
                  <Label htmlFor="names">{t('includePersonal')}</Label>
                </div>
              )}
              {HAS_LOCATION.includes(kind) && (
                <div className="flex items-center gap-2">
                  <Checkbox id="location" checked={location} onCheckedChange={setLocation} />
                  <Label htmlFor="location">{t('includeLocation')}</Label>
                </div>
              )}
            </div>
          </fieldset>
        )}
        {needsReason && (
          <FormField
            label={t('reason')}
            error={touched && missing ? t('reasonError', { n: f.number(MIN_REASON) }) : undefined}
          >
            {(p) => (
              <Textarea
                {...p}
                rows={2}
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            )}
          </FormField>
        )}
        <Button type="submit" disabled={create.isPending}>
          {t('create')}
        </Button>
      </form>
    </Panel>
  )
}
