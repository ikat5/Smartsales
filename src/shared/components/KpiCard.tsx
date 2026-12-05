import type { ReactNode } from 'react'

/** One headline number. Put a NumberWithMeta inside for business numbers, or plain text for counts. */
export function KpiCard({
  title,
  children,
  footer,
}: {
  title: string
  children: ReactNode
  footer?: ReactNode
}) {
  return (
    <section className="flex flex-col rounded-md border bg-card p-4">
      <h2 className="mb-1.5 text-sm font-medium">{title}</h2>
      {children}
      {footer && <div className="mt-auto pt-3">{footer}</div>}
    </section>
  )
}
