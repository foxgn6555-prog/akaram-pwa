import { describe, expect, it } from 'vitest'
import {
  groupRentedFixedTaxConflicts,
  hasDriverMonthlyFixedTaxPolicy,
} from '@features/rented-vehicles/fixed-tax-conflicts'
import type { RentedSettlementRow } from '@sdk/rented-vehicles.sdk'

const row = (overrides: Partial<RentedSettlementRow> = {}) =>
  ({
    driver_external_id: 'driver-1',
    driver_name: 'سائق خارجي',
    fixed_tax_conflict: true,
    fixed_tax_values: [70_000, 50_000],
    ...overrides,
  }) as RentedSettlementRow

describe('تعارض مبالغ الثابت لسائق الآليات المؤجرة', () => {
  it('يميز استجابة قاعدة البيانات القديمة من التي فعّلت الخصم الشهري الموحد', () => {
    expect(hasDriverMonthlyFixedTaxPolicy(undefined)).toBe(false)
    expect(hasDriverMonthlyFixedTaxPolicy({})).toBe(false)
    expect(hasDriverMonthlyFixedTaxPolicy({ fixed_tax_policy: 'driver_monthly_once' })).toBe(true)
  })

  it('يجمع تعارض السائق مرة واحدة مهما تعددت أسطر آلياته ويرتب القيم', () => {
    expect(
      groupRentedFixedTaxConflicts([
        row(),
        row({ fixed_tax_values: [50_000, 70_000] }),
        row({ driver_external_id: 'driver-2', driver_name: 'سائق آخر' }),
      ]),
    ).toEqual([
      {
        driver_external_id: 'driver-2',
        driver_name: 'سائق آخر',
        fixed_tax_values: [50_000, 70_000],
      },
      {
        driver_external_id: 'driver-1',
        driver_name: 'سائق خارجي',
        fixed_tax_values: [50_000, 70_000],
      },
    ])
  })

  it('يتجاهل الأسطر السليمة واللقطات القديمة التي لا تحتوي بيانات التعارض', () => {
    expect(
      groupRentedFixedTaxConflicts([
        row({ fixed_tax_conflict: false }),
        row({ fixed_tax_conflict: undefined, fixed_tax_values: undefined }),
      ]),
    ).toEqual([])
  })
})
