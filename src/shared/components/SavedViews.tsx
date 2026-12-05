import { BookmarkIcon, Trash2Icon } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/shared/ui/popover'

type ViewSearch = Record<string, string | undefined>

interface ViewStore {
  views: Record<string, { name: string; search: ViewSearch }[]>
  save: (page: string, name: string, search: ViewSearch) => void
  remove: (page: string, name: string) => void
}

const useViews = create<ViewStore>()(
  persist(
    (set) => ({
      views: {},
      save: (page, name, search) =>
        set((s) => ({
          views: {
            ...s.views,
            [page]: [...(s.views[page] ?? []).filter((v) => v.name !== name), { name, search }],
          },
        })),
      remove: (page, name) =>
        set((s) => ({
          views: { ...s.views, [page]: (s.views[page] ?? []).filter((v) => v.name !== name) },
        })),
    }),
    { name: 'smartsales.views' },
  ),
)

interface SavedViewsProps {
  /** Include the tenant, so views never cross companies on a shared computer. */
  page: string
  current: ViewSearch
  onApply: (search: ViewSearch) => void
}

/** Filter combinations kept on this device. */
export function SavedViews({ page, current, onApply }: SavedViewsProps) {
  const { t } = useTranslation()
  const { views, save, remove } = useViews()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const list = views[page] ?? []
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button variant="outline" />}>
        <BookmarkIcon />
        {t('views.title')}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72">
        <PopoverTitle>{t('views.title')}</PopoverTitle>
        {list.length === 0 && <p className="text-muted-foreground">{t('views.empty')}</p>}
        <ul>
          {list.map((v) => (
            <li key={v.name} className="flex items-center gap-1">
              <Button
                variant="ghost"
                className="min-w-0 flex-1 justify-start"
                onClick={() => {
                  onApply(v.search)
                  setOpen(false)
                }}
              >
                <span className="truncate">{v.name}</span>
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t('views.delete', { name: v.name })}
                onClick={() => remove(page, v.name)}
              >
                <Trash2Icon />
              </Button>
            </li>
          ))}
        </ul>
        <form
          className="flex gap-2 border-t pt-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (!name.trim()) return
            save(page, name.trim(), current)
            setName('')
          }}
        >
          <Input
            aria-label={t('views.name')}
            placeholder={t('views.name')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={40}
          />
          <Button type="submit" disabled={!name.trim()}>
            {t('save')}
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  )
}
