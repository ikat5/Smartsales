import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import type { Role, User } from '@/shared/api/generated/model'
import { NetworkError } from '@/shared/api/http'
import { FormField } from '@/shared/components/FormField'
import { env } from '@/shared/config/env'
import { Alert, AlertDescription } from '@/shared/ui/alert'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { useSignIn } from '../api'
import { AuthLayout } from './AuthLayout'

const schema = z.object({
  email: z.email('emailInvalid'),
  password: z.string().min(1, 'passwordRequired'),
})
type Form = z.infer<typeof schema>

const DEMO_PASSWORD = 'demo1234'
const DEMO_ROLES: Role[] = ['manager', 'planner', 'salesman', 'owner', 'admin', 'auditor']
const usesMockAuth =
  env.apiMode === 'mock' || (env.apiMode === 'hybrid' && !env.realDomains.includes('auth'))

interface LoginPageProps {
  expired: boolean
  onSignedIn: (user: User | null) => void
}

export function LoginPage({ expired, onSignedIn }: LoginPageProps) {
  const { t } = useTranslation(['auth', 'common'])
  const signIn = useSignIn()
  const form = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '' },
  })
  const { errors } = form.formState
  const message = (m: string | undefined) =>
    m === 'emailInvalid' || m === 'passwordRequired' ? t(m) : undefined

  const submit = form.handleSubmit((values) => signIn.mutate(values, { onSuccess: onSignedIn }))

  return (
    <AuthLayout title={t('title')} description={t('tagline')}>
      <form onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
        {expired && !signIn.isError && (
          <Alert>
            <AlertDescription>{t('expired')}</AlertDescription>
          </Alert>
        )}
        {signIn.isError && (
          <Alert variant="destructive">
            <AlertDescription>
              {signIn.error instanceof NetworkError
                ? t('common:error.network')
                : signIn.error.message}
            </AlertDescription>
          </Alert>
        )}
        <FormField label={t('email')} error={message(errors.email?.message)}>
          {(p) => (
            <Input
              {...p}
              type="email"
              autoComplete="username"
              className="h-9"
              {...form.register('email')}
            />
          )}
        </FormField>
        <FormField label={t('password')} error={message(errors.password?.message)}>
          {(p) => (
            <Input
              {...p}
              type="password"
              autoComplete="current-password"
              className="h-9"
              {...form.register('password')}
            />
          )}
        </FormField>
        <Button type="submit" size="lg" className="w-full" disabled={signIn.isPending}>
          {signIn.isPending ? t('submitting') : t('submit')}
        </Button>
      </form>

      {usesMockAuth && (
        <section aria-labelledby="demo-accounts" className="mt-8 border-t pt-5">
          <h2 id="demo-accounts" className="font-medium">
            {t('demoTitle')}
          </h2>
          <p className="mt-1 mb-3 text-xs text-muted-foreground">
            {t('demoHelp', { password: DEMO_PASSWORD })}
          </p>
          <div className="flex flex-wrap gap-2">
            {DEMO_ROLES.map((role) => (
              <Button
                key={role}
                variant="outline"
                size="sm"
                onClick={() => form.reset({ email: `${role}@demo.bd`, password: DEMO_PASSWORD })}
              >
                {t(`common:role.${role}`)}
              </Button>
            ))}
          </div>
        </section>
      )}
    </AuthLayout>
  )
}
