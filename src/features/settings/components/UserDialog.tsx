import { zodResolver } from '@hookform/resolvers/zod'
import { useForm, useWatch } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { useSelection } from '@/entities/plan/selection'
import { useTerritories } from '@/entities/territory/territory'
import { Role, type User } from '@/shared/api/generated/model'
import { FormField } from '@/shared/components/FormField'
import { Button } from '@/shared/ui/button'
import { Checkbox } from '@/shared/ui/checkbox'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog'
import { Input } from '@/shared/ui/input'
import { Label } from '@/shared/ui/label'
import { useInviteUser, useUpdateUser } from '../api'
import { userForm, type UserForm } from '../model'

const toggled = <T,>(list: readonly T[], item: T, on: boolean) =>
  on ? [...list, item] : list.filter((x) => x !== item)

export function UserDialog({ user, onClose }: { user?: User; onClose: () => void }) {
  const { t } = useTranslation(['settings', 'common'])
  const territories = useTerritories(useSelection().planVersionId).data ?? []
  const invite = useInviteUser()
  const update = useUpdateUser()
  const form = useForm<UserForm>({
    resolver: zodResolver(userForm),
    defaultValues: {
      name: user?.name ?? '',
      email: user?.email ?? '',
      roles: user?.roles ?? [],
      all: user ? user.territoryScope === 'all' : true,
      territories: user && user.territoryScope !== 'all' ? user.territoryScope : [],
    },
  })
  const { errors } = form.formState
  const [roles, all, chosen] = useWatch({
    control: form.control,
    name: ['roles', 'all', 'territories'],
  })
  const change = { shouldValidate: form.formState.isSubmitted }

  const save = form.handleSubmit((v) => {
    const territoryScope = v.all ? ('all' as const) : v.territories
    if (user) {
      update.mutate(
        { id: user.id, data: { roles: v.roles, territoryScope } },
        {
          onSuccess: () => {
            toast.success(t('users.saved'))
            onClose()
          },
        },
      )
    } else {
      invite.mutate(
        { data: { name: v.name, email: v.email, roles: v.roles, territoryScope } },
        {
          onSuccess: () => {
            toast.success(t('users.invited', { email: v.email }))
            onClose()
          },
        },
      )
    }
  })

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <form noValidate className="grid gap-4" onSubmit={(e) => void save(e)}>
          <DialogHeader>
            <DialogTitle>
              {user ? t('users.editTitle', { name: user.name }) : t('users.inviteTitle')}
            </DialogTitle>
          </DialogHeader>
          {!user && (
            <>
              <FormField
                label={t('users.name')}
                error={errors.name ? t('users.nameError') : undefined}
              >
                {(p) => <Input {...p} autoComplete="off" {...form.register('name')} />}
              </FormField>
              <FormField
                label={t('users.email')}
                error={errors.email ? t('users.emailError') : undefined}
              >
                {(p) => (
                  <Input {...p} type="email" autoComplete="off" {...form.register('email')} />
                )}
              </FormField>
            </>
          )}
          <fieldset>
            <legend className="mb-2 text-sm font-medium">{t('users.roles')}</legend>
            <div className="grid grid-cols-2 gap-2">
              {Object.values(Role).map((r) => (
                <div key={r} className="flex items-center gap-2">
                  <Checkbox
                    id={`role-${r}`}
                    checked={roles.includes(r)}
                    onCheckedChange={(on) => form.setValue('roles', toggled(roles, r, on), change)}
                  />
                  <Label htmlFor={`role-${r}`}>{t(`common:role.${r}`)}</Label>
                </div>
              ))}
            </div>
            {errors.roles && (
              <p role="alert" className="mt-1.5 text-xs text-destructive">
                {t('users.rolesError')}
              </p>
            )}
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">{t('users.scope')}</legend>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {[true, false].map((value) => (
                <label key={String(value)} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="scope"
                    className="accent-primary"
                    checked={all === value}
                    onChange={() => form.setValue('all', value, change)}
                  />
                  {t(value ? 'users.scopeAll' : 'users.scopeSome')}
                </label>
              ))}
            </div>
            {!all && (
              <div
                role="group"
                aria-label={t('users.scopeSome')}
                className="mt-2 grid max-h-48 grid-cols-2 gap-2 overflow-y-auto rounded-md border p-3"
              >
                {territories.map((x) => (
                  <div key={x.id} className="flex items-center gap-2">
                    <Checkbox
                      id={`scope-${x.id}`}
                      checked={chosen.includes(x.id)}
                      onCheckedChange={(on) =>
                        form.setValue('territories', toggled(chosen, x.id, on), change)
                      }
                    />
                    <Label htmlFor={`scope-${x.id}`} className="font-normal">
                      {x.name}
                    </Label>
                  </div>
                ))}
              </div>
            )}
            {errors.territories && (
              <p role="alert" className="mt-1.5 text-xs text-destructive">
                {t(
                  errors.territories.message === 'salesmanScope'
                    ? 'users.salesmanScope'
                    : 'users.scopeError',
                )}
              </p>
            )}
          </fieldset>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('common:cancel')}
            </Button>
            <Button type="submit" disabled={invite.isPending || update.isPending}>
              {user ? t('common:save') : t('users.send')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
