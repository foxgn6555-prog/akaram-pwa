/** واجهة تجريبية للمسودة فقط؛ لا تربطها بالبوابة قبل اعتماد ترحيل قاعدة البيانات. */
import { sdkGuard, sdkVoid, supabase } from './client'
import type { DriverTaxPolicy } from '@features/rented-vehicles/tax-policy'

export interface UnifiedTaxDriver {
  driver_id: string
  employee_id: string | null
  external_driver_id: string | null
  employee_name: string | null
  external_name: string | null
  mode: 'fixed' | 'percent' | null
  amount: number | string | null
  reason: string | null
  locked: boolean
}

const monthStart = (month: string) => {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('UNIFIED_TAX_MONTH_INVALID')
  return `${month}-01`
}
const read = <T>(name: string, args: Record<string, unknown>) =>
  sdkGuard(supabase.rpc(name as never, args as never)) as Promise<T>
const write = (name: string, args: Record<string, unknown>) =>
  sdkVoid(supabase.rpc(name as never, args as never))

export const unifiedRentedTax = {
  list: (month: string) =>
    read<UnifiedTaxDriver[]>('deputy_unified_tax_rule_list', { p_month: monthStart(month) }),
  createIdentity: (employee: string | null, external: string | null, reason: string) =>
    read<string>('deputy_unified_tax_identity_create', {
      p_employee: employee,
      p_external: external,
      p_reason: reason,
    }),
  linkIdentity: (
    driver: string,
    employee: string | null,
    external: string | null,
    reason: string,
  ) =>
    write('deputy_unified_tax_identity_link', {
      p_driver: driver,
      p_employee: employee,
      p_external: external,
      p_reason: reason,
    }),
  setRule: (driver: string, month: string, policy: DriverTaxPolicy, reason: string) =>
    write('deputy_unified_tax_rule_set', {
      p_driver: driver,
      p_month: monthStart(month),
      p_mode: policy.mode,
      p_amount: policy.amount,
      p_reason: reason,
    }),
  clearRule: (driver: string, month: string, reason: string) =>
    write('deputy_unified_tax_rule_clear', {
      p_driver: driver,
      p_month: monthStart(month),
      p_reason: reason,
    }),
  confirmMatch: (driver: string, month: string, reason: string) =>
    read<string>('deputy_unified_tax_confirm_match', {
      p_driver: driver,
      p_month: monthStart(month),
      p_reason: reason,
    }),
  confirmDistinct: (driver: string, month: string, reason: string) =>
    read<string>('deputy_unified_tax_confirm_distinct', {
      p_driver: driver,
      p_month: monthStart(month),
      p_reason: reason,
    }),
  reviewVehicle: (driver: string, month: string, vehicle: string, add: boolean, basis: string) =>
    write('deputy_unified_tax_vehicle_review', {
      p_driver: driver,
      p_month: monthStart(month),
      p_vehicle: vehicle,
      p_add: add,
      p_basis: basis,
    }),
}
