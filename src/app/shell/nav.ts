import type { LinkProps } from '@tanstack/react-router'
import {
  ActivityIcon,
  CalendarDaysIcon,
  ChartColumnIcon,
  ClipboardListIcon,
  DownloadIcon,
  FactoryIcon,
  FileClockIcon,
  GitCompareArrowsIcon,
  LayoutDashboardIcon,
  LayersIcon,
  MapIcon,
  MapPinCheckIcon,
  MapPinOffIcon,
  RouteIcon,
  RouteOffIcon,
  ScaleIcon,
  SettingsIcon,
  TargetIcon,
  TimerIcon,
  TrendingUpIcon,
  UploadIcon,
  type LucideIcon,
} from 'lucide-react'
import type { Permission, User } from '@/shared/api/generated/model'
import { can, isSalesmanOnly } from '@/shared/lib/rbac'

interface NavItem {
  label:
    | 'overview'
    | 'uploads'
    | 'coverage'
    | 'manualQueue'
    | 'territories'
    | 'calendar'
    | 'workload'
    | 'deferred'
    | 'targets'
    | 'reconciliation'
    | 'forecast'
    | 'production'
    | 'scenarios'
    | 'plans'
    | 'fairness'
    | 'kpis'
    | 'audit'
    | 'jobs'
    | 'exports'
    | 'settings'
    | 'today'
    | 'myRoute'
    | 'myTargets'
  link: LinkProps
  icon: LucideIcon
  permission?: Permission
  /** Highlight only on the exact path, for parents that have sibling pages below them. */
  exact?: boolean
  /** A sibling page whose address starts with this one's, but which has its own entry. */
  except?: string
}

export interface NavGroup {
  label?: 'data' | 'field' | 'targetsGroup' | 'supply' | 'decide' | 'system'
  items: NavItem[]
}

const GROUPS: NavGroup[] = [
  {
    items: [
      {
        label: 'overview',
        link: { to: '/' },
        icon: LayoutDashboardIcon,
        permission: 'target.view',
        exact: true,
      },
    ],
  },
  {
    label: 'targetsGroup',
    items: [
      {
        label: 'targets',
        link: { to: '/targets' },
        icon: TargetIcon,
        permission: 'target.view',
        except: '/targets/reconciliation',
      },
      {
        label: 'reconciliation',
        link: { to: '/targets/reconciliation' },
        icon: ScaleIcon,
        permission: 'target.view',
      },
    ],
  },
  {
    label: 'field',
    items: [
      {
        label: 'territories',
        link: { to: '/territories' },
        icon: MapIcon,
        permission: 'territory.view',
      },
      {
        label: 'calendar',
        link: { to: '/beats/calendar' },
        icon: CalendarDaysIcon,
        permission: 'territory.view',
      },
      {
        label: 'workload',
        link: { to: '/beats/workload' },
        icon: TimerIcon,
        permission: 'territory.view',
      },
      {
        label: 'deferred',
        link: { to: '/beats/deferred' },
        icon: RouteOffIcon,
        permission: 'territory.view',
      },
    ],
  },
  {
    label: 'supply',
    items: [
      {
        label: 'forecast',
        link: { to: '/forecast' },
        icon: TrendingUpIcon,
        permission: 'forecast.view',
        exact: true,
      },
      {
        label: 'production',
        link: { to: '/forecast/production' },
        icon: FactoryIcon,
        permission: 'forecast.view',
      },
      {
        label: 'scenarios',
        link: { to: '/forecast/scenarios' },
        icon: LayersIcon,
        permission: 'forecast.view',
      },
    ],
  },
  {
    label: 'decide',
    items: [
      {
        label: 'plans',
        link: { to: '/plans' },
        icon: GitCompareArrowsIcon,
        permission: 'target.view',
      },
      {
        label: 'fairness',
        link: { to: '/reports/fairness' },
        icon: ChartColumnIcon,
        permission: 'target.view',
      },
      {
        label: 'kpis',
        link: { to: '/reports/kpis' },
        icon: ActivityIcon,
        permission: 'target.view',
      },
    ],
  },
  {
    label: 'data',
    items: [
      {
        label: 'uploads',
        link: { to: '/data/uploads' },
        icon: UploadIcon,
        permission: 'data.view',
      },
      {
        label: 'coverage',
        link: { to: '/data/coverage' },
        icon: MapPinCheckIcon,
        permission: 'data.view',
      },
      {
        label: 'manualQueue',
        link: { to: '/data/manual-queue' },
        icon: MapPinOffIcon,
        permission: 'data.view',
      },
    ],
  },
  {
    label: 'system',
    items: [
      { label: 'audit', link: { to: '/audit' }, icon: FileClockIcon, permission: 'audit.view' },
      { label: 'jobs', link: { to: '/jobs' }, icon: ActivityIcon },
      {
        label: 'exports',
        link: { to: '/exports' },
        icon: DownloadIcon,
        permission: 'export.create',
      },
      {
        label: 'settings',
        link: { to: '/settings/users' },
        icon: SettingsIcon,
        permission: 'settings.manage',
      },
    ],
  },
]

export function navFor(user: User, today: string): NavGroup[] {
  if (isSalesmanOnly(user)) {
    return [
      {
        items: [
          { label: 'today', link: { to: '/me/today' }, icon: ClipboardListIcon },
          {
            label: 'myRoute',
            link: { to: '/beats/$salesmanId/$date', params: { salesmanId: 'me', date: today } },
            icon: RouteIcon,
          },
          { label: 'myTargets', link: { to: '/targets' }, icon: TargetIcon },
        ],
      },
    ]
  }
  return GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((i) => !i.permission || can(user, i.permission)),
  })).filter((g) => g.items.length > 0)
}
