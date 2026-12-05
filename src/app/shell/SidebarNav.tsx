import { Link, useLocation } from '@tanstack/react-router'
import { cn } from 'cn'
import { useTranslation } from 'react-i18next'
import { useConfig, useMe } from '@/entities/session/session'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/ui/tooltip'
import { navFor } from './nav'

interface SidebarNavProps {
  collapsed?: boolean
  onNavigate?: () => void
}

export function SidebarNav({ collapsed = false, onNavigate }: SidebarNavProps) {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const groups = navFor(useMe(), useConfig().businessDate)
  return (
    <nav aria-label={t('nav.main')} className="flex-1 overflow-y-auto px-2 pb-4">
      {groups.map((group, i) => (
        <div key={group.label ?? i} className="mt-3 first:mt-1">
          {group.label && !collapsed && (
            <h2 className="px-2 pb-1 text-xs font-medium text-muted-foreground">
              {t(`nav.${group.label}`)}
            </h2>
          )}
          <ul className="space-y-0.5">
            {group.items.map(({ label, link, icon: Icon, exact = false, except }) => {
              const anchor = (
                <Link
                  {...link}
                  onClick={onNavigate}
                  activeOptions={{ exact: exact || pathname === except, includeSearch: false }}
                  aria-label={collapsed ? t(`nav.${label}`) : undefined}
                  className={cn(
                    'relative flex h-8 items-center gap-2.5 rounded-md px-2 text-foreground/80 outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
                    'data-[status=active]:bg-accent data-[status=active]:font-medium data-[status=active]:text-accent-foreground data-[status=active]:before:absolute data-[status=active]:before:inset-y-2 data-[status=active]:before:-left-2 data-[status=active]:before:w-0.5 data-[status=active]:before:rounded-full data-[status=active]:before:bg-primary',
                    collapsed && 'justify-center',
                  )}
                >
                  <Icon aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
                  {!collapsed && <span className="truncate">{t(`nav.${label}`)}</span>}
                </Link>
              )
              return (
                <li key={label}>
                  {collapsed ? (
                    <Tooltip>
                      <TooltipTrigger render={anchor} />
                      <TooltipContent side="right">{t(`nav.${label}`)}</TooltipContent>
                    </Tooltip>
                  ) : (
                    anchor
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </nav>
  )
}
