import { useTranslation } from 'react-i18next'
import type { Unit } from '@/shared/api/generated/model'
import { useFormat } from '@/shared/i18n/useFormat'
import { netBalance, netRequirement, type NetRequirementInput } from '../lib/net-requirement'

interface FormulaExplainerProps {
  input: NetRequirementInput
  reported: number
  unit: Unit
}

/** Shows the sum digit by digit, and says so when the server's answer is different. */
export function FormulaExplainer({ input, reported, unit }: FormulaExplainerProps) {
  const { t } = useTranslation(['production', 'common'])
  const f = useFormat()
  const result = netRequirement(input)
  const lines = [
    { sign: '', label: t('formula.demand'), value: input.demand },
    { sign: '+', label: t('formula.ending'), value: input.desiredEndingInventory },
    { sign: '−', label: t('formula.opening'), value: input.usableOpeningInventory },
    { sign: '−', label: t('formula.receipts'), value: input.confirmedReceipts },
  ]
  return (
    <div>
      <table className="w-full">
        <tbody>
          {lines.map((l) => (
            <tr key={l.label}>
              <td className="w-5 py-1 text-muted-foreground">{l.sign}</td>
              <th scope="row" className="py-1 text-left font-normal">
                {l.label}
              </th>
              <td className="py-1 text-right">{f.number(l.value)}</td>
            </tr>
          ))}
          <tr className="border-t-2 border-foreground/40 font-semibold">
            <td className="py-1.5">=</td>
            <th scope="row" className="py-1.5 text-left">
              {t('formula.result')}
            </th>
            <td className="py-1.5 text-right">
              {f.number(result)}{' '}
              <span className="text-xs font-normal text-muted-foreground">
                {t(`common:unit.${unit}`)}
              </span>
            </td>
          </tr>
        </tbody>
      </table>
      {netBalance(input) < 0 && (
        <p className="mt-1 text-xs text-muted-foreground">{t('formula.zero')}</p>
      )}
      {Math.abs(result - reported) > 0.5 && (
        <p role="alert" className="mt-2 rounded-md bg-danger-surface p-2.5 text-destructive">
          {t('formula.mismatch', { n: f.number(reported) })}
        </p>
      )}
    </div>
  )
}
