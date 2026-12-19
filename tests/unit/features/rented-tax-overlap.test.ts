import { describe, expect, it } from 'vitest'
import { previewPartiallyOverlappingPercentage } from '../../../src/features/rented-vehicles/tax-overlap'

describe('معاينة النسبة عند تطابق جزء من المستحق فقط', () => {
  it('يسند الجزء المتداخل للآليات والباقي للموظفين دون مضاعفة', () => {
    expect(previewPartiallyOverlappingPercentage(1000000, 400000, 3)).toEqual({
      employeeTax: 18000,
      rentedTax: 12000,
    })
  })
  it('يبقي الاستقطاع في مسار الآليات عند تطابق كامل المستحق', () => {
    expect(previewPartiallyOverlappingPercentage(1000000, 1000000, 3)).toEqual({
      employeeTax: 0,
      rentedTax: 30000,
    })
  })
  it('يمنع جزءاً متداخلاً أكبر من إجمالي الموظف', () => {
    expect(() => previewPartiallyOverlappingPercentage(100, 101, 3)).toThrow('TAX_OVERLAP_INVALID')
  })
  it('يحافظ على إجمالي النسبة مع التقريب', () => {
    const result = previewPartiallyOverlappingPercentage(1, 0.5, 1)
    expect(result.employeeTax + result.rentedTax).toBeCloseTo(0.01)
  })
})
