import { cn } from 'cn'
import { Link } from '@tanstack/react-router'
import { CircleCheckIcon, TriangleAlertIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ChecklistItem, ChecklistKey } from '@/shared/api/generated/model'
import { useFormat } from '@/shared/i18n/useFormat'
import { buttonVariants } from '@/shared/ui/button'
import { Checkbox } from '@/shared/ui/checkbox'
import { CHECK_LINK } from '../model'

interface ApprovalChecklistProps {
  planId: string
  items: readonly ChecklistItem[]
  ticked: ReadonlySet<ChecklistKey>
  /** Left out when the reader cannot decide: the points stay readable without boxes to tick. */
  onTick?: (key: ChecklistKey, on: boolean) => void
}

export function ApprovalChecklist({ planId, items, ticked, onTick }: ApprovalChecklistProps) {
  const { t } = useTranslation('plans')
  const f = useFormat()
  return (
    <ul className="divide-y">
      {items.map(({ key, ok, count }) => {
        const name = t(`approve.check.${key}`)
        return (
          <li
            key={key}
            className={cn(
              'flex items-start gap-3 py-2.5',
              !ok && '-mx-2 rounded-md bg-warning-surface px-2',
            )}
          >
            {onTick && (
              <Checkbox
                id={`check-${key}`}
                className="mt-0.5"
                checked={ticked.has(key)}
                onCheckedChange={(on) => onTick(key, on)}
              />
            )}
            <div className="min-w-0 flex-1">
              {onTick ? <label htmlFor={`check-${key}`}>{name}</label> : name}
              <p className="mt-0.5 flex items-center gap-1 text-xs">
                {ok ? (
                  <>
                    <CircleCheckIcon aria-hidden className="size-3.5 text-success" />
                    <span className="text-muted-foreground">
                      {count > 0
                        ? t(`approve.open.${key}`, { n: f.number(count) })
                        : t('approve.clear')}
                    </span>
                  </>
                ) : (
                  <>
                    <TriangleAlertIcon aria-hidden className="size-3.5 text-warning" />
                    <span className="font-medium text-warning">
                      {t(`approve.open.${key}`, { n: f.number(count) })}
                    </span>
                  </>
                )}
              </p>
            </div>
            <Link
              {...CHECK_LINK[key]}
              search={{ plan: planId, ...CHECK_LINK[key].search }}
              aria-label={t('approve.lookAt', { name })}
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              {t('approve.look')}
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
