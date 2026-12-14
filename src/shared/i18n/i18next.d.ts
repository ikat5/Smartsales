import 'i18next'
import type audit from '../../../public/locales/en/audit.json'
import type auth from '../../../public/locales/en/auth.json'
import type beats from '../../../public/locales/en/beats.json'
import type common from '../../../public/locales/en/common.json'
import type dashboard from '../../../public/locales/en/dashboard.json'
import type distribution from '../../../public/locales/en/distribution.json'
import type exportsNs from '../../../public/locales/en/exports.json'
import type forecast from '../../../public/locales/en/forecast.json'
import type intake from '../../../public/locales/en/intake.json'
import type jobs from '../../../public/locales/en/jobs.json'
import type plans from '../../../public/locales/en/plans.json'
import type production from '../../../public/locales/en/production.json'
import type reports from '../../../public/locales/en/reports.json'
import type settings from '../../../public/locales/en/settings.json'
import type targets from '../../../public/locales/en/targets.json'
import type territories from '../../../public/locales/en/territories.json'
import type today from '../../../public/locales/en/today.json'

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'common'
    resources: {
      audit: typeof audit
      auth: typeof auth
      beats: typeof beats
      common: typeof common
      dashboard: typeof dashboard
      distribution: typeof distribution
      exports: typeof exportsNs
      forecast: typeof forecast
      intake: typeof intake
      jobs: typeof jobs
      plans: typeof plans
      production: typeof production
      reports: typeof reports
      settings: typeof settings
      targets: typeof targets
      territories: typeof territories
      today: typeof today
    }
  }
}
