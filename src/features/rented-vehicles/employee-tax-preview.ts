import type { DriverTaxPolicy } from './tax-policy'

/** معاينة أولية فقط، لا تكتب في الكشوف. الحساب المالي النهائي يجب أن يكون في قاعدة البيانات. */
export function previewEmployeeDriverTax(
  gross: number,
  vehicleIds: readonly string[],
  policy: DriverTaxPolicy | null,
): number {
  if (!Number.isFinite(gross) || gross < 0) throw new Error('TAX_GROSS_INVALID')
  if (vehicleIds.some((id) => !id)) throw new Error('TAX_ID_REQUIRED')
  if (!policy || vehicleIds.length === 0) return 0
  if (
    !Number.isFinite(policy.amount) ||
    policy.amount < 0 ||
    (policy.mode === 'percent' && policy.amount > 100)
  )
    throw new Error('TAX_POLICY_INVALID')
  const raw =
    policy.mode === 'percent'
      ? (gross * policy.amount) / 100
      : policy.amount * new Set(vehicleIds).size
  const cents = Math.round((raw + Number.EPSILON) * 100)
  if (!Number.isSafeInteger(cents)) throw new Error('TAX_AMOUNT_INVALID')
  return cents / 100
}
