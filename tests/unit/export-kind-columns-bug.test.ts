/**
 * اختبارات منع تكرار الأعطال المكتشفة — كلٌّ منها يوثّق عطلاً حقيقياً.
 *
 * ## الأعطال الخمسة التي كشفها الفحص
 * ① **الأنواع الثابتة تتجاهل الاختيار** — الواجهة تعرض «٢ عموداً مختاراً»
 *    ثم تصدّر ٧. أسوأ من ألا يوجد اختيار: يعد بشيء ويعطي آخر.
 * ② **الملخّصات لا تقبل الاختيار** — `SUMMARY_COLUMNS` لم تكن مُصدَّرة أصلاً.
 * ③ **تغيير النوع يترك اختياراً غريباً** — تصبح «٠ عموداً» ويخرج الملف كاملاً.
 * ④ **التغطية: «مسح الكل» لا يُصفّر الأعمدة**.
 * ⑤ **التغطية: `dirty` لا يحتسب الأعمدة** — فلا يظهر زرّ المسح أصلاً.
 *
 * هذه الاختبارات تقرأ الكود المصدري في الحالتين ④⑤ (سلوك واجهة) وتختبر
 * المنطق في ①②③ — لأن الأولى لا تُختبر بلا متصفّح، والثانية تُختبر مباشرة.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pickForKind } from '@features/map-planning/export-columns-grouped'
import {
  ALLEYS_ONLY_COLUMNS,
  STREETS_ONLY_COLUMNS,
  SUMMARY_COLUMNS,
  UNCERTAIN_COLUMNS,
} from '@features/map-planning/export-kinds'

const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
const groupedPage = src('src/portals/ops-room/pages/MapPlanning/OpsMapGroupedReportPage.tsx')
const coveragePage = src('src/portals/ops-room/pages/MapPlanning/OpsMapCoveragePage.tsx')

describe('① الأنواع الثابتة تحترم اختيار الأعمدة', () => {
  it('الأزقة: اختيار عمودين يُنتج عمودين لا سبعة', () => {
    // ⚠ مفاتيح جدول الأزقة هي: seq · placeday · db_number · driver_name ·
    //    mahalla_number · alleys_count · alleys — لا يوجد «visits» فيه
    const out = pickForKind(ALLEYS_ONLY_COLUMNS, ['db_number', 'alleys'])
    expect(out.map((c) => c.key)).toEqual(['db_number', 'alleys'])
    expect(out).toHaveLength(2)
    expect(out.length).toBeLessThan(ALLEYS_ONLY_COLUMNS.length)
  })

  it('الشوارع: الاختيار يُحترم', () => {
    const out = pickForKind(STREETS_ONLY_COLUMNS, ['streets', 'visits_count'])
    expect(out.map((c) => c.key)).toEqual(['streets', 'visits_count'])
  })

  it('غير المؤكد: الاختيار يُحترم', () => {
    const out = pickForKind(UNCERTAIN_COLUMNS, ['db_number', 'uncertain_count'])
    expect(out.map((c) => c.key)).toEqual(['db_number', 'uncertain_count'])
  })

  it('الملخّصات: الاختيار يُحترم', () => {
    const out = pickForKind(SUMMARY_COLUMNS, ['label', 'visits'])
    expect(out.map((c) => c.key)).toEqual(['label', 'visits'])
    expect(out).toHaveLength(2)
  })

  it('عمود غير موجود في النوع يُسقط وحده — لا يُبطل الاختيار كله', () => {
    const out = pickForKind(ALLEYS_ONLY_COLUMNS, ['db_number', 'لايوجد', 'alleys'])
    expect(out.map((c) => c.key)).toEqual(['db_number', 'alleys'])
  })

  it('اختيار لا يتقاطع مع النوع إطلاقاً ⇒ أعمدة النوع كما هي', () => {
    // مفاتيح الملخّص (label/vehicles) لا وجود لها في جدول الأزقة
    const out = pickForKind(ALLEYS_ONLY_COLUMNS, ['label', 'vehicles'])
    expect(out.length).toBeGreaterThan(0)
    expect(out.map((c) => c.key)).toEqual(ALLEYS_ONLY_COLUMNS.map((c) => c.key))
  })

  it('اختيار فارغ ⇒ أعمدة النوع كاملة', () => {
    expect(pickForKind(ALLEYS_ONLY_COLUMNS, [])).toEqual([...ALLEYS_ONLY_COLUMNS])
  })

  it('كل نوع يمرّ على pickForKind في بناء الجدول — لا استثناء', () => {
    // فحص مصدري: كل فرع نوع ثابت يجب أن يستدعي pickForKind
    const fixedKinds = ["ALLEYS_ONLY_COLUMNS", "STREETS_ONLY_COLUMNS", "UNCERTAIN_COLUMNS", "sum.columns"]
    for (const k of fixedKinds) {
      expect(groupedPage, k).toContain(`pickForKind(${k}, selectedColumns)`)
    }
  })
})

describe('② الملخّصات صارت قابلة للاختيار', () => {
  it('SUMMARY_COLUMNS مُصدَّرة من الوحدة', () => {
    expect(SUMMARY_COLUMNS.length).toBeGreaterThan(0)
    expect(SUMMARY_COLUMNS[0]?.header).toBeTruthy()
  })

  it('الصفحة تستوردها فعلاً', () => {
    expect(groupedPage).toContain('SUMMARY_COLUMNS')
  })
})

describe('③ تغيير النوع يُعيد ضبط اختيار لا يتقاطع', () => {
  it('الصفحة تتحقّق من التقاطع عند تغيير النوع', () => {
    expect(groupedPage).toContain('const overlap = sanitizeColumns(selectedColumns).filter')
    expect(groupedPage).toContain('if (overlap.length === 0) setPickedCols')
  })

  it('العدد المعروض يصف ما سيخرج فعلاً لا طول القائمة', () => {
    expect(groupedPage).toContain('const kindColumnCount = useMemo')
    expect(groupedPage).toContain('${kindColumnCount} عموداً في الملف')
  })
})

describe('④ التغطية: «مسح الكل» يُصفّر الأعمدة', () => {
  it('onClearAll يستدعي setPickedCols', () => {
    const clearAll = coveragePage.slice(coveragePage.indexOf('onClearAll={() => {'))
    const block = clearAll.slice(0, 400)
    expect(block).toContain('setPickedCols(DEFAULT_COVERAGE_COLUMNS.join')
  })
})

describe('⑤ التغطية: اختيار الأعمدة يُحتسب فلتراً فعّالاً', () => {
  it('dirty يشمل مقارنة عدد الأعمدة بالافتراضي', () => {
    const dirty = coveragePage.slice(coveragePage.indexOf('dirty={'))
    /*
     * النافذة ٩٠٠ حرف لا ٥٠٠: تعليقات توضيحية داخل `dirty` أطالت الكتلة،
     * والاختبار يقصد فحص شرط الأعمدة لا قياس طول النص.
     */
    const block = dirty.slice(0, 900)
    expect(block).toContain('selectedColumns.length !== DEFAULT_COVERAGE_COLUMNS.length')
  })
})

describe('⑥ العدد في صفحة التغطية يعكس الاختيار', () => {
  it('يعرض «N من M» لا رقماً مجرّداً', () => {
    expect(coveragePage).toContain('{selectedColumns.length} من {COVERAGE_COLUMN_OPTIONS.length}')
  })
})
