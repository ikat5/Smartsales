import { useQuery } from '@tanstack/react-query'
import {
  getGetConstraintsQueryOptions,
  getListHolidaysQueryOptions,
  getListRolesQueryOptions,
  getListUsersQueryOptions,
  useCreateHoliday as useCreateHolidayMutation,
  useDeleteHoliday as useDeleteHolidayMutation,
  useInviteUser as useInviteUserMutation,
  useUpdateConstraints as useUpdateConstraintsMutation,
  useUpdateProduct as useUpdateProductMutation,
  useUpdateUser as useUpdateUserMutation,
} from '@/shared/api/generated/endpoints/settings/settings'
import { invalidatePaths, tq } from '@/shared/api/query'
import { queryClient } from '@/shared/api/query-client'

export const useUsers = () => useQuery(tq(getListUsersQueryOptions()))
export const useRoles = () => useQuery(tq(getListRolesQueryOptions()))
export const useConstraints = () => useQuery(tq(getGetConstraintsQueryOptions()))
export const useHolidays = () => useQuery(tq(getListHolidaysQueryOptions()))

const refresh = (...paths: string[]) => ({
  mutation: { onSuccess: () => invalidatePaths(queryClient, '/audit', ...paths) },
})

export const useInviteUser = () => useInviteUserMutation(refresh('/settings/users'))
export const useUpdateUser = () => useUpdateUserMutation(refresh('/settings/users'))
export const useUpdateProduct = () =>
  useUpdateProductMutation(refresh('/products', '/forecasts', '/production'))
export const useUpdateConstraints = () =>
  useUpdateConstraintsMutation(refresh('/settings/constraints'))
export const useCreateHoliday = () =>
  useCreateHolidayMutation(refresh('/settings/holidays', '/forecasts'))
export const useDeleteHoliday = () =>
  useDeleteHolidayMutation(refresh('/settings/holidays', '/forecasts'))
