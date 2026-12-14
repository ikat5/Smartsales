import { XIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { FilterBar, SelectFilter } from '@/shared/components/FilterBar'
import { PageHeader } from '@/shared/components/PageHeader'
import { EmptyState, QueryView } from '@/shared/components/states'
import { Button } from '@/shared/ui/button'
import { AUDIT_PAGE_SIZE, useAuditLog } from '../api'
import { ENTITY_TYPES, type AuditSearch } from '../model'
import { AuditTimeline, Pager } from './AuditTimeline'

interface AuditPageProps {
  search: AuditSearch
  onSearch: (search: AuditSearch) => void
}

export function AuditPage({ search, onSearch }: AuditPageProps) {
  const { t } = useTranslation('audit')
  const query = useAuditLog(search)
  const set = (patch: Partial<AuditSearch>) => onSearch({ ...search, page: undefined, ...patch })
  const { page = 1, ...filters } = search
  return (
    <div className="max-w-5xl">
      <PageHeader title={t('title')} description={t('description')} />
      <FilterBar active={Object.values(filters).some(Boolean)} onClear={() => onSearch({})}>
        <SelectFilter
          label={t('entity')}
          value={search.type}
          onChange={(type) => set({ type })}
          options={ENTITY_TYPES.map((x) => ({ value: x, label: t(`type.${x}`) }))}
        />
        {search.entity && (
          <Chip
            label={t('subject', { id: search.entity })}
            onRemove={() => set({ entity: undefined })}
          />
        )}
      </FilterBar>
      <QueryView query={query}>
        {(data) =>
          data.items.length === 0 ? (
            <EmptyState title={t('emptyTitle')}>{t('empty')}</EmptyState>
          ) : (
            <>
              <AuditTimeline entries={data.items} onEntity={(id) => set({ entity: id })} />
              <Pager
                page={page}
                pages={Math.ceil(data.total / AUDIT_PAGE_SIZE)}
                total={data.total}
                onPage={(n) => onSearch({ ...search, page: n === 1 ? undefined : n })}
              />
            </>
          )
        }
      </QueryView>
    </div>
  )
}

function Chip({ label, onRemove }: { label: string; onRemove: () => void }) {
  const { t } = useTranslation('audit')
  return (
    <Button variant="secondary" size="sm" title={t('remove')} onClick={onRemove}>
      {label}
      <XIcon />
    </Button>
  )
}
