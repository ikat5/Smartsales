import { createFileRoute } from '@tanstack/react-router'
import { NotServed } from '@/app/NotServed'

// No backend for this screen yet; hidden from the menu (docs/api_contract_differences.md).
export const Route = createFileRoute('/_app/targets_/reconciliation')({ component: NotServed })
