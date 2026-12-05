import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { useSelection } from '@/entities/plan/selection'
import type { PlanVersion } from '@/shared/api/generated/model'
import { FormField } from '@/shared/components/FormField'
import { SelectMenu } from '@/shared/components/SelectMenu'
import { useFormat } from '@/shared/i18n/useFormat'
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
import { useCreatePlan } from '../api'

const MIN_NAME = 3

export function NewPlanDialog({
  plans,
  onClose,
}: {
  plans: readonly PlanVersion[]
  onClose: () => void
}) {
  const { t } = useTranslation(['plans', 'common'])
  const f = useFormat()
  const [name, setName] = useState('')
  const [touched, setTouched] = useState(false)
  const [basedOnVersionId, setBase] = useState(useSelection().planVersionId)
  const create = useCreatePlan()
  const tooShort = name.trim().length < MIN_NAME
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            setTouched(true)
            if (tooShort) return
            create.mutate(
              { data: { name: name.trim(), basedOnVersionId } },
              {
                onSuccess: (plan) => {
                  toast.success(t('created', { n: f.number(plan.number) }))
                  onClose()
                },
              },
            )
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('newTitle')}</DialogTitle>
            <DialogDescription>{t('newHelp')}</DialogDescription>
          </DialogHeader>
          <FormField
            label={t('name')}
            error={touched && tooShort ? t('nameError', { n: f.number(MIN_NAME) }) : undefined}
          >
            {(p) => (
              <Input {...p} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
            )}
          </FormField>
          <SelectMenu
            label={t('basedOn')}
            value={basedOnVersionId}
            onChange={setBase}
            options={plans.map((p) => ({
              value: p.id,
              label: `v${f.number(p.number)} · ${p.name}`,
            }))}
            className="w-full"
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('common:cancel')}
            </Button>
            <Button type="submit" disabled={create.isPending}>
              {t('create')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
