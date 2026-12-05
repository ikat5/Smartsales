import { useQueryClient } from '@tanstack/react-query'
import { CloudOffIcon } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { useConnectivity } from '@/shared/state/connectivity'
import { Button } from '@/shared/ui/button'

function subscribe(notify: () => void) {
  window.addEventListener('online', notify)
  window.addEventListener('offline', notify)
  return () => {
    window.removeEventListener('online', notify)
    window.removeEventListener('offline', notify)
  }
}

export function OfflineBanner() {
  const { t } = useTranslation()
  const client = useQueryClient()
  const online = useSyncExternalStore(subscribe, () => navigator.onLine)
  const reachable = useConnectivity((s) => s.reachable)
  return (
    <div role="status">
      {(!online || !reachable) && (
        <div className="flex items-center gap-2 border-b bg-warning-surface px-4 py-1.5 text-warning">
          <CloudOffIcon aria-hidden className="size-4 shrink-0" />
          <span className="flex-1">{online ? t('offline.unreachable') : t('offline.banner')}</span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void client.refetchQueries({ type: 'active' })}
          >
            {t('retry')}
          </Button>
        </div>
      )}
    </div>
  )
}
