import { LayersIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/shared/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu'

interface LayerToggleProps<K extends string> {
  layers: readonly { key: K; label: string }[]
  shown: Record<K, boolean>
  onToggle: (key: K, shown: boolean) => void
}

export function LayerToggle<K extends string>({ layers, shown, onToggle }: LayerToggleProps<K>) {
  const { t } = useTranslation()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" />}>
        <LayersIcon />
        {t('map.layers')}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-52">
        {layers.map((l) => (
          <DropdownMenuCheckboxItem
            key={l.key}
            checked={shown[l.key]}
            onCheckedChange={(on) => onToggle(l.key, on)}
            closeOnClick={false}
          >
            {l.label}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
