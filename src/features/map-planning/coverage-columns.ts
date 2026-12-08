/**
 * اختيار أعمدة تصدير التغطية — نفس نمط التقرير المعتمد، لنفس السبب.
 *
 * ## لماذا وحدة منفصلة لا مشاركة
 * `export-columns-grouped.ts` مبنيّة على `GroupedVisitRow` (رقم آلية · سائق ·
 * محلة · أزقة). صفوف التغطية شيء آخر تماماً: مكان واحد بحالته (`PlaceCoverageRow`)
 * — كود · نوع · أهمية · طول · عرض · زيارات · أيام. لا حقل مشترك واحد.
 * فمحاولة المشاركة كانت ستكلّف تحويلاً كاملاً لكل صفّ لصالح صفحة واحدة.
 *
 * المشترك الحقيقي — وهو المهم — هو **السلوك**: قائمة أعمدة · وصفات جاهزة ·
 * افتراضي مجمَّد · ارتداد عند الفراغ. هذه الأربعة منسوخة عمداً لا سهواً:
 * تعريفها في مكان واحد كان سيعني وسيطاً عاماً لأربعة أشياء بسيطة.
 *
 * ## الافتراضي مجمَّد
 * `DEFAULT_COVERAGE_COLUMNS` = الأعمدة الـ١٤ كلها، وهي بالضبط ما كان يُصدَّر
 * قبل إضافة الاختيار. من صدّر تقريراً أمس يجده اليوم مطابقاً — هذا شرط ثقة،
 * لا تفصيل.
 */
import type { ReportColumn } from '@lib/export/excel-report'
import type { PlaceCoverageRow } from '@sdk/map-planning.sdk'
import { COVERAGE_COLUMNS, toCoverageExportRow } from './coverage-export'

/** خيار في مُنتقي الأعمدة: المفتاح + الترويسة العربية */
export interface CoverageColumnOption {
  key: string
  header: string
}

/** كل الأعمدة — مشتقّة من التعريف الواحد، لا قائمة موازية تصيبه بالتقادم */
export const COVERAGE_COLUMN_OPTIONS: readonly CoverageColumnOption[] =
  COVERAGE_COLUMNS.map((c) => ({ key: c.key, header: c.header }))

/** الافتراضي: كل الأعمدة — مطابق لما كان يُصدَّر قبل الاختيار */
export const DEFAULT_COVERAGE_COLUMNS: readonly string[] = COVERAGE_COLUMNS.map((c) => c.key)

/** وصفات جاهزة للحالات المتكرّرة في العمل الميداني */
export interface CoveragePreset {
  id: string
  label: string
  hint: string
  columns: readonly string[]
}

export const COVERAGE_PRESETS: readonly CoveragePreset[] = [
  {
    id: 'not_visited',
    label: 'الأزقة غير المزارة',
    hint: 'الكود والاسم والحالة — قائمة العمل الميداني',
    columns: ['code', 'name', 'mahalla', 'state'],
  },
  {
    id: 'visits_only',
    label: 'المكان + الزيارات',
    hint: 'اسم المكان وعدد الزيارات فقط',
    columns: ['name', 'visits'],
  },
  {
    id: 'short',
    label: 'قائمة مختصرة',
    hint: 'الكود · الاسم · الحالة · الزيارات',
    columns: ['code', 'name', 'state', 'visits'],
  },
  {
    id: 'default',
    label: 'كل الأعمدة',
    hint: 'ما كان يُصدَّر قبل إضافة الاختيار',
    columns: DEFAULT_COVERAGE_COLUMNS,
  },
]

/**
 * تنقية المختار: تُسقط المجهول وتُزيل التكرار وتحفظ الترتيب.
 * رابط قديم فيه عمود لم يبق له تعريف لا يجوز أن يكسر التصدير.
 */
export function sanitizeCoverageColumns(selected: readonly string[]): string[] {
  const valid = new Set<string>(COVERAGE_COLUMNS.map((c) => c.key))
  const out: string[] = []
  for (const key of selected) {
    if (valid.has(key) && !out.includes(key)) out.push(key)
  }
  return out
}

/**
 * الأعمدة النهائية — الترتيب يتبع اختيار المستخدم لا تعريف الجدول.
 * اختيار كله مجهول أو فارغ ⇒ الافتراضي، لأن ملفاً بلا أعمدة ليس ملفاً.
 */
export function coverageColumns(selected: readonly string[]): ReportColumn[] {
  const clean = sanitizeCoverageColumns(selected)
  const keys = clean.length > 0 ? clean : [...DEFAULT_COVERAGE_COLUMNS]
  const byKey = new Map(COVERAGE_COLUMNS.map((c) => [c.key, c]))
  return keys.map((k) => byKey.get(k)).filter((c): c is ReportColumn => Boolean(c))
}

/**
 * الصفوف مقصورة على الأعمدة المختارة.
 *
 * لماذا نحذف المفاتيح غير المختارة بدل تركها؟ لأن `buildExcelReport` لا
 * يكتب إلا ما في `columns` — لكن الصفّ الممتلئ يبقى في الذاكرة ويمرّ إلى
 * الأرشيف. تقليل الحجم مقصود، والاتساق بين ما يُعرض وما يُحفظ مضمون.
 */
export function coverageRows(
  rows: PlaceCoverageRow[],
  selected: readonly string[],
): Record<string, unknown>[] {
  const clean = sanitizeCoverageColumns(selected)
  const keys = clean.length > 0 ? clean : [...DEFAULT_COVERAGE_COLUMNS]
  return rows.map((r) => {
    const full = toCoverageExportRow(r)
    const out: Record<string, unknown> = {}
    for (const k of keys) out[k] = full[k]
    return out
  })
}

/** صف الإجمالي مقصور على نفس الأعمدة — لا عمود في الذيل بلا رأس */
export function coverageTotalFor(
  total: Record<string, unknown>,
  selected: readonly string[],
): Record<string, unknown> {
  const clean = sanitizeCoverageColumns(selected)
  const keys = clean.length > 0 ? clean : [...DEFAULT_COVERAGE_COLUMNS]
  const out: Record<string, unknown> = {}
  for (const k of keys) if (k in total) out[k] = total[k]
  return out
}
