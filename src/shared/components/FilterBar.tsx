import { SearchIcon, XIcon } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { SelectMenu } from './SelectMenu'

interface FilterBarProps {
  active: boolean
  onClear: () => void
  children: ReactNode
  trailing?: ReactNode
}

export function FilterBar({ active, onClear, children, trailing }: FilterBarProps) {
  const { t } = useTranslation()
  return (
    <div role="search" aria-label={t('filters')} className="mb-3 flex flex-wrap items-center gap-2">
      {children}
      {active && (
        <Button variant="ghost" size="sm" onClick={onClear}>
          <XIcon />
          {t('clearFilters')}
        </Button>
      )}
      {trailing && <div className="ml-auto flex items-center gap-2">{trailing}</div>}
    </div>
  )
}

interface SearchFilterProps {
  value: string | undefined
  onChange: (value: string | undefined) => void
  label: string
}

/** Waits for a pause in typing, so each keystroke is not a request and a history entry. */
export function SearchFilter({ value = '', onChange, label }: SearchFilterProps) {
  const [text, setText] = useState(value)
  const [synced, setSynced] = useState(value)
  const latest = useRef(onChange)
  if (synced !== value) {
    // The URL changed from outside (clear filters, saved view, back button).
    setSynced(value)
    setText(value)
  }
  useEffect(() => {
    latest.current = onChange
  })
  useEffect(() => {
    if (text === value) return
    const timer = setTimeout(() => latest.current(text.trim() || undefined), 300)
    return () => clearTimeout(timer)
  }, [text, value])
  return (
    <div className="relative w-full sm:w-60">
      <SearchIcon
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        type="search"
        aria-label={label}
        placeholder={label}
        value={text}
        onChange={(e) => setText(e.target.value)}
        className="bg-card pl-8"
      />
    </div>
  )
}

interface SelectFilterProps<T extends string> {
  label: string
  value: T | undefined
  onChange: (value: T | undefined) => void
  options: readonly { value: T; label: string }[]
}

const ANY = '__any'

export function SelectFilter<T extends string>({
  label,
  value,
  onChange,
  options,
}: SelectFilterProps<T>) {
  const { t } = useTranslation()
  return (
    <SelectMenu<T | typeof ANY>
      label={label}
      hideLabel
      value={value ?? ANY}
      onChange={(v) => onChange(v === ANY ? undefined : v)}
      options={[{ value: ANY, label: `${label}: ${t('all')}` }, ...options]}
      className="max-w-56"
    />
  )
}
