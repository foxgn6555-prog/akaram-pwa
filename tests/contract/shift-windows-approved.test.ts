/**
 * عقد: نوافذ الشفتات المعتمدة — رقمان فقط، ولا اجتهاد.
 *
 * القرار المعتمد (المستخدم، 2026-11-29):
 *   «المعتمد بكل النظام هو مرن صباحي من 5 صباحاً حتى 5 مساءً، ومرن مسائي من 5 مساءً حتى 5 صباحاً.»
 *
 * التعريفان يُقرآن من `public.hr_shifts` (00320 — `shift_options()` هو المصدر الوحيد للواجهة)،
 * ومحرّك الزيارات يبنيهما في `app.visit_shift_windows` مستقلّاً عن الجدول عمداً.
 *
 * العطل الذي يمنعه هذا الملف:
 *   00215 أنشأ «مرن صباحي» 05:00–16:00 و«مرن مسائي» 17:00–04:00 (11 ساعة، وبفراغ ساعة)،
 *   فبقي الرقمان القديمان في تعليقات الواجهة وقوالب الإضافة والاختبارات. من يقرأ الكود
 *   كان يظنّ أن النافذة 05–16 وأن اليوم يقف عند 4 عصراً.
 *
 * الحارس: أي ذكر لنافذة المرن في الكود أو الترحيلات أو الاختبارات يجب أن يستخدم 17:00/05:00.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = process.cwd()
const read = (rel: string) => readFileSync(join(root, rel), 'utf8')

/** مواضع تُعرّف نافذة المرن أو تعرضها أو تختبرها */
const SOURCES = [
  'src/portals/finance/pages/RentedDailyRates/FinanceRentedDailyRatesPage.tsx',
  'src/portals/hr/pages/Recruitment/Recruitment.tsx',
  'src/portals/ops-room/pages/MapPlanning/OpsMapGroupedReportPage.tsx',
  'src/portals/ops-room/pages/MapPlanning/ShiftPanel.tsx',
  'src/services/map-planning.sdk.ts',
  'supabase/migrations/20261202000100_visit_pipeline_engine.sql',
  'tests/db/hr-flexible-shift-test.sql',
  'tests/contract/map-planning-shifts-live.test.ts',
]

describe('نوافذ الشفتات المعتمدة (05:00→17:00 · 17:00→05:00)', () => {
  it('لا موضع يذكر «مرن» بنافذة قديمة 05–16 أو 17–04', () => {
    const offenders: string[] = []
    for (const rel of SOURCES) {
      const src = read(rel)
      for (const line of src.split('\n')) {
        if (!/مرن|flexible/i.test(line)) continue
        // نافذة قديمة مكتوبة صريحة على السطر نفسه
        if (/05:00\s*(?:–|—|-|→|←|to)\s*16:00/.test(line) || /17:00\s*(?:–|—|-|→|←|to)\s*04:00/.test(line)) {
          offenders.push(`${rel}: ${line.trim()}`)
        }
      }
    }
    expect(offenders).toEqual([])
  })

  it('محرّك الزيارات يبني 05:00→17:00 و17:00→05:00 بلا فراغ', () => {
    const sql = read('supabase/migrations/20261202000100_visit_pipeline_engine.sql')
    const body = sql.slice(sql.indexOf('create or replace function app.visit_shift_windows'))
    const engine = body.slice(0, body.indexOf('$$;', body.indexOf('$$;') + 1))
    expect(engine).toMatch(/interval '5 hours'/)
    expect(engine).toMatch(/interval '17 hours'/)
    expect(engine).not.toMatch(/interval '16 hours'/)
    expect(engine).not.toMatch(/interval '4 hours'/)
  })

  it('قالب «شفت مرن» في الموارد البشرية يبدأ 05:00 وينتهي 17:00', () => {
    const src = read('src/portals/hr/pages/Recruitment/Recruitment.tsx')
    const flex = src.split('\n').find((l) => l.includes('shift-new-flex'))
    expect(flex, 'زر إضافة الشفت المرن').toBeTruthy()
    expect(flex!).toMatch(/start_time: '05:00'/)
    expect(flex!).toMatch(/end_time: '17:00'/)
  })

  it('شاشة الأجر اليومي تقرأ نوافذ الشفتات من hr_shifts ولا تحمل قاموساً ثابتاً', () => {
    const src = read('src/portals/finance/pages/RentedDailyRates/FinanceRentedDailyRatesPage.tsx')
    expect(src).toMatch(/useShiftOptions/)
    expect(src).not.toMatch(/window:\s*'05:00/)
  })

  it('اختبار الشفت المرن يقفل الرقم المعتمد لا القديم', () => {
    const src = read('tests/db/hr-flexible-shift-test.sql')
    expect(src).toMatch(/end_time = '17:00'/)
    expect(src).toMatch(/end_time = '05:00'/)
    expect(src).not.toMatch(/end_time = '16:00'/)
    expect(src).not.toMatch(/end_time = '04:00'/)
  })

  it('لا ترحيل يُعيد إدخال 05–16 أو 17–04 لقالب مرن', () => {
    const dir = join(root, 'supabase/migrations')
    // 00215 هو الترحيل الذي أنشأ القالبين بالأرقام القديمة؛ لا يُعاد كتابة تاريخ الترحيلات.
    // الرقم المعتمد فرضه 20261202000200 §⑨ (update) وهذا الحارس يمنع أي ترحيل جديد يخالفه.
    const HISTORICAL = new Set(['00215_hr_flexible_shift.sql'])
    const offenders: string[] = []
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
      if (HISTORICAL.has(f)) continue
      const sql = readFileSync(join(dir, f), 'utf8')
      for (const line of sql.split('\n')) {
        if (line.trim().startsWith('--')) continue          // التوثيق التاريخي مسموح
        if (!/'flexible'/.test(line)) continue
        if (/'05:00',\s*'16:00'/.test(line) || /'17:00',\s*'04:00'/.test(line)) offenders.push(`${f}: ${line.trim()}`)
      }
    }
    expect(offenders).toEqual([])
  })
})
