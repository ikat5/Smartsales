import type { ReactNode } from 'react'

export function SectionIntro({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
      <p className="max-w-[75ch] text-muted-foreground">{children}</p>
      {action}
    </div>
  )
}
