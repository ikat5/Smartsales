import { ChevronRightIcon } from 'lucide-react'
import type { ReactNode } from 'react'

/** Folded-away numbers for analysts, so the main page stays simple. */
export function Details({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group rounded-xl bg-card shadow-card">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 font-medium">
        <ChevronRightIcon
          aria-hidden
          className="size-4 transition-transform group-open:rotate-90"
        />
        {title}
      </summary>
      <div className="space-y-4 border-t p-4">{children}</div>
    </details>
  )
}
