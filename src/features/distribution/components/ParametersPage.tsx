import { PencilIcon } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMe } from '@/entities/session/session'
import type { ParameterOut } from '@/shared/api/generated/backend/model'
import { Figure } from '@/shared/components/Figure'
import { FormField } from '@/shared/components/FormField'
import { PageHeader } from '@/shared/components/PageHeader'
import { Panel } from '@/shared/components/Panel'
import { StatusPill } from '@/shared/components/StatusPill'
import { QueryView } from '@/shared/components/states'
import { useFormat } from '@/shared/i18n/useFormat'
import { PlainTable } from '@/shared/table/PlainTable'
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
import { useParameters, useUpdateParameter } from '../api'

// Mirrors EDITORS in the backend's platform router; the API refuses everyone else.
const EDITORS = new Set(['owner', 'manager', 'admin'])
const MIN_REASON = 5
const words = (key: string) => key.replaceAll('_', ' ')

/** Every cost and rule parameter with its unit, source and VERIFIED or ASSUMPTION tag. */
export function ParametersPage() {
  const { t } = useTranslation('distribution')
  const f = useFormat()
  const me = useMe()
  const canEdit = me.roles.some((r) => EDITORS.has(r))
  const [editing, setEditing] = useState<ParameterOut>()
  return (
    <div className="space-y-4">
      <PageHeader title={t('parametersTitle')} description={t('parametersDescription')} />
      <Panel title={t('parametersTitle')} flush>
        <QueryView query={useParameters()}>
          {(rows) => (
            <PlainTable
              label={t('parametersTitle')}
              rows={rows}
              getRowId={(r) => r.key}
              columns={[
                {
                  id: 'key',
                  header: t('parameter'),
                  cell: (r) => <span className="font-medium">{words(r.key)}</span>,
                },
                {
                  id: 'value',
                  header: t('value'),
                  align: 'end',
                  cell: (r) => <Figure m={r.value} variant="cell" />,
                },
                {
                  id: 'tag',
                  header: t('tag'),
                  cell: (r) => (
                    <StatusPill tone={r.tag === 'VERIFIED' ? 'success' : 'warning'}>
                      {r.tag}
                    </StatusPill>
                  ),
                },
                { id: 'source', header: t('source'), cell: (r) => r.sourceText },
                { id: 'updated', header: t('updated'), cell: (r) => f.dateTime(r.updatedAt) },
                {
                  id: 'edit',
                  header: '',
                  cell: (r) =>
                    canEdit &&
                    r.editable && (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={t('editOne', { key: words(r.key) })}
                        onClick={() => setEditing(r)}
                      >
                        <PencilIcon />
                      </Button>
                    ),
                },
              ]}
            />
          )}
        </QueryView>
      </Panel>
      {editing && <EditDialog parameter={editing} onClose={() => setEditing(undefined)} />}
    </div>
  )
}

function EditDialog({ parameter, onClose }: { parameter: ParameterOut; onClose: () => void }) {
  const { t } = useTranslation('distribution')
  const { t: tc } = useTranslation()
  const update = useUpdateParameter()
  const [value, setValue] = useState(String(parameter.value.value))
  const [reason, setReason] = useState('')
  const number = value.trim() === '' ? NaN : Number(value)
  const valueError = Number.isFinite(number) ? undefined : t('valueError')
  const reasonError =
    reason.trim().length < MIN_REASON ? t('reasonError', { n: MIN_REASON }) : undefined
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (valueError || reasonError) return
            update.mutate(
              { key: parameter.key, data: { value: number, reason: reason.trim() } },
              { onSuccess: onClose },
            )
          }}
        >
          <DialogHeader>
            <DialogTitle>{words(parameter.key)}</DialogTitle>
            <DialogDescription>{t('editHelp')}</DialogDescription>
          </DialogHeader>
          <FormField label={`${t('value')} (${parameter.value.unit})`} error={valueError}>
            {(props) => (
              <Input
                {...props}
                inputMode="decimal"
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            )}
          </FormField>
          <FormField label={t('reason')} error={reason && reasonError ? reasonError : undefined}>
            {(props) => (
              <Input {...props} value={reason} onChange={(e) => setReason(e.target.value)} />
            )}
          </FormField>
          {update.error && <p className="text-sm text-destructive">{update.error.message}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {tc('cancel')}
            </Button>
            <Button type="submit" disabled={Boolean(valueError || reasonError) || update.isPending}>
              {t('save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
