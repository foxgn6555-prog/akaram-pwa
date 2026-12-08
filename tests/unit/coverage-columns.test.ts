/**
 * اختبار اختيار أعمدة تصدير التغطية.
 *
 * ## ما يمنعه
 * ① **انحراف الافتراضي**: من صدّر تقرير تغطية أمس يجب أن يجده اليوم مطابقاً.
 *    القائمة الافتراضية = الأعمدة الـ١٤ كلها، مثبَّتة هنا حرفياً.
 * ② **ملف بلا أعمدة**: اختيار فارغ أو كله مجهول يجب أن يرتدّ للافتراضي.
 * ③ **انحراف بين إكسل وPDF**: الدالتان تأخذان من نفس المصدر، والاختبار
 *    يثبت أن الصفوف تحمل المفاتيح المختارة فقط.
 */
import { describe, expect, it } from 'vitest'
import {
  COVERAGE_COLUMN_OPTIONS,
  COVERAGE_PRESETS,
  DEFAULT_COVERAGE_COLUMNS,
  coverageColumns,
  coverageRows,
  coverageTotalFor,
  sanitizeCoverageColumns,
} from '@features/map-planning/coverage-columns'
import { coverageTotalRow } from '@features/map-planning/coverage-export'
import type { PlaceCoverageRow } from '@sdk/map-planning.sdk'

const row = (over: Partial<PlaceCoverageRow> = {}): PlaceCoverageRow => ({
  place_kind: 'alley',
  place_id: 'p1',
  place_code: 'A-101',
  place_name: 'زقاق ١٠١',
  mahalla_code: '301',
  width_m: 3,
  length_m: 120,
  visited: true,
  confirmed: true,
  uncertain_visits: 0,
  visits_count: 5,
  first_entered_at: null,
  last_exited_at: null,
  total_dwell_seconds: 600,
  vehicles_count: 2,
  max_depth_m: 40,
  street_kind: null,
  days_visited: 2,
  ...over,
})

describe('الافتراضي — تجميد السلوك السابق', () => {
  it('كل الأعمدة الـ١٤ ولا أقل', () => {
    expect(DEFAULT_COVERAGE_COLUMNS).toHaveLength(14)
    expect([...DEFAULT_COVERAGE_COLUMNS]).toEqual([
      'code',
      'name',
      'kind',
      'importance',
      'mahalla',
      'length',
      'width',
      'state',
      'visits',
      'confirmed',
      'uncertain',
      'vehicles',
      'daysVisited',
      'dwell',
    ])
  })

  it('مطابق لتعريف الأعمدة — لا عمود معرَّف خارج الافتراضي', () => {
    expect([...DEFAULT_COVERAGE_COLUMNS]).toEqual(COVERAGE_COLUMN_OPTIONS.map((c) => c.key))
  })

  it('وصفة «كل الأعمدة» تطابق الافتراضي', () => {
    expect(COVERAGE_PRESETS.find((p) => p.id === 'default')?.columns).toEqual(
      DEFAULT_COVERAGE_COLUMNS,
    )
  })
})

describe('sanitizeCoverageColumns', () => {
  it('يُسقط المجهول ويحفظ الصالح', () => {
    expect(sanitizeCoverageColumns(['code', 'وهمي', 'visits'])).toEqual(['code', 'visits'])
  })

  it('يُزيل التكرار ويحفظ الترتيب', () => {
    expect(sanitizeCoverageColumns(['visits', 'code', 'visits'])).toEqual(['visits', 'code'])
  })

  it('الفارغ يبقى فارغاً (المنادي يقرّر البديل)', () => {
    expect(sanitizeCoverageColumns([])).toEqual([])
  })
})

describe('coverageColumns — مثال: الاسم والزيارات فقط', () => {
  it('عمودان فقط كما اختارهما المستخدم', () => {
    const cols = coverageColumns(['name', 'visits'])
    expect(cols.map((c) => c.key)).toEqual(['name', 'visits'])
    expect(cols).toHaveLength(2)
  })

  it('الترتيب يتبع الاختيار لا التعريف', () => {
    const cols = coverageColumns(['visits', 'name'])
    expect(cols.map((c) => c.key)).toEqual(['visits', 'name'])
  })

  it('الترويسة العربية صحيحة لكل عمود مختار', () => {
    const cols = coverageColumns(['code', 'state'])
    expect(cols.map((c) => c.header)).toEqual(['الكود', 'الحالة'])
  })

  it('اختيار فارغ يرتدّ للافتراضي الكامل — لا ملف بلا أعمدة', () => {
    expect(coverageColumns([]).map((c) => c.key)).toEqual([...DEFAULT_COVERAGE_COLUMNS])
  })

  it('اختيار كله مجهول يرتدّ للافتراضي', () => {
    expect(coverageColumns(['وهمي', 'آخر']).length).toBe(14)
  })
})

describe('coverageRows — الصفوف تطابق الأعمدة', () => {
  const rows = [row(), row({ place_code: 'A-102', visits_count: 3, visited: false })]

  it('صفّ «الاسم + الزيارات» يحمل هذين المفتاحين فقط', () => {
    const out = coverageRows(rows, ['name', 'visits'])
    expect(out).toHaveLength(2)
    for (const r of out) expect(Object.keys(r).sort()).toEqual(['name', 'visits'])
  })

  it('القيم صحيحة لا فارغة', () => {
    const out = coverageRows(rows, ['name', 'visits'])
    expect(out[0]?.name).toBe('زقاق ١٠١')
    expect(out[0]?.visits).toBe(5)
    expect(out[1]?.visits).toBe(3)
  })

  it('كل عمود مختار موجود في كل صفّ — لا فراغ مفاجئ', () => {
    const keys = ['code', 'state', 'visits']
    const out = coverageRows(rows, keys)
    for (const r of out) {
      for (const k of keys) expect(r).toHaveProperty(k)
    }
  })

  it('اختيار فارغ يعطي كل الأعمدة', () => {
    const out = coverageRows(rows, [])
    expect(Object.keys(out[0]!).length).toBe(14)
  })
})

describe('coverageTotalFor — ذيل الجدول بنفس الرأس', () => {
  it('لا يحمل عموداً غير مختار', () => {
    const total = coverageTotalRow([row()])
    const out = coverageTotalFor(total, ['name', 'visits'])
    expect(Object.keys(out).sort()).toEqual(['name', 'visits'])
  })

  it('قيمة الإجمالي محفوظة', () => {
    const total = coverageTotalRow([row(), row({ visits_count: 3 })])
    const out = coverageTotalFor(total, ['visits'])
    expect(out.visits).toBe(8)
  })

  it('اختيار فارغ يعطي الذيل كاملاً', () => {
    const total = coverageTotalRow([row()])
    expect(Object.keys(coverageTotalFor(total, [])).length).toBe(14)
  })
})

describe('الوصفات', () => {
  it('«الأزقة غير المزارة» تعطي أعمدة العمل الميداني', () => {
    const p = COVERAGE_PRESETS.find((x) => x.id === 'not_visited')
    expect(p?.columns).toEqual(['code', 'name', 'mahalla', 'state'])
  })

  it('كل وصفة تُنتج أعمدة صالحة', () => {
    const valid = new Set(COVERAGE_COLUMN_OPTIONS.map((c) => c.key))
    for (const p of COVERAGE_PRESETS) {
      expect(p.columns.length).toBeGreaterThan(0)
      for (const k of p.columns) expect(valid.has(k), `${p.id}:${k}`).toBe(true)
    }
  })
})
