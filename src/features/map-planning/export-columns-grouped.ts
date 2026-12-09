/**
 * أعمدة تصدير التقرير المعتمد — الاختيار والوصفات الجاهزة.
 *
 * ## سياق تاريخي مهم
 * يوجد ملف `export-columns.ts` في نفس المجلد يخصّ **صفحة جدول التخطيط**
 * (`places`/`visits`) وله لوحة أعمدة كاملة مع حفظ تفضيلات في القاعدة.
 * لم أُعِد استخدامه هنا لسببين مقيسين:
 *   ① نوعاه محدودان: `ExportKind = 'places' | 'visits'` — لا يقبل `grouped`
 *   ② صفّه `Row` مختلف تماماً عن `GroupedVisitRow` (لا `db_number` ولا
 *      `alley_week_or_num`)، فتمريره كان سيعني تحويلاً كاملاً لكل صفّ
 *
 * والبديل كان أخطر: تعديل `export-columns.ts` ليقبل نوعاً ثالثاً وشكلاً
 * ثانياً من الصفوف. ذلك يمسّ صفحة تعمل اليوم بلا مشكلة — وهي القاعدة:
 * لا نكسر العامل لنضيف الجديد.
 *
 * فبُني هذا الملف على تعريف الأعمدة **الموجود أصلاً** في `grouped-export.ts`
 * (٢٦ عموداً) بلا تكرار تعريف واحد منها.
 *
 * ## القرار الحاكم: ورقة الشركة محصّنة
 * التقرير المعتمد يُسلَّم لجهة خارجية بصيغة متّفق عليها. لو غيّر كل مستخدم
 * أعمدتها لصارت «ورقة الشركة» شيئاً مختلفاً كل يوم — وتفقد صفتها الرسمية.
 *    · `sheet` (المعتمدة) — أعمدة ثابتة دائماً، لا تُفلتر
 *    · `full`  (كل الأعمدة ٢٦) — تعريفه «كل شيء للتدقيق»، لا يُفلتر
 *    · ما بينهما + `custom` — حرّ تماماً
 */
import type { ReportColumn } from '@lib/export/excel-report'
import type { GroupedVisitRow } from '@sdk/map-planning.sdk'
import { GROUPED_COLUMNS, groupedReportColumns, toGroupedRows } from './grouped-export'
import type { GroupedContext } from './grouped-export'

/** معرّف عمود — مشتقّ من التعريف الواحد، لا قائمة موازية */
export type ColumnId = (typeof GROUPED_COLUMNS)[number]['id']

/** خيار في مُنتقي الأعمدة */
export interface ColumnOption {
  key: string
  header: string
}

export const COLUMN_OPTIONS: readonly ColumnOption[] = GROUPED_COLUMNS.map((c) => ({
  key: c.id,
  header: c.header,
}))

/**
 * الاختيار الافتراضي — مطابق حرفياً لِما كانت الصفحة تصدّره قبل إضافة
 * المُنتقي. أي انحراف هنا يعني أن من اعتاد ملفاً سيجده مختلفاً فجأة.
 */
export const DEFAULT_COLUMNS: readonly string[] = [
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
]

/** وصفات جاهزة — توفّر النقر المتكرّر في العمل اليومي */
export interface ColumnPreset {
  id: string
  label: string
  hint: string
  columns: readonly string[]
}

export const COLUMN_PRESETS: readonly ColumnPreset[] = [
  {
    id: 'vehicle_visits',
    label: 'الآلية + الزيارات',
    hint: 'المثال المطلوب — عمودان فقط',
    columns: ['db_number', 'visits'],
  },
  {
    id: 'vehicle_driver_visits',
    label: 'الآلية + السائق + الزيارات',
    hint: 'للمتابعة اليومية',
    columns: ['db_number', 'driver_name', 'visits'],
  },
  {
    id: 'alleys_core',
    label: 'أعمدة الأزقة الأساسية',
    hint: 'الآلية · السائق · المحلة · الأزقة',
    columns: ['db_number', 'driver_name', 'mahalla_number', 'alleys'],
  },
  {
    id: 'default',
    label: 'الافتراضي',
    hint: 'ما كان يُصدَّر قبل إضافة الاختيار',
    columns: DEFAULT_COLUMNS,
  },
]

/** هل يسمح النوع باختيار الأعمدة؟ (المعتمد و«كل الأعمدة» محصّنان) */
export function canPickColumns(kindId: string): boolean {
  return kindId !== 'sheet' && kindId !== 'full'
}

/**
 * تنقية القائمة المختارة: تُسقط المعرّفات المجهولة وتُزيل التكرار.
 * لماذا؟ رابط قديم فيه عمود حُذف تعريفه لا يجوز أن يكسر التصدير.
 */
export function sanitizeColumns(selected: readonly string[]): string[] {
  const valid = new Set<string>(GROUPED_COLUMNS.map((c) => c.id))
  const out: string[] = []
  for (const id of selected) {
    if (valid.has(id) && !out.includes(id)) out.push(id)
  }
  return out
}

/**
 * اختيار المستخدم محصوراً في أعمدة النوع.
 *
 * ⚠ هذا هو إصلاح العطل الأساسي. قبلَه كانت الأنواع ذات الجدول الثابت
 * (الأزقة · الشوارع · غير المؤكد) تعرض «٢ عموداً مختاراً» في الواجهة ثم
 * تصدّر ٧ أو ١٠ أعمدة كاملة — الواجهة تعد بشيء والملف يعطي شيئاً آخر.
 *
 * المنطق: من اختار عموداً لا يوجد في هذا النوع، يُسقط بصمت **ذلك العمود**
 * ويبقى ما هو صالح. اختيار كله غريب عن النوع ⇒ أعمدة النوع كما هي، لأن
 * «لا شيء مشترك» لا يجوز أن يعني «ورقة بلا أعمدة».
 */
export function pickForKind(
  fixedColumns: readonly ReportColumn[],
  selected: readonly string[],
): ReportColumn[] {
  /**
   * ⚠ لا نستخدم `sanitizeColumns` هنا — وهذا عطل حقيقي كان موجوداً.
   *
   * `sanitizeColumns` تُقيّد بالقائمة الكبرى (`GROUPED_COLUMNS`، ٢٦ عموداً).
   * مفاتيح الملخّصات (`label` · `vehicles` · `days`) ومفاتيح الأزقة
   * (`placeday` · `alleys_count`) **ليست** في تلك القائمة، فكانت تُسقط
   * قبل أن تصل إلى النوع — فيظهر «٠ عموداً» ويخرج الملف كاملاً.
   *
   * الصواب: المرجع هو أعمدة النوع نفسه، لا القائمة الكبرى. نُزيل التكرار
   * ونحفظ الترتيب، ونقبل فقط ما للنوع.
   */
  const seen = new Set<string>()
  const clean: string[] = []
  for (const k of selected) {
    if (!seen.has(k)) {
      seen.add(k)
      clean.push(k)
    }
  }
  if (clean.length === 0) return [...fixedColumns]
  const byKey = new Map(fixedColumns.map((c) => [c.key, c]))
  const out = clean.map((k) => byKey.get(k)).filter((c): c is ReportColumn => Boolean(c))
  return out.length > 0 ? out : [...fixedColumns]
}

/** أعمدة التصدير لهذا النوع — الترتيب يتبع اختيار المستخدم */
export function columnsForKind(
  kindId: string,
  selected: readonly string[],
  showAllCols: boolean,
): ReportColumn[] {
  if (kindId === 'full') return groupedReportColumns()
  if (kindId === 'sheet') {
    return groupedReportColumns(showAllCols ? undefined : DEFAULT_COLUMNS)
  }
  const clean = sanitizeColumns(selected)
  return groupedReportColumns(clean.length > 0 ? clean : DEFAULT_COLUMNS)
}

/** صفوف التصدير بنفس ترتيب الأعمدة — نفس المصدر، لا حساب موازٍ */
export function rowsForKind(
  kindId: string,
  rows: GroupedVisitRow[],
  ctx: GroupedContext,
  selected: readonly string[],
  showAllCols: boolean,
): Record<string, unknown>[] {
  if (kindId === 'full') return toGroupedRows(rows, ctx)
  if (kindId === 'sheet') {
    return toGroupedRows(rows, ctx, showAllCols ? undefined : DEFAULT_COLUMNS)
  }
  const clean = sanitizeColumns(selected)
  return toGroupedRows(rows, ctx, clean.length > 0 ? clean : DEFAULT_COLUMNS)
}

/**
 * كشف عمود مُعرَّف بلا قيمة.
 *
 * فخّ حقيقي: العمود يظهر في القائمة لكن `value()` تُرجع `undefined` لكل صفّ،
 * فيخرج عمود فارغ في ملف رسمي. الاختبار يكشفه وقت التطوير لا وقت التسليم.
 */
export function emptyColumnKeys(
  columns: readonly ReportColumn[],
  rows: readonly Record<string, unknown>[],
): string[] {
  if (rows.length === 0) return []
  return columns
    .filter((c) => rows.every((r) => r[c.key] === undefined || r[c.key] === null || r[c.key] === ''))
    .map((c) => c.key)
}
