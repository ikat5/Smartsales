export const SCENARIOS = [
  'low_confidence_shop',
  'infeasible_territory',
  'job_cancelled',
  'job_fallback',
  'forbidden_territory',
  'upload_formula_injection',
  'upload_bad_schema',
  'eid_in_m2',
  'plan_conflict_409',
  'slow_network',
  'offline',
] as const
export type Scenario = (typeof SCENARIOS)[number]

const KEY = 'smartsales.mock.scenario'
let active: Scenario | null = null

const isScenario = (v: string | null): v is Scenario => SCENARIOS.some((s) => s === v)

/** ?scenario=name selects a scenario for this tab; ?scenario= (empty) clears it. */
export function initScenario(search: string) {
  const fromUrl = new URLSearchParams(search).get('scenario')
  if (fromUrl !== null) {
    if (isScenario(fromUrl)) sessionStorage.setItem(KEY, fromUrl)
    else sessionStorage.removeItem(KEY)
  }
  const stored = sessionStorage.getItem(KEY)
  active = isScenario(stored) ? stored : null
}

export const scenarioIs = (s: Scenario) => active === s
export const getScenario = () => active
export function setScenario(s: Scenario | null) {
  active = s
}
