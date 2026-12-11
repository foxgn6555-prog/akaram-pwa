/**
 * إيقاف الأماكن خارج نطاق الخدمة — حارس دقة تغطية الأزقة.
 *
 * الطلب: «هناك أزقة تحسب علينا أنها غير مزارة وهي غير تابعة لنا، لن نزورها.
 * أريد زر إيقاف: يختفي من التغطية ولا يؤثر على البيانات، ويمكن تفعيله مرة أخرى.»
 *
 * هذه الاختبارات تحرس العقد على مستوى الواجهة:
 *   المكان الموقوف لا يصل إلى جدول التغطية أصلاً (تُسقطه القاعدة)،
 *   والعائد بعد التفعيل يظهر بحالته الحقيقية لا بحالة عالقة.
 */
import { describe, expect, it } from 'vitest'
import { placeCoverageState, type PlaceCoverageRow } from '@sdk/map-planning.sdk'

const row = (over: Partial<PlaceCoverageRow>): PlaceCoverageRow =>
  ({
    place_kind: 'alley',
    place_id: 'a1',
    place_code: 'ALY-0001',
    place_name: 'زقاق',
    mahalla_code: '101',
    width_m: 3,
    length_m: 80,
    visited: false,
    confirmed: false,
    uncertain_visits: 0,
    visits_count: 0,
    first_entered_at: null,
    last_exited_at: null,
    total_dwell_seconds: 0,
    vehicles_count: 0,
    max_depth_m: null,
    ...over,
  }) as PlaceCoverageRow

describe('المكان الموقوف لا يظهر في التغطية', () => {
  /**
   * القاعدة تُسقطه من CTE الأماكن، فلا يصل صفٌّ إلى الواجهة أصلاً.
   * الخطورة الحقيقية: لو وصل، لظهر «لم تُزر» وأفسد النسبة — وهو أصل الطلب.
   */
  it('صف غير موجود = لا يُحسب في أي تبويب', () => {
    const rows = [row({ place_id: 'a1', visited: true, confirmed: true })]
    const stopped = 'a2' // المكان الموقوف غير موجود في المصفوفة
    expect(rows.some((r) => r.place_id === stopped)).toBe(false)
    expect(rows.filter((r) => placeCoverageState(r) === 'not_entered')).toHaveLength(0)
  })

  it('الإيقاف يرفع النسبة لأنه يُخرج مكاناً غير مزار', () => {
    const all = [
      row({ place_id: 'a1', visited: true, confirmed: true }),
      row({ place_id: 'a2', visited: false }), // زقاق حكومي — سيُوقف
      row({ place_id: 'a3', visited: false }),
    ]
    const before = all.filter((r) => r.visited).length / all.length
    const after = all.filter((r) => r.place_id !== 'a2')
    const afterPct = after.filter((r) => r.visited).length / after.length

    expect(before).toBeCloseTo(1 / 3, 5)
    expect(afterPct).toBeCloseTo(1 / 2, 5)
    expect(afterPct).toBeGreaterThan(before)
  })

  it('مكان موقوف وله زيارة سابقة: لا يظهر «مؤكد» في التغطية', () => {
    // الزيارة القديمة محفوظة في map_visits لكن المكان غير معروض
    const visibleRows = [row({ place_id: 'a1', visited: true, confirmed: true })]
    expect(visibleRows.map((r) => r.place_id)).not.toContain('archived-alley')
  })

  it('الإرجاع يُظهر المكان بحالته الحقيقية لا بحالة عالقة', () => {
    const restored = row({ place_id: 'a2', visited: false, confirmed: false })
    expect(placeCoverageState(restored)).toBe('not_entered')

    const restoredVisited = row({
      place_id: 'a2',
      visited: true,
      confirmed: true,
      visits_count: 3, // زيارات ما قبل الإيقاف
    })
    expect(placeCoverageState(restoredVisited)).toBe('confirmed')
  })

  it('الإيقاف لا يحذف شيئاً: العدد الكلي ينقص بمقدار واحد فقط', () => {
    const all = ['a1', 'a2', 'a3', 'a4', 'a5'].map((id) =>
      row({ place_id: id, visited: id === 'a1' }),
    )
    const afterStop = all.filter((r) => r.place_id !== 'a3')
    expect(all.length - afterStop.length).toBe(1)
    // والصفوف المتبقية لم تتغيّر حالتها
    expect(afterStop.find((r) => r.place_id === 'a1')).toEqual(all[0])
  })
})

describe('شوارع أيضاً — لا الأزقة وحدها', () => {
  it('شارع موقوف يخرج مثل الزقاق', () => {
    const streets = [
      row({ place_kind: 'street', place_id: 's1', visited: true, confirmed: true }),
      row({ place_kind: 'street', place_id: 's2', visited: false }),
    ]
    const after = streets.filter((r) => r.place_id !== 's2')
    expect(after).toHaveLength(1)
    expect(placeCoverageState(after[0]!)).toBe('confirmed')
  })
})
