import { CheckIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Permission } from '@/shared/api/generated/model'
import { QueryView } from '@/shared/components/states'
import { useRoles } from '../api'
import { SectionIntro } from './SectionIntro'

export function RolesSection() {
  const { t } = useTranslation(['settings', 'common'])
  return (
    <>
      <SectionIntro>
        {t('roles.help')} {t('roles.salesmanNote')}
      </SectionIntro>
      <QueryView query={useRoles()}>
        {(roles) => (
          <div
            role="region"
            aria-label={t('section.roles')}
            tabIndex={0}
            className="overflow-x-auto rounded-md border bg-card"
          >
            <table className="w-full min-w-3xl">
              <thead className="bg-muted text-xs">
                <tr>
                  <th scope="col" className="px-3 py-2 text-left font-medium">
                    {t('roles.permission')}
                  </th>
                  {roles.map((r) => (
                    <th key={r.role} scope="col" className="px-3 py-2 text-center font-medium">
                      {t(`common:role.${r.role}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Object.values(Permission).map((p) => (
                  <tr key={p} className="border-t">
                    <th scope="row" className="px-3 py-1.5 text-left font-normal">
                      {t(`permission.${p}`)}
                    </th>
                    {roles.map((r) => (
                      <td key={r.role} className="px-3 py-1.5 text-center">
                        {r.permissions.includes(p) ? (
                          <>
                            <CheckIcon aria-hidden className="mx-auto size-4 text-primary" />
                            <span className="sr-only">{t('roles.yes')}</span>
                          </>
                        ) : (
                          <span className="sr-only">{t('roles.no')}</span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </QueryView>
    </>
  )
}
