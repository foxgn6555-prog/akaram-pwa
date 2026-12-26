import { describe, expect, it } from 'vitest'
import { inclusiveDayCount, isInclusiveRangeWithin } from '@features/baghdad-amanah-map/date-range'

describe('نطاق تاريخ بوابة أمانة بغداد', () => {
  it('يحسب حدّي الفترة ضمن العدد الشامل للأيام', () => {
    expect(inclusiveDayCount('2026-01-01', '2026-04-03')).toBe(93)
    expect(isInclusiveRangeWithin('2026-01-01', '2026-04-03', 93)).toBe(true)
    expect(isInclusiveRangeWithin('2026-01-01', '2026-04-04', 93)).toBe(false)
    expect(inclusiveDayCount('2026-01-01', '2026-02-01')).toBe(32)
    expect(isInclusiveRangeWithin('2026-01-01', '2026-02-01', 32)).toBe(true)
    expect(isInclusiveRangeWithin('2026-01-01', '2026-02-02', 32)).toBe(false)
  })

  it('يرفض التاريخ غير المكتمل أو المستحيل والنطاق المعكوس', () => {
    expect(inclusiveDayCount('', '2026-01-01')).toBeNull()
    expect(inclusiveDayCount('2026-02-30', '2026-03-01')).toBeNull()
    expect(inclusiveDayCount('0000-01-01', '0000-01-01')).toBeNull()
    expect(inclusiveDayCount('2026-1-01', '2026-01-01')).toBeNull()
    expect(inclusiveDayCount('2026-02-02', '2026-02-01')).toBeNull()
  })
})
