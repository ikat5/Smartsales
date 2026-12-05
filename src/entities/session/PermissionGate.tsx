import { cloneElement, type ReactElement, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { Permission } from '@/shared/api/generated/model'
import type { Scope } from '@/shared/lib/rbac'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/ui/tooltip'
import { useCan } from './session'

interface HideProps {
  permission: Permission
  scope?: Scope
  otherwise?: 'hide'
  children: ReactNode
}
interface DisableProps {
  permission: Permission
  scope?: Scope
  otherwise: 'disable'
  children: ReactElement<{ disabled?: boolean; focusableWhenDisabled?: boolean }>
}

/** Hides or disables an action the person may not use. The API is what actually enforces it. */
export function Can(props: HideProps | DisableProps) {
  const { t } = useTranslation()
  const allowed = useCan()(props.permission, props.scope)
  if (allowed) return props.children
  if (props.otherwise !== 'disable') return null
  return (
    <Tooltip>
      {/* Stays focusable so keyboard and screen-reader users also get the explanation. */}
      <TooltipTrigger
        render={cloneElement(props.children, { disabled: true, focusableWhenDisabled: true })}
      />
      <TooltipContent>{t('permission.denied')}</TooltipContent>
    </Tooltip>
  )
}
