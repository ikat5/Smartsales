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
    <section className="flex flex-col rounded-xl bg-card p-4 shadow-card">
      <h2 className="mb-2 text-[13px] font-medium text-muted-foreground">{title}</h2>
      {children}
      {footer && <div className="mt-auto pt-3">{footer}</div>}
    </section>
  )
}
