import { useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Can } from '@/entities/session/PermissionGate'
import type { PlanVersion } from '@/shared/api/generated/model'
import { ReasonDialog } from '@/shared/components/ReasonDialog'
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
import { ifMatch, usePublishPlan, useRestorePlan, useSubmitPlan } from '../api'

/** The one next step a version can take, if any. Deciding about a waiting plan has its own page. */
export function PlanActions({ plan }: { plan: PlanVersion }) {
  const { t } = useTranslation(['plans', 'common'])
  const f = useFormat()
  const navigate = useNavigate()
  const [asking, setAsking] = useState(false)
  const submit = useSubmitPlan()
  const publish = usePublishPlan()
  const restore = useRestorePlan()
  const n = f.number(plan.number)
  const request = { id: plan.id, headers: ifMatch(plan) }

  if (plan.status === 'draft') {
    return (
      <Can permission="target.override" otherwise="disable">
        <Button
          size="sm"
          disabled={submit.isPending}
          aria-label={t('submitVersion', { n })}
          onClick={() => submit.mutate(request, { onSuccess: () => toast.success(t('submitted')) })}
        >
          {t('submit')}
        </Button>
      </Can>
    )
  }
  if (plan.status === 'approved') {
    return (
      <>
        <Can permission="plan.publish" otherwise="disable">
          <Button size="sm" aria-label={t('publishVersion', { n })} onClick={() => setAsking(true)}>
            {t('publish')}
          </Button>
        </Can>
        <AlertDialog open={asking} onOpenChange={setAsking}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t('publishTitle', { n })}</AlertDialogTitle>
              <AlertDialogDescription>{t('publishHelp')}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t('common:cancel')}</AlertDialogCancel>
              <AlertDialogAction
                disabled={publish.isPending}
                onClick={() =>
                  publish.mutate(request, {
                    onSuccess: () => {
                      toast.success(t('published', { n }))
                      setAsking(false)
                    },
                  })
                }
              >
                {t('publish')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </>
    )
  }
  if (plan.status === 'superseded') {
    return (
      <>
        <Can permission="plan.restore" otherwise="disable">
          <Button
            size="sm"
            variant="outline"
            aria-label={t('restoreVersion', { n })}
            onClick={() => setAsking(true)}
          >
            {t('restore')}
          </Button>
        </Can>
        <ReasonDialog
          open={asking}
          onClose={() => setAsking(false)}
          title={t('restoreTitle', { n })}
          description={t('restoreHelp')}
          confirmLabel={t('restore')}
          pending={restore.isPending}
          onConfirm={(reason) =>
            restore.mutate(
              { id: plan.id, data: { reason } },
              {
                onSuccess: (draft) => {
                  toast.success(t('restored', { n: f.number(draft.number) }))
                  setAsking(false)
                  void navigate({ to: '/plans' })
                },
              },
            )
          }
        />
      </>
    )
  }
  return null
}
