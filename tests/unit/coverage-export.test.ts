/**
 * اختبار منطق تصدير التغطية — بلا شبكة وبلا DOM.
 *
 * ## ما نحميه بهذه الاختبارات
 * ① **التقسيم تامّ**: أزقة + رئيسية + محلية = الكل. لو غيّر أحد المطابقة في
 *    القاعدة ونسيها هنا، يسقط الاختبار. هذا هو ضمان «لا نحذف شيئاً» في الكود.
 * ② **الملخّص يطابق التفصيل**: مجموع خلايا الملخّص = عدد الصفوف. تقرير يخالف
 *    نفسه أسوأ من تقرير ناقص.
 * ③ **حالة الصف** ثلاثية لا ثنائية: «لم تُزر» ليست «غير مؤكد».
 */
import { describe, expect, it } from 'vitest'
import {
  buildCoverageSummary,
  coverageFileBase,
  coverageStateOf,
  coverageTotalRow,
  dwellText,
  periodLabel,
  toCoverageExportRow,
  type CoverageExportContext,
} from '@features/map-planning/coverage-export'
import type { PlaceCoverageRow } from '@sdk/map-planning.sdk'

const row = (over: Partial<PlaceCoverageRow>): PlaceCoverageRow => ({
  place_kind: 'alley',
  place_id: 'x',
  place_code: 'A-1',
  place_name: 'زقاق',
  mahalla_code: '301',
  width_m: 3,
  length_m: 100,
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
})

const ctx: CoverageExportContext = {
  zoneName: 'زون ١',
  from: '2026-12-01',
  to: '2026-12-07',
  scope: 'all',
  streetKind: 'any',
  days: 7,
}

describe('coverageStateOf', () => {
  it('يميّز الثلاث حالات ولا يخلط بينها', () => {
    expect(coverageStateOf(row({ visited: false }))).toBe('not_entered')
    expect(coverageStateOf(row({ visited: true, confirmed: false }))).toBe('uncertain')
    expect(coverageStateOf(row({ visited: true, confirmed: true }))).toBe('confirmed')
  })
})

describe('buildCoverageSummary — التقسيم تامّ', () => {
  const rows = [
    row({ place_id: '1', place_kind: 'alley', visited: true, confirmed: true, visits_count: 2 }),
    row({ place_id: '2', place_kind: 'alley' }),
    row({ place_id: '3', place_kind: 'street', street_kind: 'local', visited: true }),
    row({ place_id: '4', place_kind: 'street', street_kind: 'primary', visited: true, confirmed: true }),
    row({ place_id: '5', place_kind: 'street', street_kind: 'secondary' }),
    row({ place_id: '6', place_kind: 'street', street_kind: 'tertiary', visited: true }),
  ]

  it('الإجمالي يساوي عدد الصفوف', () => {
    const s = buildCoverageSummary(rows)
    expect(s[0]?.total).toBe(rows.length)
  })

  it('مجموع الدلاء يساوي الإجمالي — لا صفّ يسقط', () => {
    const s = buildCoverageSummary(rows)
    const buckets = s.slice(1)
    const sum = buckets.reduce((a, b) => a + Number(b.total), 0)
    expect(sum).toBe(rows.length)
  })

  it('يفصل الأزقة عن الشوارع حسب الأهمية', () => {
    const s = buildCoverageSummary(rows)
    const labels = s.slice(1).map((b) => String(b.group))
    expect(labels.some((l) => l === 'أزقة')).toBe(true)
    expect(labels.some((l) => l.includes('محلي'))).toBe(true)
    expect(labels.some((l) => l.includes('رئيسي'))).toBe(true)
  })

  it('حالات الدلو تتوازن: مؤكد + غير مؤكد + لم تُزر = الإجمالي', () => {
    for (const b of buildCoverageSummary(rows).slice(1)) {
      expect(Number(b.confirmed) + Number(b.uncertain) + Number(b.notEntered)).toBe(Number(b.total))
    }
  })
})

describe('coverageTotalRow', () => {
  it('لا يجمع الأطوال (متوسطات لا مجموع) لكن يجمع الزيارات', () => {
    const rows = [
      row({ place_id: '1', visits_count: 3, visited: true, confirmed: true, total_dwell_seconds: 600 }),
      row({ place_id: '2', visits_count: 2, visited: true, total_dwell_seconds: 300 }),
    ]
    const t = coverageTotalRow(rows)
    expect(t.visits).toBe(5)
    expect(t.length).toBe('')
    expect(t.dwell).toBe(dwellText(900))
  })
})

describe('toCoverageExportRow', () => {
  it('يسمّي الزقاق زقاقاً ولا يعطيه أهمية', () => {
    const r = toCoverageExportRow(row({ place_kind: 'alley' }))
    expect(r.kind).toBe('زقاق')
    expect(r.importance).toBe('—')
    expect(r.state).toBe('لم تُزر')
  })

  it('يعطي الشارع أهميته بالعربية', () => {
    const r = toCoverageExportRow(row({ place_kind: 'street', street_kind: 'primary' }))
    expect(r.kind).toBe('شارع')
    expect(r.importance).toBe('رئيسي')
  })
})

describe('dwellText', () => {
  it('صفر يعني «—» لا «٠ث»', () => {
    expect(dwellText(0)).toBe('—')
    expect(dwellText(null)).toBe('—')
  })
  it('يوصل الدقائق بالساعات', () => {
    expect(dwellText(45)).toBe('45ث')
    expect(dwellText(125)).toBe('2د 5ث')
    expect(dwellText(3900)).toBe('1س 5د')
  })
})

describe('coverageFileBase — اسم الملف يحمل الفترة', () => {
  it('يذكر النطاق والفترة كي لا يُقرأ الملف بلا سياق', () => {
    expect(coverageFileBase(ctx)).toContain('تغطية-كل-الأماكن')
    expect(coverageFileBase(ctx)).toContain('2026-12-01_2026-12-07')
  })
  it('اليوم الواحد يُذكر مرة واحدة لا كمدى', () => {
    const oneDay = { ...ctx, from: '2026-12-07', to: '2026-12-07' }
    expect(coverageFileBase(oneDay)).toContain('2026-12-07')
    expect(coverageFileBase(oneDay)).not.toContain('_')
  })
  it('لكل نطاق اسمه الخاص — لا تتصادم الملفات', () => {
    const names = (['all', 'alley', 'major', 'local'] as const).map((scope) =>
      coverageFileBase({ ...ctx, scope }),
    )
    expect(new Set(names).size).toBe(4)
  })
})

describe('periodLabel', () => {
  it('يوم واحد لا يُعرض كمدى', () => {
    expect(periodLabel('2026-12-07', '2026-12-07')).toBe('يوم 2026-12-07')
    expect(periodLabel('2026-12-01', '2026-12-07')).toBe('من 2026-12-01 إلى 2026-12-07')
  })
})
