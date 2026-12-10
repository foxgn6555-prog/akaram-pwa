/**
 * ⚠ انتقلت هذه الوحدة إلى `@lib/utils/baghdad-day`.
 *
 * سبب الانتقال: كانت محبوسة داخل `features/map-planning`، فلم يعرف عنها
 * ٥١ موضعاً في بقية المنصة شيئاً وكتب تاريخ اليوم بـ`toISOString()` (UTC)
 * فحصل على يوم أمس بين ٠٠:٠٠ و٠٣:٠٠ فجراً.
 *
 * هذا الملف يُبقي المسار القديم عاملاً (لا كسر لأي استيراد قائم)، ويُعاد
 * تصدير كل شيء من المصدر المركزي. لا تُضف منطقاً هنا — أضفه في المصدر.
 */
export {
  baghdadDayKey,
  baghdadMonthKey,
  isBaghdadDayKey,
  shiftBaghdadDay,
  baghdadDayRange,
} from '@lib/utils/baghdad-day'
