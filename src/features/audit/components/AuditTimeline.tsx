import { Link, type LinkProps } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { useCan } from '@/entities/session/session'
import type { AuditLogEntry, Permission } from '@/shared/api/generated/model'
import { useFormat } from '@/shared/i18n/useFormat'
import { Button, buttonVariants } from '@/shared/ui/button'
import { fieldChanges } from '../lib/changes'

function entityLink({ type, id }: AuditLogEntry['entity']): [LinkProps, Permission] | null {
  switch (type) {
    case 'target':
      return [{ to: '/targets/$targetId', params: { targetId: id } }, 'target.view']
    case 'territory':
      return [{ to: '/territories/$territoryId', params: { territoryId: id } }, 'territory.view']
    case 'plan':
      return [{ to: '/plans/$planId/approve', params: { planId: id } }, 'target.view']
    case 'upload':
      return [{ to: '/data/uploads/$uploadId', params: { uploadId: id } }, 'data.view']
    default:
      return null
  }
}

interface AuditTimelineProps {
  entries: readonly AuditLogEntry[]
  onActor: (id: string) => void
  onEntity: (id: string) => void
}

export function AuditTimeline({ entries, onActor, onEntity }: AuditTimelineProps) {
  const f = useFormat()
  const dayOf = (e: AuditLogEntry) => e.at.slice(0, 10)
  const days = [...new Set(entries.map(dayOf))]
  return (
    <div className="space-y-5">
      {days.map((day) => (
        <section key={day} aria-labelledby={`day-${day}`}>
          <h2 id={`day-${day}`} className="mb-2 font-semibold">
            {f.date(day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          </h2>
          <ol className="divide-y rounded-md border bg-card">
            {entries
              .filter((e) => dayOf(e) === day)
              .map((entry) => (
                <Entry key={entry.id} entry={entry} onActor={onActor} onEntity={onEntity} />
              ))}
          </ol>
        </section>
      ))}
    </div>
  )
}

type EntryProps = Omit<AuditTimelineProps, 'entries'> & { entry: AuditLogEntry }

function Entry({ entry: e, onActor, onEntity }: EntryProps) {
  const { t, i18n } = useTranslation(['audit', 'common'])
  const f = useFormat()
  const can = useCan()
  const link = entityLink(e.entity)
  const changes = fieldChanges(e.before, e.after)
  // New kinds of entries may reach this page before their translation does.
  const known = (key: string, fallback: string) =>
    i18n.exists(key, { ns: 'audit' }) ? t(key as 'title') : fallback
  return (
    <li className="grid gap-x-4 gap-y-1 px-4 py-3 sm:grid-cols-[6rem_1fr_auto]">
      <time dateTime={e.at} className="text-muted-foreground">
        {f.clock(e.at.slice(11, 16))}
      </time>
      <div className="min-w-0">
        <p className="font-medium">{known(`action.${e.action}`, e.action)}</p>
        <p className="text-xs text-muted-foreground">
          <button
            type="button"
            title={t('onlyPerson', { name: e.actor.name })}
            onClick={() => onActor(e.actor.id)}
            className="cursor-pointer underline-offset-4 hover:underline"
          >
            {e.actor.name}
          </button>
          , {t(`common:role.${e.actor.role}`)} · {known(`type.${e.entity.type}`, e.entity.type)}{' '}
          <button
            type="button"
            title={t('onlyEntity', { id: e.entity.id })}
            onClick={() => onEntity(e.entity.id)}
            className="cursor-pointer underline-offset-4 hover:underline"
          >
            {e.entity.id}
          </button>
        </p>
        {e.reason && (
          <p className="mt-1">
            <span className="text-muted-foreground">{t('reason')}: </span>
            {e.reason}
          </p>
        )}
        {changes.length > 0 && (
          <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 text-xs">
            {changes.map((c) => (
              <div key={c.field} className="contents">
                <dt className="text-muted-foreground">{known(`field.${c.field}`, c.field)}</dt>
                <dd className="break-all">
                  {c.before !== undefined && (
                    <del>
                      <span className="sr-only">{t('before')} </span>
                      {known(`value.${c.before}`, c.before)}
                    </del>
                  )}{' '}
                  {c.after !== undefined && (
                    <ins className="no-underline">
                      <span className="sr-only">{t('after')} </span>
                      {known(`value.${c.after}`, c.after)}
                    </ins>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      {link && can(link[1]) && (
        <Link
          {...link[0]}
          aria-label={t('openEntity', { id: e.entity.id })}
          className={buttonVariants({
            variant: 'ghost',
            size: 'sm',
            className: 'justify-self-start',
          })}
        >
          {t('open')}
        </Link>
      )}
    </li>
  )
}

interface PagerProps {
  page: number
  pages: number
  total: number
  onPage: (page: number) => void
}

export function Pager({ page, pages, total, onPage }: PagerProps) {
  const { t } = useTranslation('audit')
  const f = useFormat()
  return (
    <div className="mt-4 flex items-center gap-3">
      <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        {t('previous')}
      </Button>
      <span className="text-muted-foreground">
        {t('page', { n: f.number(page), all: f.number(pages) })} ·{' '}
        {t('total', { n: f.number(total) })}
      </span>
      <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        {t('next')}
      </Button>
    </div>
  )
}
