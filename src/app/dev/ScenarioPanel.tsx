import { useTranslation } from 'react-i18next'
import { getScenario, SCENARIOS } from '@/mocks/scenarios'
import { SelectMenu } from '@/shared/components/SelectMenu'

/** Shown only while mocks are active. Switching reloads, because fixtures are built for one scenario. */
export default function ScenarioPanel() {
  const { t } = useTranslation()
  return (
    <div className="border-t p-3">
      <p className="mb-1.5 text-xs text-muted-foreground">{t('topbar.mockMode')}</p>
      <SelectMenu
        label={t('topbar.scenario')}
        hideLabel
        value={getScenario() ?? 'none'}
        onChange={(s) => {
          const url = new URL(window.location.href)
          url.searchParams.set('scenario', s === 'none' ? '' : s)
          window.location.assign(url)
        }}
        options={[
          { value: 'none', label: t('topbar.scenarioNone') },
          ...SCENARIOS.map((s) => ({ value: s, label: s })),
        ]}
        className="w-full"
      />
    </div>
  )
}
