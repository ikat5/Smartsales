import { cn } from 'cn'
import { useId } from 'react'
import { Label } from '@/shared/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select'

interface SelectMenuProps<T extends string> {
  label: string
  hideLabel?: boolean
  value: T
  onChange: (value: T) => void
  options: readonly { value: T; label: string }[]
  disabled?: boolean
  className?: string
}

export function SelectMenu<T extends string>({
  label,
  hideLabel,
  value,
  onChange,
  options,
  disabled,
  className,
}: SelectMenuProps<T>) {
  const id = useId()
  return (
    <div className={cn('min-w-0', !hideLabel && 'grid justify-items-start gap-1.5')}>
      {!hideLabel && <Label htmlFor={id}>{label}</Label>}
      <Select
        items={options}
        value={value}
        onValueChange={(v) => v !== null && onChange(v)}
        disabled={disabled}
      >
        <SelectTrigger
          id={id}
          aria-label={hideLabel ? label : undefined}
          className={cn('max-w-full bg-card', className)}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false}>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
