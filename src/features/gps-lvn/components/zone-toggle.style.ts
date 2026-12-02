/**
 * أنماط مفتاح زونات المزوّد — دالة نقية كي تُختبر بلا رسم.
 * مأخوذة حرفياً من خريطة البيانات الحيّة (الشاشة التي عالجها المستخدم أولاً)
 * حتى يبقى الشكل متطابقاً في كل الخرائط: مطفأ = شريحة الخريطة، مشتعل = أزرق.
 */
export interface ZoneToggleStyleInput {
  compact: boolean
  shown: boolean
  chipClass: string
}

export function zoneSourceToggleStyle({ compact, shown, chipClass }: ZoneToggleStyleInput): {
  className: string
  activeClass: string
} {
  const size = compact ? 'px-2 py-1 text-[10px]' : 'px-3 py-2 text-[11px]'
  const activeClass = 'bg-blue-700 text-white'
  return {
    className: `rounded-xl font-black transition disabled:opacity-40 ${size} ${shown ? activeClass : chipClass}`,
    activeClass,
  }
}
