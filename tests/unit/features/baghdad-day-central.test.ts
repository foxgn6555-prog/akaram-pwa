/**
 * حارس «يوم بغداد» المركزي — يمنع عودة عيب UTC.
 *
 * العيب الأصلي: ٥١ موضعاً كتبوا `new Date().toISOString().slice(0, 10)`،
 * وهو **UTC**، فبين ٠٠:٠٠ و٠٣:٠٠ فجراً ببغداد (UTC+3) يعطون **أمس**.
 *
 * أُثبت الأثر فعلياً: أوزان الورديات تُرسل تحت تاريخ الأمس، وعدّاد حضور
 * القطاع يعرض يوماً سابقاً، والسحب اليدوي من مزوّد GPS يسجّل يوم أمس.
 *
 * هذه الاختبارات تُجمّد اللحظة عند الحدّ الحرج وتتحقّق من كل دالة.
 */
import { describe, expect, it } from 'vitest'
import {
  baghdadDayKey,
  baghdadMonthKey,
  baghdadDayRange,
  baghdadDateKey,
  isBaghdadDayKey,
  shiftBaghdadDay,
} from '@lib/utils/baghdad-day'

/**
 * اللحظة الحرجة: ١ ديسمبر ٢٠٢٦، ٠٠:٣٠ فجراً بتوقيت بغداد = ٣٠ نوفمبر ٢١:٣٠ UTC.
 * هنا يفترق «يوم بغداد» عن «يوم UTC» — وهو موضع العيب كله.
 */
const MIDNIGHT_EDGE = new Date('2026-12-01T00:30:00+03:00')

/** نفس اللحظة بصيغة UTC — للتأكيد أن الاثنين مختلفان فعلاً */
const UTC_WOULD_SAY = MIDNIGHT_EDGE.toISOString().slice(0, 10)

describe('يوم بغداد المركزي — الحدّ الحرج عند منتصف الليل', () => {
  it('اللحظة الحرجة تفرّق فعلاً بين بغداد وUTC (يفسّر العيب)', () => {
    expect(UTC_WOULD_SAY).toBe('2026-11-30') // ما كان يُنتجه الكود القديم
    expect(baghdadDayKey(MIDNIGHT_EDGE)).toBe('2026-12-01') // الصحيح
  })

  it('baghdadDayKey يعطي يوم بغداد لا يوم UTC', () => {
    expect(baghdadDayKey(MIDNIGHT_EDGE)).toBe('2026-12-01')
  })

  it('baghdadMonthKey لا يعطي الشهر السابق ليل أول الشهر', () => {
    // هذا ما كان يفتح نوفمبر بدل ديسمبر في صفحتي السكسات والناقل
    expect(baghdadMonthKey(MIDNIGHT_EDGE)).toBe('2026-12')
  })

  it('baghdadMonthKey قبل الحدّ بقليل يعطي الشهر السابق فعلاً', () => {
    const lateNov = new Date('2026-11-30T23:30:00+03:00')
    expect(baghdadMonthKey(lateNov)).toBe('2026-11')
  })

  it('baghdadDateKey تقبل نصّاً ISO (عقد complaints.sdk)', () => {
    expect(baghdadDateKey('2026-09-06T22:30:00Z')).toBe('2026-09-07')
  })

  it('baghdadDateKey تُرجع نصاً فارغاً للتاريخ غير الصالح بلا رمي', () => {
    expect(baghdadDateKey('ليس تاريخاً')).toBe('')
  })

  it('أول الساعة من اليوم التالي لا تتسرّب', () => {
    expect(baghdadDayKey(new Date('2026-12-01T00:00:00+03:00'))).toBe('2026-12-01')
    expect(baghdadDayKey(new Date('2026-11-30T23:59:59+03:00'))).toBe('2026-11-30')
  })
})

describe('حدود اليوم والتحقق والإزاحة', () => {
  it('baghdadDayRange يعطي حدود UTC صحيحة', () => {
    expect(baghdadDayRange('2026-09-07')).toEqual({
      from: '2026-09-06T21:00:00.000Z',
      to: '2026-09-07T21:00:00.000Z',
    })
  })

  it('isBaghdadDayKey ترفض التواريخ غير الموجودة', () => {
    expect(isBaghdadDayKey('2026-02-31')).toBe(false)
    expect(isBaghdadDayKey('2026-13-01')).toBe(false)
    expect(isBaghdadDayKey('2026-02-28')).toBe(true)
    expect(isBaghdadDayKey('')).toBe(false)
    expect(isBaghdadDayKey(null)).toBe(false)
  })

  it('shiftBaghdadDay لا تنزلق عبر المناطق الزمنية', () => {
    expect(shiftBaghdadDay('2026-11-10', 0)).toBe('2026-11-10')
    expect(shiftBaghdadDay('2026-11-10', 1)).toBe('2026-11-11')
    expect(shiftBaghdadDay('2026-12-31', 1)).toBe('2027-01-01')
    expect(shiftBaghdadDay('2026-01-01', -1)).toBe('2025-12-31')
  })

  it('shiftBaghdadDay تُرجع المفتاح كما هو بلا إنتاج تاريخ عشوائي', () => {
    expect(shiftBaghdadDay('غير-صالح', 5)).toBe('غير-صالح')
  })
})

describe('التوافق الخلفي — المساران القديمان يعملان', () => {
  it('features/map-planning/lib/baghdad-day ما زال يُصدّر الدوال', async () => {
    const m = await import('@features/map-planning/lib/baghdad-day')
    expect(m.baghdadDayKey(MIDNIGHT_EDGE)).toBe('2026-12-01')
    expect(typeof m.shiftBaghdadDay).toBe('function')
    expect(typeof m.isBaghdadDayKey).toBe('function')
  })

  it('features/complaints/lib/baghdad-date ما زال يُصدّر baghdadDateKey', async () => {
    const m = await import('@features/complaints/lib/baghdad-date')
    expect(m.baghdadDateKey('2026-09-06T22:30:00Z')).toBe('2026-09-07')
  })
})
