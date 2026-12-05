import { zodResolver } from '@hookform/resolvers/zod'
import { TriangleAlertIcon } from 'lucide-react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { OverrideReasonCode, type Target } from '@/shared/api/generated/model'
import { FormField } from '@/shared/components/FormField'
import { SelectMenu } from '@/shared/components/SelectMenu'
import { useFormat } from '@/shared/i18n/useFormat'
import { parseWholeNumber } from '@/shared/lib/format'
import { Button } from '@/shared/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog'
import { Input } from '@/shared/ui/input'
import { Textarea } from '@/shared/ui/textarea'
import { LARGE_CHANGE, MIN_REASON, overrideForm } from '../model'

export interface OverrideValues {
  value: number
  reasonCode: OverrideReasonCode
  reason: string
}

interface OverrideDialogProps {
  target: Target
  name: string
  pending: boolean
  onClose: () => void
  onSave: (values: OverrideValues) => void
}

/** Mounted only while open, so it always starts from the target on screen. */
export function OverrideDialog({ target, name, pending, onClose, onSave }: OverrideDialogProps) {
  const { t } = useTranslation(['targets', 'common'])
  const f = useFormat()
  const { value: current, range } = target.final
  const form = useForm({
    resolver: zodResolver(overrideForm(current)),
    defaultValues: { value: '', reasonCode: '' as OverrideReasonCode, reason: '' },
  })
  const { errors } = form.formState
  const next = parseWholeNumber(useWatch({ control: form.control, name: 'value' }))
  const change = next === null ? 0 : Math.abs(next - current) / Math.max(1, current)
  const outside = next !== null && range !== undefined && (next < range.p10 || next > range.p90)
  const min = f.number(MIN_REASON)

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form noValidate className="grid gap-4" onSubmit={(e) => void form.handleSubmit(onSave)(e)}>
          <DialogHeader>
            <DialogTitle>{t('override.title', { name })}</DialogTitle>
          </DialogHeader>
          <p>
            {t('override.current')}: <strong>{f.number(current)}</strong> {t('common:unit.units')}
          </p>
          <FormField
            label={t('override.value')}
            error={
              errors.value &&
              (errors.value.message === 'same' ? t('override.same') : t('override.valueError'))
            }
          >
            {(p) => (
              <Input {...p} inputMode="numeric" autoComplete="off" {...form.register('value')} />
            )}
          </FormField>
          {(outside || change > LARGE_CHANGE) && (
            <p role="status" className="flex gap-2 rounded-md bg-warning-surface p-2.5 text-xs">
              <TriangleAlertIcon aria-hidden className="size-4 shrink-0 text-warning" />
              <span>
                {change > LARGE_CHANGE && `${t('override.large', { p: f.percent(change) })} `}
                {outside && t('override.outside', { range: f.range(range.p10, range.p90) })}
              </span>
            </p>
          )}
          <Controller
            control={form.control}
            name="reasonCode"
            render={({ field }) => (
              <div className="space-y-1.5">
                <SelectMenu
                  label={t('override.reasonCode')}
                  value={field.value}
                  onChange={field.onChange}
                  options={Object.values(OverrideReasonCode).map((c) => ({
                    value: c,
                    label: t(`override.code.${c}`),
                  }))}
                  className="w-full"
                />
                {errors.reasonCode && (
                  <p role="alert" className="text-xs text-destructive">
                    {t('override.codeError')}
                  </p>
                )}
              </div>
            )}
          />
          <FormField
            label={t('override.reason')}
            help={t('override.reasonHelp', { n: min })}
            error={errors.reason && t('override.reasonError', { n: min })}
          >
            {(p) => <Textarea {...p} rows={3} maxLength={500} {...form.register('reason')} />}
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('common:cancel')}
            </Button>
            <Button type="submit" disabled={pending}>
              {t('override.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
