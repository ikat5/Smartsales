import { cn } from 'cn'
import type { ReactNode } from 'react'

interface PanelProps {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
  flush?: boolean
}

export function Panel({
  title,
  description,
  actions,
  children,
  className,
  flush = false,
}: PanelProps) {
  return (
    <section className={cn('min-w-0 rounded-xl bg-card shadow-card', className)}>
      <div className="flex flex-wrap items-start justify-between gap-2 px-4 pt-3 pb-2">
        <div className="min-w-0">
          <h2 className="font-semibold tracking-[-0.01em]">{title}</h2>
          {description && (
            <p className="max-w-[75ch] text-xs text-muted-foreground">{description}</p>
          )}
        </div>
        {actions}
      </div>
      <div className={flush ? '' : 'px-4 pb-4'}>{children}</div>
    </section>
  )
}
