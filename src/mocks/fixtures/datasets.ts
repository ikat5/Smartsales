import type { DatasetDefinition } from '@/shared/api/generated/model'

export const DATASETS: DatasetDefinition[] = [
  {
    dataset: 'shops',
    requiredColumns: ['code', 'name', 'type', 'district'],
    optionalColumns: ['name_bn', 'importance', 'visits_per_month', 'lat', 'lng'],
  },
  {
    dataset: 'products',
    requiredColumns: ['sku', 'name', 'pack_size', 'category'],
    optionalColumns: ['name_bn', 'lead_time_days'],
  },
  {
    dataset: 'sales',
    requiredColumns: ['date', 'shop_code', 'sku', 'quantity'],
    optionalColumns: ['amount_bdt'],
  },
  {
    dataset: 'inventory',
    requiredColumns: ['date', 'sku', 'usable_quantity'],
    optionalColumns: ['confirmed_receipts'],
  },
]
