import { Outlet } from '@tanstack/react-router'
import { cn } from 'cn'
import { MenuIcon, PanelLeftCloseIcon, PanelLeftOpenIcon } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { env } from '@/shared/config/env'
import { usePrefs } from '@/shared/state/prefs'
import { Button } from '@/shared/ui/button'
import { Sheet, SheetContent, SheetTitle } from '@/shared/ui/sheet'
import { ConflictDialog } from './ConflictDialog'
import { OfflineBanner } from './OfflineBanner'
import { SidebarNav } from './SidebarNav'
import { DemoNotice } from './DemoNotice'
import { TopBar } from './TopBar'

const ScenarioPanel =
  env.apiMode === 'real' ? () => null : lazy(() => import('../dev/ScenarioPanel'))

export function AppShell() {
  const { t } = useTranslation()
  const { sidebarCollapsed: collapsed, toggleSidebar } = usePrefs()
  const [mobileOpen, setMobileOpen] = useState(false)
  return (
    <div className="flex h-dvh">
      <a
        href="#content"
        className="sr-only z-50 rounded-md bg-primary px-3 py-2 text-primary-foreground focus:not-sr-only focus:absolute focus:top-2 focus:left-2"
      >
        {t('skipToContent')}
      </a>

      <aside
        aria-label={t('appName')}
        className={cn(
          'hidden shrink-0 flex-col border-r bg-card md:flex',
          collapsed ? 'w-13' : 'w-58',
        )}
      >
        <div className="flex h-13 items-center justify-between gap-2 px-3">
          {!collapsed && (
            <span className="flex items-center gap-2 font-semibold">
              <img src="/favicon.svg" alt="" className="size-5" />
              {t('appName')}
            </span>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={toggleSidebar}
            aria-label={collapsed ? t('nav.expand') : t('nav.collapse')}
          >
            {collapsed ? <PanelLeftOpenIcon /> : <PanelLeftCloseIcon />}
          </Button>
        </div>
        <SidebarNav collapsed={collapsed} />
        {!collapsed && (
          <Suspense>
            <ScenarioPanel />
          </Suspense>
        )}
      </aside>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="gap-0 pt-3">
          <SheetTitle className="px-4 pb-2">{t('appName')}</SheetTitle>
          <SidebarNav onNavigate={() => setMobileOpen(false)} />
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          leading={
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label={t('menu')}
            >
              <MenuIcon />
            </Button>
          }
        />
        <OfflineBanner />
        <DemoNotice />
        <main
          id="content"
          // 0, not -1: a page with nothing to tab to must still scroll from the keyboard (axe scrollable-region-focusable).
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
          tabIndex={0}
          className="min-h-0 flex-1 overflow-y-auto p-3 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset md:p-5"
        >
          <Outlet />
        </main>
      </div>
      <ConflictDialog />
    </div>
  )
}
