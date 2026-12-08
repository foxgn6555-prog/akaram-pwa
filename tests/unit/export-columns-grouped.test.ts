/**
 * اختبار اختيار الأعمدة في التقرير المعتمد.
 *
 * ## ما يمنعه هذا الملف من الحدوث
 * ① **كسر الورقة الرسمية**: لو عاد أحدهم وجعل «ورقة الشركة» قابلة للفلترة،
 *    يصير التقرير المعتمد مختلفاً لكل مستخدم — وهذا يُفقدها صفتها.
 * ② **انحراف الافتراضي**: من اعتاد ملفاً ثم يجده بأعمدة أخرى يفقد الثقة.
 *    الاختبار يثبّت القائمة الافتراضية حرفياً.
 * ③ **عمود معرَّف بلا قيمة**: يظهر في القائمة ويخرج فارغاً في الملف.
 * ④ **صفر أعمدة**: يُنتج ملفاً بلا جدول — يُمنع في الدالة لا في الواجهة فقط.
 */
import { describe, expect, it } from 'vitest'
import {
  COLUMN_OPTIONS,
  COLUMN_PRESETS,
  DEFAULT_COLUMNS,
  canPickColumns,
  columnsForKind,
  emptyColumnKeys,
  rowsForKind,
  sanitizeColumns,
} from '@features/map-planning/export-columns-grouped'
import type { GroupedContext } from '@features/map-planning/grouped-export'
import type { GroupedVisitRow } from '@sdk/map-planning.sdk'

const ctx: GroupedContext = {
  zoneName: 'زون ١',
  day: '2026-12-07',
  // الشفت يُترجم عبر دالة — نُعيد النصّ كما هو في الاختبار
  shiftLabel: (s) => s ?? '—',
}

const row = (over: Partial<GroupedVisitRow> = {}): GroupedVisitRow =>
  ({
    vehicle_id: 'v1',
    db_number: '1001',
    plate_number: 'بغداد ٢٢',
    driver_name: 'علي حسن',
    zone_name: 'زون ١',
    mahalla_number: '301',
    street_mahalla_source: 'alley',
    alley_week_or_num: '١، ٢، ٣',
    alley_names: null,
    street_names: null,
    alleys_count: 3,
    streets_count: 0,
    visits_count: 7,
    confirmed_count: 6,
    uncertain_count: 1,
    total_dwell_seconds: 900,
    placeday: '2026-12-07',
    ...over,
  }) as GroupedVisitRow

describe('canPickColumns — التحصين', () => {
  it('ورقة الشركة محصّنة — لا تُفلتر أعمدةً', () => {
    expect(canPickColumns('sheet')).toBe(false)
  })

  it('«كل الأعمدة» محصّن — تعريفه الكمال لا الاختيار', () => {
    expect(canPickColumns('full')).toBe(false)
  })

  it('بقية الأنواع حرة', () => {
    for (const k of ['alley', 'street', 'driver', 'vehicle', 'mahalla', 'uncertain', 'custom']) {
      expect(canPickColumns(k)).toBe(true)
    }
  })
})

describe('DEFAULT_COLUMNS — تجميد السلوك السابق', () => {
  it('مطابقة حرفياً لما كانت الصفحة تصدّره قبل إضافة الاختيار', () => {
    expect([...DEFAULT_COLUMNS]).toEqual([
      'seq',
      'db_number',
      'plate_number',
      'driver_name',
      'zone_name',
      'mahalla_number',
      'mahalla_source',
      'alleys',
      'notes',
      'visits',
      'dwell',
      'shift',
    ])
  })
})

describe('sanitizeColumns', () => {
  it('يُسقط المعرّف المجهول ويحفظ الصالح', () => {
    expect(sanitizeColumns(['db_number', 'لا_يوجد', 'visits'])).toEqual(['db_number', 'visits'])
  })

  it('يُزيل التكرار ويحفظ الترتيب', () => {
    expect(sanitizeColumns(['visits', 'db_number', 'visits'])).toEqual(['visits', 'db_number'])
  })

  it('قائمة فارغة تبقى فارغة (المنادي يقرّر البديل)', () => {
    expect(sanitizeColumns([])).toEqual([])
  })
})

describe('columnsForKind — مثال المستخدم: الآلية + الزيارات', () => {
  it('عمودان فقط كما طُلب — لا تسرّب أعمدة أخرى', () => {
    const cols = columnsForKind('custom', ['db_number', 'visits'], false)
    expect(cols.map((c) => c.key)).toEqual(['db_number', 'visits'])
    expect(cols).toHaveLength(2)
  })

  it('الترتيب يتبع الاختيار لا التعريف', () => {
    const cols = columnsForKind('custom', ['visits', 'db_number'], false)
    expect(cols.map((c) => c.key)).toEqual(['visits', 'db_number'])
  })

  it('اختيار فارغ يرتدّ للافتراضي — لا ملف بلا أعمدة', () => {
    const cols = columnsForKind('custom', [], false)
    expect(cols.map((c) => c.key)).toEqual([...DEFAULT_COLUMNS])
  })

  it('اختيار كله مجهول يرتدّ للافتراضي', () => {
    const cols = columnsForKind('custom', ['لا_يوجد'], false)
    expect(cols.length).toBeGreaterThan(0)
  })

  it('ورقة الشركة تتجاهل الاختيار تماماً', () => {
    const withPick = columnsForKind('sheet', ['visits'], false)
    const without = columnsForKind('sheet', DEFAULT_COLUMNS, false)
    expect(withPick.map((c) => c.key)).toEqual(without.map((c) => c.key))
  })

  it('«كل الأعمدة» تتجاهل الاختيار وتُرجع كل المعرَّف', () => {
    const all = columnsForKind('full', ['visits'], false)
    expect(all.length).toBe(COLUMN_OPTIONS.length)
  })
})

describe('rowsForKind — الصفوف تطابق الأعمدة', () => {
  const rows = [row(), row({ db_number: '1002', visits_count: 3 })]

  it('صفّ «الآلية + الزيارات» يحمل هذين المفتاحين فقط', () => {
    const out = rowsForKind('custom', rows, ctx, ['db_number', 'visits'], false)
    expect(out).toHaveLength(2)
    for (const r of out) {
      expect(Object.keys(r).sort()).toEqual(['db_number', 'visits'])
    }
  })

  it('القيم صحيحة لا فارغة', () => {
    const out = rowsForKind('custom', rows, ctx, ['db_number', 'visits'], false)
    expect(out[0]?.db_number).toBe('1001')
    expect(out[0]?.visits).toBe(7)
    expect(out[1]?.visits).toBe(3)
  })

  it('العمود المختار موجود في كل صفّ — لا فراغات مفاجئة', () => {
    const cols = columnsForKind('custom', ['db_number', 'visits'], false)
    const out = rowsForKind('custom', rows, ctx, ['db_number', 'visits'], false)
    expect(emptyColumnKeys(cols, out)).toEqual([])
  })
})

describe('emptyColumnKeys — كشف العمود الفارغ', () => {
  it('يكشف عموداً معرَّفاً بلا قيمة في أي صفّ', () => {
    const cols = [
      { header: 'أ', key: 'a' },
      { header: 'ب', key: 'b' },
    ]
    expect(emptyColumnKeys(cols, [{ a: 1, b: null }, { a: 2, b: undefined }])).toEqual(['b'])
  })

  it('لا يتّهم عموداً له قيمة واحدة على الأقل', () => {
    const cols = [{ header: 'أ', key: 'a' }]
    expect(emptyColumnKeys(cols, [{ a: null }, { a: 5 }])).toEqual([])
  })

  it('بلا صفوف لا حكم', () => {
    expect(emptyColumnKeys([{ header: 'أ', key: 'a' }], [])).toEqual([])
  })
})

describe('الوصفات الجاهزة', () => {
  it('وصفة «الآلية + الزيارات» تعطي عمودين صالحين', () => {
    const preset = COLUMN_PRESETS.find((p) => p.id === 'vehicle_visits')
    expect(preset?.columns).toEqual(['db_number', 'visits'])
  })

  it('كل وصفة تُنتج أعمدة صالحة غير فارغة', () => {
    const valid = new Set(COLUMN_OPTIONS.map((c) => c.key))
    for (const p of COLUMN_PRESETS) {
      expect(p.columns.length).toBeGreaterThan(0)
      for (const c of p.columns) expect(valid.has(c)).toBe(true)
    }
  })

  it('وصفة «الافتراضي» تطابق القائمة الافتراضية', () => {
    expect(COLUMN_PRESETS.find((p) => p.id === 'default')?.columns).toEqual(DEFAULT_COLUMNS)
  })
})
