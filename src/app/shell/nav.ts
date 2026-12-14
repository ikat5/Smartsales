import type { LinkProps } from '@tanstack/react-router'
import {
  ActivityIcon,
  CalendarDaysIcon,
  ClipboardListIcon,
  DatabaseIcon,
  FileClockIcon,
  GitCompareArrowsIcon,
  LayoutDashboardIcon,
  LayersIcon,
  MapIcon,
  NetworkIcon,
  RouteOffIcon,
  ScaleIcon,
  SlidersHorizontalIcon,
  TargetIcon,
  TimerIcon,
  TrendingUpIcon,
  TruckIcon,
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
    | 'myTargets'
    | 'network'
    | 'trucks'
    | 'parameters'
    | 'datasets'
  link: LinkProps
  icon: LucideIcon
  permission?: Permission
  /** Highlight only on the exact path, for parents that have sibling pages below them. */
  exact?: boolean
  /** A sibling page whose address starts with this one's, but which has its own entry. */
  except?: string
}

export interface NavGroup {
  label?: 'data' | 'field' | 'targetsGroup' | 'supply' | 'distribution' | 'decide' | 'system'
  items: NavItem[]
}

// Only screens the backend serves. Uploads, coverage, manual queue, reconciliation, production,
// KPI series, exports and settings have no backend yet and are hidden (see docs/frontend_integration.md).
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
      { label: 'targets', link: { to: '/targets' }, icon: TargetIcon, permission: 'target.view' },
      {
        label: 'fairness',
        link: { to: '/reports/fairness' },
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
        permission: 'beat.optimize',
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
        label: 'scenarios',
        link: { to: '/forecast/scenarios' },
        icon: LayersIcon,
        permission: 'forecast.view',
      },
    ],
  },
  {
    label: 'distribution',
    items: [
      { label: 'network', link: { to: '/network' }, icon: NetworkIcon, permission: 'data.view' },
      { label: 'trucks', link: { to: '/trucks' }, icon: TruckIcon, permission: 'data.view' },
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
    ],
  },
  {
    label: 'system',
    items: [
      { label: 'audit', link: { to: '/audit' }, icon: FileClockIcon, permission: 'audit.view' },
      { label: 'jobs', link: { to: '/jobs' }, icon: ActivityIcon },
      {
        label: 'parameters',
        link: { to: '/parameters' },
        icon: SlidersHorizontalIcon,
        permission: 'data.view',
      },
      { label: 'datasets', link: { to: '/datasets' }, icon: DatabaseIcon, permission: 'data.view' },
    ],
  },
]

export function navFor(user: User): NavGroup[] {
  if (isSalesmanOnly(user)) {
    return [
      {
        items: [
          { label: 'today', link: { to: '/me/today' }, icon: ClipboardListIcon },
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
