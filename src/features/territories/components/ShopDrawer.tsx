import { useTranslation } from 'react-i18next'
import type { Shop, Territory } from '@/shared/api/generated/model'
import { Drawer } from '@/shared/components/Drawer'
import { QueryView } from '@/shared/components/states'
import { useFormat } from '@/shared/i18n/useFormat'
import { useShop } from '../api'
import { SelectionActions } from './SelectionActions'

interface ShopDrawerProps {
  shopId: string
  territories: readonly Territory[]
  onClose: () => void
}

export function ShopDrawer({ shopId, territories, onClose }: ShopDrawerProps) {
  const { t } = useTranslation(['territories', 'common'])
  const f = useFormat()
  const query = useShop(shopId)
  const details = (s: Shop): [string, string][] => [
    [
      t('shop.territory'),
      territories.find((x) => x.id === s.territoryId)?.name ?? t('common:none'),
    ],
    [t('shop.importance'), t(`common:importance.${s.importance}`)],
    [t('shop.visits'), f.number(s.visitFrequencyPerMonth)],
    [t('shop.type'), t(`common:shopType.${s.type}`)],
    [t('shop.status'), t(`common:shopStatus.${s.status}`)],
    [t('shop.district'), f.district(s.district)],
    [t('shop.area'), t(`common:urbanRural.${s.urbanRural}`)],
    [t('shop.location'), t(`common:locationStatus.${s.locationStatus}`)],
  ]
  return (
    <Drawer
      open
      onClose={onClose}
      title={query.data ? f.pick(query.data.name, query.data.nameBn) : t('common:loading')}
      description={query.data?.code}
      footer={
        query.data && (
          <SelectionActions shops={[query.data]} territories={territories} onDone={onClose} />
        )
      }
    >
      <QueryView query={query}>
        {(shop) => (
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
            {details(shop).map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        )}
      </QueryView>
    </Drawer>
  )
}
