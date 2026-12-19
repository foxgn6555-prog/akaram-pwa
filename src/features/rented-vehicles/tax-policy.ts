/** قواعد الضريبة المشتركة. لا تربط السجلات ولا تعدّل الكشوف بمفردها. */
export type DriverTaxPolicy =
  { mode: 'fixed'; amount: number } | { mode: 'percent'; amount: number }

export interface TaxEntitlement {
  /** معرّف موثوق للمستحق نفسه؛ لا يُستنتج من الاسم. */
  entitlementId: string
  source: 'employee_payroll' | 'rented_settlement'
  /** هوية السائق الموحّدة بعد التحقق اليدوي من الربط عند الحاجة. */
  driverId: string
  vehicleId: string
  month: string
  gross: number
  policy: DriverTaxPolicy | null
}

export interface TaxDecision {
  entitlement: TaxEntitlement
  amount: number
}

/**
 * اختيار صف واحد فقط لكل مستحق موحّد، وإلا يفشل بأمان.
 * يجب على المستدعي إثبات تطابق المستحقات والهوية قبل منحها معرّفاً مشتركاً.
 */
export function calculateDriverTax(entries: readonly TaxEntitlement[]): TaxDecision[] {
  const groups = new Map<string, TaxEntitlement[]>()
  for (const entry of entries) {
    if (!entry.entitlementId || !entry.driverId || !entry.vehicleId)
      throw new Error('TAX_ID_REQUIRED')
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(entry.month)) throw new Error('TAX_MONTH_INVALID')
    if (!Number.isFinite(entry.gross) || entry.gross < 0) throw new Error('TAX_GROSS_INVALID')
    if (
      entry.policy &&
      (!Number.isFinite(entry.policy.amount) ||
        entry.policy.amount < 0 ||
        (entry.policy.mode === 'percent' && entry.policy.amount > 100))
    )
      throw new Error('TAX_POLICY_INVALID')
    const group = groups.get(entry.entitlementId) ?? []
    group.push(entry)
    groups.set(entry.entitlementId, group)
  }
  const results: TaxDecision[] = []
  const fixedKeys = new Set<string>()
  const employeePercentKeys = new Set<string>()
  for (const group of groups.values()) {
    const first = group[0]
    if (!first) throw new Error('TAX_EMPTY_GROUP')
    if (group.length > 2 || new Set(group.map((x) => x.source)).size !== group.length)
      throw new Error('TAX_DUPLICATE_ENTITLEMENT')
    if (
      group.some(
        (x) =>
          x.driverId !== first.driverId ||
          x.vehicleId !== first.vehicleId ||
          x.month !== first.month,
      )
    )
      throw new Error('TAX_IDENTITY_CONFLICT')
    if (
      group.some(
        (x) => x.policy?.mode !== first.policy?.mode || x.policy?.amount !== first.policy?.amount,
      )
    )
      throw new Error('TAX_POLICY_CONFLICT')
    const selected = group.find((x) => x.source === 'rented_settlement') ?? first
    const policy = selected.policy
    if (selected.source === 'employee_payroll' && policy?.mode === 'percent') {
      const key = JSON.stringify([selected.driverId, selected.month])
      if (employeePercentKeys.has(key)) throw new Error('TAX_EMPLOYEE_GROSS_ALLOCATION_REQUIRED')
      employeePercentKeys.add(key)
    }
    if (policy?.mode === 'fixed') {
      const key = JSON.stringify([selected.driverId, selected.vehicleId, selected.month])
      if (fixedKeys.has(key)) throw new Error('TAX_FIXED_ALLOCATION_REQUIRED')
      fixedKeys.add(key)
    }
    const raw = !policy
      ? 0
      : policy.mode === 'fixed'
        ? policy.amount
        : (selected.gross * policy.amount) / 100
    const amount = Math.round((raw + Number.EPSILON) * 100) / 100
    if (!Number.isSafeInteger(Math.round(amount * 100))) throw new Error('TAX_AMOUNT_INVALID')
    results.push({ entitlement: selected, amount })
  }
  return results
}
