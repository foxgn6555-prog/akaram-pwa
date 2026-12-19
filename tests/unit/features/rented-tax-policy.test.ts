import { describe, expect, it } from 'vitest'
import {
  calculateDriverTax,
  type TaxEntitlement,
} from '../../../src/features/rented-vehicles/tax-policy'

const base: TaxEntitlement = {
  entitlementId: 'work-1',
  source: 'employee_payroll',
  driverId: 'driver-1',
  vehicleId: 'vehicle-1',
  month: '2026-12',
  gross: 1000000,
  policy: null,
}

describe('قواعد ضريبة السائق الموحدة', () => {
  it('لا يفرض ضريبة بدون تحديد', () => {
    expect(calculateDriverTax([base])[0]?.amount).toBe(0)
  })
  it('يحسب النسبة لكل سائق مستقلاً', () => {
    const policy = { mode: 'percent' as const, amount: 3 }
    const rows = calculateDriverTax([
      { ...base, policy },
      { ...base, entitlementId: 'work-2', driverId: 'driver-2', gross: 500000, policy },
    ])
    expect(rows.map((r) => r.amount)).toEqual([30000, 15000])
  })
  it('يطبق الثابت لكل آلية ولكل سائق بصورة مستقلة', () => {
    const policy = { mode: 'fixed' as const, amount: 50000 }
    const rows = calculateDriverTax([
      { ...base, policy },
      { ...base, entitlementId: 'work-2', vehicleId: 'vehicle-2', policy },
      { ...base, entitlementId: 'work-3', driverId: 'driver-2', policy },
    ])
    expect(rows.map((r) => r.amount)).toEqual([50000, 50000, 50000])
  })
  it('يختار كشف الآليات فقط للمستحق نفسه في المسارين بعد الربط الموثق', () => {
    const policy = { mode: 'percent' as const, amount: 5 }
    const rows = calculateDriverTax([
      { ...base, policy },
      { ...base, source: 'rented_settlement', gross: 400000, policy },
    ])
    expect(rows).toHaveLength(1)
    expect(rows[0]?.entitlement.source).toBe('rented_settlement')
    expect(rows[0]?.amount).toBe(20000)
  })
  it('يرفض تناقض الهوية أو الضريبة أو التكرار داخل الكشف', () => {
    expect(() =>
      calculateDriverTax([base, { ...base, source: 'rented_settlement', driverId: 'other' }]),
    ).toThrow('TAX_IDENTITY_CONFLICT')
    expect(() =>
      calculateDriverTax([
        base,
        { ...base, source: 'rented_settlement', policy: { mode: 'fixed', amount: 1 } },
      ]),
    ).toThrow('TAX_POLICY_CONFLICT')
    expect(() => calculateDriverTax([base, base])).toThrow('TAX_DUPLICATE_ENTITLEMENT')
  })
  it('يرفض احتساب نسبة راتب الموظف مرتين عند تعدد الآليات', () => {
    const policy = { mode: 'percent' as const, amount: 3 }
    expect(() =>
      calculateDriverTax([
        { ...base, policy },
        { ...base, entitlementId: 'work-2', vehicleId: 'vehicle-2', policy },
      ]),
    ).toThrow('TAX_EMPLOYEE_GROSS_ALLOCATION_REQUIRED')
  })
  it('يرفض تكرار الثابت للسائق والآلية في الشهر دون تسوية صريحة', () => {
    const policy = { mode: 'fixed' as const, amount: 50000 }
    expect(() =>
      calculateDriverTax([
        { ...base, policy },
        { ...base, entitlementId: 'work-2', policy },
      ]),
    ).toThrow('TAX_FIXED_ALLOCATION_REQUIRED')
  })
  it('يرفض القيم غير الصالحة', () => {
    expect(() =>
      calculateDriverTax([{ ...base, policy: { mode: 'percent', amount: 101 } }]),
    ).toThrow('TAX_POLICY_INVALID')
    expect(() => calculateDriverTax([{ ...base, month: '2026-13' }])).toThrow('TAX_MONTH_INVALID')
  })
})
