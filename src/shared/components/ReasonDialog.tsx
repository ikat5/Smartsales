import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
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
import { Textarea } from '@/shared/ui/textarea'
import { FormField } from './FormField'

interface ReasonDialogProps {
  open: boolean
  onClose: () => void
  title: string
  description?: ReactNode
  confirmLabel: string
  pending?: boolean
  /** Blocks the confirm button until extra fields are filled. */
  ready?: boolean
  minLength?: number
  onConfirm: (reason: string) => void
  children?: ReactNode
}

/** Confirmation for any change that must be explained in the audit log. */
export function ReasonDialog(props: ReasonDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent className="sm:max-w-md">
        <ReasonForm {...props} />
      </DialogContent>
    </Dialog>
  )
}

/** Mounted only while the dialog is open, so every opening starts with an empty reason. */
function ReasonForm({
  onClose,
  title,
  description,
  confirmLabel,
  pending = false,
  ready = true,
  minLength = 5,
  onConfirm,
  children,
}: ReasonDialogProps) {
  const { t } = useTranslation()
  const f = useFormat()
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  const tooShort = reason.trim().length < minLength
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        setTouched(true)
        if (!tooShort && ready) onConfirm(reason.trim())
      }}
    >
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        {description && <DialogDescription>{description}</DialogDescription>}
      </DialogHeader>
      {children}
      <FormField
        label={t('reason')}
        help={t('reasonHelp')}
        error={touched && tooShort ? t('reasonTooShort', { n: f.number(minLength) }) : undefined}
      >
        {(p) => (
          <Textarea
            {...p}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
            rows={3}
          />
        )}
      </FormField>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          {t('cancel')}
        </Button>
        <Button type="submit" disabled={pending || !ready}>
          {confirmLabel}
        </Button>
      </DialogFooter>
    </form>
  )
}
