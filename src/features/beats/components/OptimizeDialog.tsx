import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useJobTray } from '@/entities/job/job'
import type { Salesman } from '@/shared/api/generated/model'
import { FormField } from '@/shared/components/FormField'
import { SelectMenu } from '@/shared/components/SelectMenu'
import { addDays } from '@/shared/lib/dates'
import { Button } from '@/shared/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog'
import { Input } from '@/shared/ui/input'
import { useOptimizeBeats } from '../api'
import { isValidRange } from '../model'

interface OptimizeDialogProps {
  open: boolean
  onClose: () => void
  salesman: Salesman
  firstDay: string
}

export function OptimizeDialog({ open, onClose, salesman, firstDay }: OptimizeDialogProps) {
  const { t } = useTranslation(['beats', 'common'])
  const [from, setFrom] = useState(firstDay)
  const [to, setTo] = useState(addDays(firstDay, 6))
  const [who, setWho] = useState<'one' | 'all'>('one')
  const optimize = useOptimizeBeats()
  const track = useJobTray((s) => s.track)
  const valid = isValidRange(from, to)
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (!valid) return
            optimize.mutate(
              { data: { from, to, ...(who === 'one' && { salesmanIds: [salesman.id] }) } },
              {
                onSuccess: ({ jobId }) => {
                  track(jobId)
                  onClose()
                },
              },
            )
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('optimizeTitle')}</DialogTitle>
            <DialogDescription>{t('optimizeHelp')}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <FormField label={t('from')}>
              {(p) => (
                <Input {...p} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
              )}
            </FormField>
            <FormField label={t('to')} error={valid ? undefined : t('rangeError')}>
              {(p) => (
                <Input {...p} type="date" value={to} onChange={(e) => setTo(e.target.value)} />
              )}
            </FormField>
          </div>
          <SelectMenu
            label={t('who')}
            value={who}
            onChange={setWho}
            options={[
              { value: 'one', label: t('onlyThis', { name: salesman.name }) },
              { value: 'all', label: t('everyone') },
            ]}
            className="w-full"
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('common:cancel')}
            </Button>
            <Button type="submit" disabled={!valid || optimize.isPending}>
              {t('start')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
