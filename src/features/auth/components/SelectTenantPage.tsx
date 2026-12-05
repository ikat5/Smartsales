import { useQuery } from '@tanstack/react-query'
import { ChevronRightIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { User } from '@/shared/api/generated/model'
import { QueryView } from '@/shared/components/states'
import { myTenantsOptions, useSelectTenant } from '../api'
import { AuthLayout } from './AuthLayout'

export function SelectTenantPage({ onSelected }: { onSelected: (user: User) => void }) {
  const { t } = useTranslation('auth')
  const tenants = useQuery(myTenantsOptions())
  const select = useSelectTenant()
  return (
    <AuthLayout title={t('tenantTitle')} description={t('tenantHelp')}>
      <QueryView query={tenants}>
        {(list) => (
          <ul className="divide-y rounded-md border bg-card">
            {list.map((tenant) => (
              <li key={tenant.id}>
                <button
                  type="button"
                  disabled={select.isPending}
                  onClick={() => select.mutate(tenant.id, { onSuccess: onSelected })}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                >
                  <span>
                    <span className="block font-medium">{tenant.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {t(`plan.${tenant.plan}`)}
                    </span>
                  </span>
                  <ChevronRightIcon aria-hidden className="size-4 text-muted-foreground" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </QueryView>
    </AuthLayout>
  )
}
