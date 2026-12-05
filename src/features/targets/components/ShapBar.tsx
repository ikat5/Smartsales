import { cn } from 'cn'
import type { ShapContribution } from '@/shared/api/generated/model'
import { useFormat } from '@/shared/i18n/useFormat'

export function ShapBar({ items }: { items: readonly ShapContribution[] }) {
  const f = useFormat()
  const sorted = [...items].sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution))
  const max = Math.max(1, ...items.map((i) => Math.abs(i.contribution)))
  return (
    <ul className="space-y-1">
      {sorted.map((i) => {
        const width = `${(Math.abs(i.contribution) / max) * 50}%`
        const up = i.contribution >= 0
        return (
          <li key={i.feature} className="grid grid-cols-[10rem_1fr_3rem] items-center gap-3">
            <span>{f.pick(i.label, i.labelBn)}</span>
            <span aria-hidden className="relative block h-4">
              <span className="absolute inset-y-0 left-1/2 w-px bg-border" />
              <span
                className={cn(
                  'absolute inset-y-0.5',
                  up ? 'left-1/2 rounded-r-sm bg-primary' : 'right-1/2 rounded-l-sm bg-warning',
                )}
                style={{ width }}
              />
            </span>
            <span className="text-right tabular-nums">{f.signed(i.contribution)}</span>
          </li>
        )
      })}
    </ul>
  )
}
