/**
 * مفتاح «إظهار زونات المزوّد» — مكوّن واحد لكل خرائط المنصة.
 *
 * ═══ لماذا مكوّن لا نصّ مكرّر ═══
 * قبل 00411 كان المفتاح موجوداً في خريطة البيانات الحيّة وحدها بِنصّ خاص بها.
 * بقية الخرائط كانت ترسم زونات المزوّد دائماً وبلا مفتاح. تكرار النص في ٧ شاشات
 * يعني أن تنسى واحدة منهنّ — وهو ما حدث فعلاً. هنا مصدر واحد للنص والسلوك
 * والاختبار (`data-testid` موحّد)، فإضافة خريطة جديدة تعني استيراد سطر واحد.
 *
 * ═══ القراءة البصرية ═══
 * الزر **مطفأ افتراضياً** ويحمل عدد الزونات المخفيّة، فيعرف المستخدم أن هناك
 * طبقة أخرى موجودة لكنها لا تزحم خريطته. عند التشغيل يتغيّر النص إلى «إخفاء»،
 * ويُعرض تحته تنبيه أن هذه الحدود للمراجعة فقط.
 */
import { zoneSourceToggleStyle } from './zone-toggle.style'

export interface ProviderZoneToggleProps {
  count: number
  shown: boolean
  onToggle: () => void
  /** نمط شريط الأدوات في الخريطة (تختلف الألوان بين الثيمات) */
  chipClass: string
  /** بادئة اختبار — كل خريطة لها بادئتها (gps-live-map، trip-routes، …) */
  testId: string
  /** حجم مصغّر للخرائط المدمجة داخل البطاقات */
  compact?: boolean
}

export function ProviderZoneToggle({
  count,
  shown,
  onToggle,
  chipClass,
  testId,
  compact = false,
}: ProviderZoneToggleProps) {
  const style = zoneSourceToggleStyle({ compact, shown, chipClass })
  return (
    <button
      type="button"
      data-testid={testId}
      aria-pressed={shown}
      disabled={count === 0}
      onClick={onToggle}
      title={
        count === 0
          ? 'لا توجد زونات مزوّد مستوردة في قاعدة البيانات'
          : 'حدود مزوّد GPS المستوردة — للمراجعة فقط. تُعرض متقطّعة وبلا تعبئة كي لا تُشتبه بقواطع المنصة.'
      }
      className={style.className}
    >
      {shown ? 'إخفاء زونات المزوّد' : `إظهار زونات المزوّد (${count})`}
    </button>
  )
}
