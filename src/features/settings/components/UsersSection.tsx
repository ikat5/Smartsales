import { UserPlusIcon } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMe } from '@/entities/session/session'
import type { User } from '@/shared/api/generated/model'
import { QueryView } from '@/shared/components/states'
import { useFormat } from '@/shared/i18n/useFormat'
import { Button } from '@/shared/ui/button'
import { useUsers } from '../api'
import { SectionIntro } from './SectionIntro'
import { UserDialog } from './UserDialog'

export function UsersSection() {
  const { t } = useTranslation(['settings', 'common'])
  const f = useFormat()
  const me = useMe()
  const [editing, setEditing] = useState<User | 'new'>()
  const th = 'px-3 py-2 text-left text-xs font-medium'
  return (
    <>
      <SectionIntro
        action={
          <Button onClick={() => setEditing('new')}>
            <UserPlusIcon />
            {t('users.invite')}
          </Button>
        }
      >
        {t('users.help')}
      </SectionIntro>
      <QueryView query={useUsers()}>
        {(users) => (
          <div
            role="region"
            aria-label={t('section.users')}
            tabIndex={0}
            className="overflow-x-auto rounded-md border bg-card"
          >
            <table className="w-full min-w-2xl">
              <thead className="bg-muted">
                <tr>
                  <th scope="col" className={th}>
                    {t('users.name')}
                  </th>
                  <th scope="col" className={th}>
                    {t('users.roles')}
                  </th>
                  <th scope="col" className={th}>
                    {t('users.scope')}
                  </th>
                  <th scope="col" className={`${th} text-right`}>
                    {t('users.actions')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className="border-t">
                    <th scope="row" className="px-3 py-2 text-left font-normal">
                      <span className="font-medium">{u.name}</span>
                      <span className="block text-xs text-muted-foreground">{u.email}</span>
                    </th>
                    <td className="px-3 py-2">
                      {u.roles.map((r) => t(`common:role.${r}`)).join(', ')}
                    </td>
                    <td className="px-3 py-2">
                      {u.territoryScope === 'all'
                        ? t('users.scopeAll')
                        : t('users.scopeCount', {
                            count: u.territoryScope.length,
                            n: f.number(u.territoryScope.length),
                          })}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {u.id === me.id ? (
                        <span title={t('users.self')} className="text-muted-foreground">
                          {t('users.you')}
                        </span>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          aria-label={t('users.editTitle', { name: u.name })}
                          onClick={() => setEditing(u)}
                        >
                          {t('users.edit')}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </QueryView>
      {editing && (
        <UserDialog
          user={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(undefined)}
        />
      )}
    </>
  )
}
