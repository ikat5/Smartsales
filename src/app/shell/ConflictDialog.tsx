import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useConflict } from '@/shared/state/conflict'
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

export function ConflictDialog() {
  const { t } = useTranslation()
  const client = useQueryClient()
  const { detail, clear } = useConflict()
  return (
    <AlertDialog open={detail !== null} onOpenChange={(open) => !open && clear()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('conflict.title')}</AlertDialogTitle>
          <AlertDialogDescription>
            {detail} {t('conflict.body')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('close')}</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              clear()
              void client.invalidateQueries()
            }}
          >
            {t('conflict.reload')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
