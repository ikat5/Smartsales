import { useNavigate } from '@tanstack/react-router'
import { LogOutIcon, MoonIcon, RepeatIcon, SunIcon, UserRoundIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useJobTray } from '@/entities/job/job'
import { usePlans } from '@/entities/plan/plan'
import { usePlanMonths, useSelection } from '@/entities/plan/selection'
import { DigitToggle, LanguageToggle } from '@/entities/session/LanguageToggle'
import { useMe } from '@/entities/session/session'
import { JobTray } from '@/features/jobs/components/JobTray'
import { logout } from '@/shared/api/generated/endpoints/auth/auth'
import { setAccessToken } from '@/shared/api/http'
import { clearCache } from '@/shared/api/query-client'
import { SelectMenu } from '@/shared/components/SelectMenu'
import { useFormat } from '@/shared/i18n/useFormat'
import { monthPeriod } from '@/shared/lib/dates'
import { isSalesmanOnly } from '@/shared/lib/rbac'
import { usePrefs } from '@/shared/state/prefs'
import { Button } from '@/shared/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu'

function PlanVersionPicker() {
  const { t } = useTranslation()
  const f = useFormat()
  const navigate = useNavigate()
  const plans = usePlans()
  const { planVersionId } = useSelection()
  if (!plans.data) return null
  return (
    <SelectMenu
      label={t('topbar.plan')}
      hideLabel
      value={planVersionId}
      onChange={(plan) => void navigate({ to: '.', search: (s) => ({ ...s, plan }) })}
      options={plans.data.map((p) => ({
        value: p.id,
        label: `v${f.number(p.number)} · ${p.name} · ${t(`planStatus.${p.status}`)}`,
      }))}
      className="max-w-[min(24rem,100%)]"
    />
  )
}

function PeriodPicker() {
  const { t } = useTranslation()
  const f = useFormat()
  const navigate = useNavigate()
  const months = usePlanMonths()
  const { month } = useSelection()
  return (
    <SelectMenu
      label={t('topbar.month')}
      hideLabel
      value={month}
      onChange={(next) => void navigate({ to: '.', search: (s) => ({ ...s, month: next }) })}
      options={months.map((m) => ({ value: m, label: f.period(monthPeriod(m)) }))}
    />
  )
}

function UserMenu() {
  const { t } = useTranslation()
  const me = useMe()
  const navigate = useNavigate()
  const { theme, setTheme } = usePrefs()
  const signOut = async () => {
    // Local sign-out must work even when the server cannot be reached.
    await logout().catch(() => undefined)
    useJobTray.getState().reset()
    await navigate({ to: '/login', search: {} })
    setAccessToken(null)
    await clearCache()
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon" aria-label={t('topbar.account')} />}
      >
        <UserRoundIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel>
            <span className="block text-sm text-foreground">{me.name}</span>
            <span className="block font-normal text-muted-foreground">
              {me.roles.map((r) => t(`role.${r}`)).join(', ')}
            </span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
          {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
          {t('topbar.theme')}: {theme === 'dark' ? t('topbar.light') : t('topbar.dark')}
        </DropdownMenuItem>
        {me.roles.includes('owner') && (
          <DropdownMenuItem onClick={() => void navigate({ to: '/select-tenant' })}>
            <RepeatIcon />
            {t('topbar.switchCompany')}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={() => void signOut()}>
          <LogOutIcon />
          {t('topbar.signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function TopBar({ leading }: { leading: ReactNode }) {
  const planning = !isSalesmanOnly(useMe())
  return (
    <header className="flex min-h-13 flex-wrap items-center gap-2 border-b bg-card px-3 py-2 md:px-4">
      {leading}
      {planning && (
        <div className="order-last flex w-full min-w-0 gap-2 md:order-none md:w-auto">
          <PlanVersionPicker />
          <div className="shrink-0">
            <PeriodPicker />
          </div>
        </div>
      )}
      <div className="ml-auto flex items-center gap-0.5">
        <JobTray />
        <DigitToggle />
        <LanguageToggle />
        <UserMenu />
      </div>
    </header>
  )
}
