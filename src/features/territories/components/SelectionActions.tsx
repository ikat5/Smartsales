import { ArrowRightLeftIcon, ListPlusIcon, LockIcon } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Can } from '@/entities/session/PermissionGate'
import type { Shop, Territory } from '@/shared/api/generated/model'
import { ReasonDialog } from '@/shared/components/ReasonDialog'
import { SelectMenu } from '@/shared/components/SelectMenu'
import { useFormat } from '@/shared/i18n/useFormat'
import { Button } from '@/shared/ui/button'
import { useAddToManualQueue, useReassignShops, useUpdateTerritories } from '../api'

interface SelectionActionsProps {
  shops: readonly Shop[]
  territories: readonly Territory[]
  onDone: () => void
}

/** The same three actions for shops drawn on the map and shops ticked in a list. */
export function SelectionActions({ shops, territories, onDone }: SelectionActionsProps) {
  const { t } = useTranslation(['territories', 'common'])
  const f = useFormat()
  const [dialog, setDialog] = useState<'reassign' | 'queue' | 'lock' | null>(null)
  const [target, setTarget] = useState('')
  const reassign = useReassignShops()
  const queue = useAddToManualQueue()
  const update = useUpdateTerritories()

  const shopIds = shops.map((s) => s.id)
  const touched = new Set(shops.map((s) => s.territoryId))
  const toLock = territories.filter((x) => touched.has(x.id) && !x.locked)
  const close = () => setDialog(null)
  const finish = (message: string) => {
    toast.success(message)
    close()
    onDone()
  }

  return (
    <Can permission="territory.edit">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => setDialog('reassign')}>
          <ArrowRightLeftIcon />
          {t('selection.reassign')}
        </Button>
        <Button size="sm" variant="outline" onClick={() => setDialog('queue')}>
          <ListPlusIcon />
          {t('selection.queue')}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={toLock.length === 0}
          onClick={() => setDialog('lock')}
        >
          <LockIcon />
          {t('selection.lock')}
        </Button>
      </div>

      <ReasonDialog
        open={dialog === 'reassign'}
        onClose={close}
        title={t('selection.reassign')}
        description={`${t('selection.count', { n: f.number(shops.length) })}. ${t('selection.reassignHelp')}`}
        confirmLabel={t('selection.reassign')}
        pending={reassign.isPending}
        ready={target !== ''}
        onConfirm={(reason) =>
          reassign.mutate(
            { data: { shopIds, territoryId: target, reason } },
            {
              onSuccess: ({ changed, skipped }) =>
                finish(
                  skipped > 0
                    ? t('selection.movedSkipped', {
                        n: f.number(changed),
                        skipped: f.number(skipped),
                      })
                    : t('selection.moved', { n: f.number(changed) }),
                ),
            },
          )
        }
      >
        <SelectMenu
          label={t('selection.to')}
          value={target}
          onChange={setTarget}
          options={territories
            .filter((x) => !x.locked)
            .map((x) => ({ value: x.id, label: x.name }))}
          className="w-full"
        />
      </ReasonDialog>

      <ReasonDialog
        open={dialog === 'queue'}
        onClose={close}
        title={t('selection.queue')}
        description={t('selection.count', { n: f.number(shops.length) })}
        confirmLabel={t('selection.queue')}
        pending={queue.isPending}
        onConfirm={(reason) =>
          queue.mutate(
            { data: { shopIds, reason } },
            { onSuccess: ({ changed }) => finish(t('selection.queued', { n: f.number(changed) })) },
          )
        }
      />

      <ReasonDialog
        open={dialog === 'lock'}
        onClose={close}
        title={t('selection.lock')}
        description={t('selection.lockHelp', { names: toLock.map((x) => x.name).join(', ') })}
        confirmLabel={t('selection.lock')}
        pending={update.isPending}
        onConfirm={(reason) =>
          update.mutate(
            { ids: toLock.map((x) => x.id), change: { locked: true, reason }, readFirst: true },
            { onSuccess: () => finish(t('selection.lockedDone', { n: f.number(toLock.length) })) },
          )
        }
      />
    </Can>
  )
}
