import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import type { Constraints } from '@/shared/api/generated/model'
import { FormField } from '@/shared/components/FormField'
import { QueryView } from '@/shared/components/states'
import { useFormat } from '@/shared/i18n/useFormat'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { useConstraints, useUpdateConstraints } from '../api'
import { CONSTRAINT_FIELDS, wholeNumberIn } from '../model'
import { SectionIntro } from './SectionIntro'

const GROUPS = Object.keys(CONSTRAINT_FIELDS) as (keyof typeof CONSTRAINT_FIELDS)[]
const FIELDS = GROUPS.flatMap((g) => CONSTRAINT_FIELDS[g])

export function ConstraintsSection() {
  const { t } = useTranslation('settings')
  const query = useConstraints()
  return (
    <>
      <SectionIntro>{t('constraints.help')}</SectionIntro>
      <QueryView query={query}>
        {(data) => <RulesForm key={query.dataUpdatedAt} current={data} />}
      </QueryView>
    </>
  )
}

function RulesForm({ current }: { current: Constraints }) {
  const { t } = useTranslation('settings')
  const f = useFormat()
  const [text, setText] = useState<Partial<Record<keyof Constraints, string>>>({})
  const update = useUpdateConstraints()
  const valueOf = (key: keyof Constraints) => text[key] ?? String(current[key])
  const invalid = FIELDS.some(([key, range]) => wholeNumberIn(valueOf(key), range) === null)
  const changed = FIELDS.some(([key, range]) => wholeNumberIn(valueOf(key), range) !== current[key])
  return (
    <form
      noValidate
      className="max-w-2xl space-y-6"
      onSubmit={(e) => {
        e.preventDefault()
        const data = { ...current }
        for (const [key, range] of FIELDS) {
          const value = wholeNumberIn(valueOf(key), range)
          if (value === null) return
          data[key] = value
        }
        update.mutate({ data }, { onSuccess: () => toast.success(t('constraints.saved')) })
      }}
    >
      {GROUPS.map((g) => (
        <fieldset key={g} className="rounded-md border bg-card p-4">
          <legend className="float-left mb-3 w-full font-semibold">
            {t(`constraints.group.${g}`)}
          </legend>
          <div className="clear-both grid gap-4 sm:grid-cols-2">
            {CONSTRAINT_FIELDS[g].map(([key, range]) => {
              const limits = { min: f.number(range[0]), max: f.number(range[1]) }
              const bad = wholeNumberIn(valueOf(key), range) === null
              return (
                <FormField
                  key={key}
                  label={t(`constraints.field.${key}`)}
                  help={bad ? undefined : t('constraints.range', limits)}
                  error={bad ? t('constraints.error', limits) : undefined}
                >
                  {(p) => (
                    <Input
                      {...p}
                      inputMode="numeric"
                      value={valueOf(key)}
                      onChange={(e) => setText({ ...text, [key]: e.target.value })}
                    />
                  )}
                </FormField>
              )
            })}
          </div>
        </fieldset>
      ))}
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={invalid || !changed || update.isPending}>
          {t('constraints.save')}
        </Button>
        {!changed && (
          <span className="text-xs text-muted-foreground">{t('constraints.unchanged')}</span>
        )}
      </div>
    </form>
  )
}
