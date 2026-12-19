import { describe, expect, it } from 'vitest'
import { previewEmployeeDriverTax } from '../../../src/features/rented-vehicles/employee-tax-preview'

describe('معاينة ضريبة السائق الموظف على الإجمالي الشهري', () => {
  it('يطبق النسبة مرة واحدة حتى مع آليتين', () => {
    expect(
      previewEmployeeDriverTax(1000000, ['vehicle-1', 'vehicle-2'], { mode: 'percent', amount: 3 }),
    ).toBe(30000)
  })
  it('يحسب الثابت لكل آلية مرة واحدة دون تكرار السجل', () => {
    expect(
      previewEmployeeDriverTax(1000000, ['vehicle-1', 'vehicle-2', 'vehicle-1'], {
        mode: 'fixed',
        amount: 50000,
      }),
    ).toBe(100000)
  })
  it('لا يفرض ضريبة دون تحديد أو دون آلية', () => {
    expect(previewEmployeeDriverTax(1000000, ['vehicle-1'], null)).toBe(0)
    expect(previewEmployeeDriverTax(1000000, [], { mode: 'percent', amount: 3 })).toBe(0)
  })
  it('يرفض نسبة غير صالحة', () => {
    expect(() =>
      previewEmployeeDriverTax(1000000, ['vehicle-1'], { mode: 'percent', amount: 101 }),
    ).toThrow('TAX_POLICY_INVALID')
  })
})
