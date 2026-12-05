import i18n from 'i18next'
import { toast } from 'sonner'
import { registerSW } from 'virtual:pwa-register'

/** A new version waits until the user agrees, so a half-filled form is never lost to a reload. */
export function startPwa() {
  const update = registerSW({
    onNeedRefresh: () =>
      toast(i18n.t('update.ready'), {
        duration: Infinity,
        action: { label: i18n.t('update.reload'), onClick: () => void update(true) },
      }),
  })
}
