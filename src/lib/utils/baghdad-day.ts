/**
 * «يوم بغداد» — المصدر الوحيد لكل الصفحات.
 *
 * ## لماذا ملف مركزي في `lib/utils`؟
 *
 * كانت الدالة تعيش في `features/map-planning/lib/baghdad-day.ts` ونسخة أخرى
 * في `features/complaints/lib/baghdad-date.ts`. والنتيجة أن **٥١ موضعاً** في
 * بقية المنصة لم يعرف عنها شيئاً فكتب:
 *
 *     new Date().toISOString().slice(0, 10)
 *
 * وهذا **خطأ حتميّ** لا عارض: بغداد UTC+3، فبين ٠٠:٠٠ و٠٣:٠٠ فجراً يكون
 * تاريخ UTC هو **أمس**. مُثبت بالتشغيل:
 *
 *     بغداد 2026-12-01 00:30  →  toISOString  2026-11-30T21:30Z
 *                             →  slice(0,10)  2026-11-30   ← يوم كامل خطأ
 *
 * الأثر الحقيقي: أوزان الورديات تُرسل تحت تاريخ الأمس، وعدّاد حضور القطاع
 * يعرض يوماً سابقاً، والسحب اليدوي من مزوّد GPS يسجّل يوم أمس.
 *
 * ## القاعدة
 * - `baghdadDayKey()` — يوم بغداد من `Intl` (لا إضافة ساعات).
 * - `baghdadMonthKey()` — الشهر بصيغة `YYYY-MM`.
 * - `isBaghdadDayKey()` — تحقق صارم قبل استعمال قيمة من الرابط.
 * - `shiftBaghdadDay()` — إضافة/طرح أيام بلا الانزلاق عبر المناطق الزمنية.
 * - `baghdadDayRange()` — حدود اليوم بصيغة UTC لاستعلامات القاعدة.
 *
 * كل الدوال نقية (تأخذ `at` اختيارياً) فتُختبر بلا تجميد الساعة العالمية.
 */

const BAGHDAD_TIME_ZONE = 'Asia/Baghdad'
const DAY_MS = 86_400_000
const KEY_RE = /^\d{4}-\d{2}-\d{2}$/

/** مُنسّق واحد — إنشاء `Intl.DateTimeFormat` متكرّراً مكلف نسبياً */
const KEY_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: BAGHDAD_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

function partsOf(at: Date | number): { y: string; m: string; d: string } | null {
  const date = typeof at === 'number' ? new Date(at) : at
  if (Number.isNaN(date.getTime())) return null
  const parts = KEY_FORMATTER.formatToParts(date)
  const get = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((p) => p.type === type)?.value ?? ''
  const y = get('year')
  const m = get('month')
  const d = get('day')
  return y && m && d ? { y, m, d } : null
}

/** اليوم الحالي (أو يوم `at`) بتوقيت بغداد، بصيغة `YYYY-MM-DD`. */
export function baghdadDayKey(at: Date | number = new Date()): string {
  const p = partsOf(at)
  return p ? `${p.y}-${p.m}-${p.d}` : ''
}

/**
 * الشهر الحالي (أو شهر `at`) بتوقيت بغداد، بصيغة `YYYY-MM`.
 *
 * بديل `new Date().toISOString().slice(0, 7)` الذي يفتح **الشهر السابق**
 * ليل أول كل شهر — وهو ما كان يحدث في صفحتي السكسات والناقل.
 */
export function baghdadMonthKey(at: Date | number = new Date()): string {
  const p = partsOf(at)
  return p ? `${p.y}-${p.m}` : ''
}

/**
 * مرادف تاريخي لـ`baghdadDayKey` يقبل أيضاً **نصّاً** بصيغة ISO.
 *
 * كان `baghdadDateKey` في `features/complaints` يقبل `string | Date`،
 * ويستهلكه `complaints.sdk` بقيم نصّية من القاعدة. نُبقي هذا العقد كما هو
 * كي لا ينكسر أي استدعاء قائم.
 */
export function baghdadDateKey(value: Date | string | number = new Date()): string {
  const date = typeof value === 'string' ? new Date(value) : value
  if (date instanceof Date && Number.isNaN(date.getTime())) return ''
  return baghdadDayKey(date)
}

/** هل النصّ مفتاح يوم صالح؟ (يُستعمل على كل قيمة قادمة من الرابط) */
export function isBaghdadDayKey(value: unknown): value is string {
  if (typeof value !== 'string' || !KEY_RE.test(value)) return false
  // نرفض 2026-02-31 ونظائرها: التاريخ غير الموجود يجب ألا يصل إلى استعلام
  const [y, m, d] = value.split('-').map(Number) as [number, number, number]
  const probe = new Date(Date.UTC(y, m - 1, d))
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d
}

/**
 * يزيح مفتاح يوم بعدد أيام.
 *
 * الإزاحة تجري على منتصف ليل UTC ثم يُعاد التنسيق — وبهذا لا تعتمد النتيجة
 * على ساعة الجهاز ولا على منطقة المتصفّح. مفتاح غير صالح يُرجَع كما هو بدل
 * إنتاج تاريخ عشوائي (الفشل الصامت أسوأ من قيمة واضحة خاطئة).
 */
export function shiftBaghdadDay(key: string, days: number): string {
  if (!isBaghdadDayKey(key)) return key
  const [y, m, d] = key.split('-').map(Number) as [number, number, number]
  const shifted = new Date(Date.UTC(y, m - 1, d) + days * DAY_MS)
  return shifted.toISOString().slice(0, 10)
}

/**
 * حدود يوم بغداد بصيغة UTC لاستعلامات قاعدة البيانات.
 * بغداد UTC+3 ولا تطبّق التوقيت الصيفي.
 */
export function baghdadDayRange(date: string): { from: string; to: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('INVALID_BAGHDAD_DATE')
  const from = new Date(`${date}T00:00:00+03:00`)
  const to = new Date(from.getTime() + DAY_MS)
  return { from: from.toISOString(), to: to.toISOString() }
}
