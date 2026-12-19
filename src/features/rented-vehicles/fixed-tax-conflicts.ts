import type { RentedPayroll, RentedSettlementRow } from '@sdk/rented-vehicles.sdk'

export function hasDriverMonthlyFixedTaxPolicy(
  payroll: Pick<RentedPayroll, 'fixed_tax_policy'> | null | undefined,
): boolean {
  return payroll?.fixed_tax_policy === 'driver_monthly_once'
}

export interface RentedFixedTaxConflict {
  driver_external_id: string
  driver_name: string
  fixed_tax_values: number[]
}

/** De-duplicate the same driver conflict repeated on that driver's vehicle rows. */
export function groupRentedFixedTaxConflicts(
  rows: readonly Pick<
    RentedSettlementRow,
    'driver_external_id' | 'driver_name' | 'fixed_tax_conflict' | 'fixed_tax_values'
  >[],
): RentedFixedTaxConflict[] {
  const byDriver = new Map<string, RentedFixedTaxConflict>()

  for (const row of rows) {
    if (!row.fixed_tax_conflict) continue

    const current = byDriver.get(row.driver_external_id) ?? {
      driver_external_id: row.driver_external_id,
      driver_name: row.driver_name,
      fixed_tax_values: [],
    }
    for (const value of row.fixed_tax_values ?? []) {
      if (Number.isFinite(value) && !current.fixed_tax_values.includes(value)) {
        current.fixed_tax_values.push(value)
      }
    }
    current.fixed_tax_values.sort((a, b) => a - b)
    byDriver.set(row.driver_external_id, current)
  }

  return [...byDriver.values()].sort((a, b) => a.driver_name.localeCompare(b.driver_name, 'ar'))
}
