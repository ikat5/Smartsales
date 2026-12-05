import { CalendarPlusIcon } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import type { Holiday } from '@/shared/api/generated/model'
import { FormField } from '@/shared/components/FormField'
import { QueryView } from '@/shared/components/states'
import { StatusPill } from '@/shared/components/StatusPill'
import { useFormat } from '@/shared/i18n/useFormat'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/shared/ui/alert-dialog'
import { Button } from '@/shared/ui/button'
import { Checkbox } from '@/shared/ui/checkbox'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog'
import { Input } from '@/shared/ui/input'
import { Label } from '@/shared/ui/label'
import { useCreateHoliday, useDeleteHoliday, useHolidays } from '../api'
import { holidayErrors } from '../model'
import { SectionIntro } from './SectionIntro'

export function HolidaysSection() {
  const { t } = useTranslation(['settings', 'common'])
  const f = useFormat()
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<Holiday>()
  const remove = useDeleteHoliday()
  const nameOf = (h: Holiday) => f.pick(h.name, h.nameBn)
  return (
    <>
      <SectionIntro
        action={
          <Button onClick={() => setAdding(true)}>
            <CalendarPlusIcon />
            {t('holidays.add')}
          </Button>
        }
      >
        {t('holidays.help')}
      </SectionIntro>
      <QueryView query={useHolidays()}>
        {(holidays) =>
          holidays.length === 0 ? (
            <p className="text-muted-foreground">{t('holidays.empty')}</p>
          ) : (
            <ul className="max-w-3xl divide-y rounded-md border bg-card">
              {holidays.map((h) => (
                <li key={h.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{nameOf(h)}</p>
                    <p className="text-xs text-muted-foreground">
                      {h.start === h.end
                        ? f.date(h.start)
                        : `${f.date(h.start)} – ${f.date(h.end)}`}
                    </p>
                  </div>
                  <StatusPill tone={h.tentative ? 'warning' : 'success'}>
                    {t(h.tentative ? 'holidays.expected' : 'holidays.confirmed')}
                  </StatusPill>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={t('holidays.removeName', { name: nameOf(h) })}
                    onClick={() => setRemoving(h)}
                  >
                    {t('holidays.remove')}
                  </Button>
                </li>
              ))}
            </ul>
          )
        }
      </QueryView>
      {adding && <AddHoliday onClose={() => setAdding(false)} />}
      {removing && (
        <AlertDialog open onOpenChange={(open) => !open && setRemoving(undefined)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {t('holidays.removeTitle', { name: nameOf(removing) })}
              </AlertDialogTitle>
              <AlertDialogDescription>{t('holidays.removeHelp')}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t('common:cancel')}</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                disabled={remove.isPending}
                onClick={() =>
                  remove.mutate(
                    { id: removing.id },
                    {
                      onSuccess: () => {
                        toast.success(t('holidays.removed'))
                        setRemoving(undefined)
                      },
                    },
                  )
                }
              >
                {t('holidays.remove')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </>
  )
}

const EMPTY = { name: '', nameBn: '', start: '', end: '', tentative: false }

function AddHoliday({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation(['settings', 'common'])
  const [value, setValue] = useState(EMPTY)
  const [touched, setTouched] = useState(false)
  const create = useCreateHoliday()
  const errors = holidayErrors(value)
  const set = (patch: Partial<typeof EMPTY>) => setValue({ ...value, ...patch })
  const nameError = touched && errors.name ? t('holidays.nameError') : undefined
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            setTouched(true)
            if (errors.name || errors.dates) return
            create.mutate(
              { data: { ...value, name: value.name.trim(), nameBn: value.nameBn.trim() } },
              {
                onSuccess: () => {
                  toast.success(t('holidays.added'))
                  onClose()
                },
              },
            )
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('holidays.addTitle')}</DialogTitle>
          </DialogHeader>
          <FormField label={t('holidays.nameEn')} error={nameError}>
            {(p) => (
              <Input {...p} value={value.name} onChange={(e) => set({ name: e.target.value })} />
            )}
          </FormField>
          <FormField label={t('holidays.nameBn')}>
            {(p) => (
              <Input
                {...p}
                lang="bn"
                value={value.nameBn}
                onChange={(e) => set({ nameBn: e.target.value })}
              />
            )}
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label={t('holidays.start')}>
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  value={value.start}
                  onChange={(e) => set({ start: e.target.value, end: value.end || e.target.value })}
                />
              )}
            </FormField>
            <FormField label={t('holidays.end')}>
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  min={value.start}
                  value={value.end}
                  onChange={(e) => set({ end: e.target.value })}
                />
              )}
            </FormField>
          </div>
          {touched && errors.dates && (
            <p role="alert" className="text-xs text-destructive">
              {t('holidays.dateError')}
            </p>
          )}
          <div className="flex items-center gap-2">
            <Checkbox
              id="tentative"
              checked={value.tentative}
              onCheckedChange={(tentative) => set({ tentative })}
            />
            <Label htmlFor="tentative">{t('holidays.tentative')}</Label>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('common:cancel')}
            </Button>
            <Button type="submit" disabled={create.isPending}>
              {t('holidays.add')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
