/**
 * 00411 — طبقة رسم موحّدة للزونات على **كل** خرائط المنصة.
 *
 * ═══ المشكلة التي تحلّها ═══
 * `gps_geofences` تحمل صنفين من الحدود في جدول واحد:
 *   · `source='platform'` — قواطع المنصة التشغيلية (٨ قواطع يملكها المستخدم)
 *   · `source='lvn'`      — مناطق المزوّد المستوردة بالمزامنة (٤١ زوناً)
 * خريطة «البيانات الحيّة» (`GpsLiveMap`) عالجت الأمر بـ`visibleZones()`، لكن
 * بقية الخرائط كانت ترسم **الجدول كله** في طبقة واحدة: حدّان ملوّنان متقاطعان
 * لنفس الشارع، و٤٩ مضلّعاً ملوّناً فوق خريطة واحدة. النتيجة: خريطة لا تُقرأ،
 * وزونات المنصة تضيع بين زونات المزوّد.
 *
 * الشاشات المفحوصة التي كانت مكسورة (قبل هذا الملف):
 *   `TripRoutesPage` (خريطة نقطة المسار) · `OpsStationOutboundPage` (زونات الوجهة)
 *   `GpsDataPage` → `ZoneMapEditor` و`LandmarkMapPicker` · `features/gbs/GbsMap`
 *   (٣ شاشات حاويات) · `features/live-tracking/LiveMap` (تسمّي كل شيء زوناً)
 *
 * ═══ القرار ═══
 * لا نُكرّر الشروط في كل شاشة. هذه الوحدة تحمل:
 *   ① `splitZones()`  — فصل الزونات إلى صنفين مرة واحدة
 *   ② `zoneLayerStyle()` — شكل بصري **مختلف جذرياً** لكل صنف: زونات المنصة
 *      صلبة بخلفية خفيفة؛ زونات المزوّد خط متقطّع بلا تعبئة — فلا تُشتبه أبداً
 *   ③ `ZoneSourceToggle` — مفتاح واحد موحّد بنفس النص والموضع في كل خريطة
 *
 * ═══ ما لا تفعله ═══
 * لا تحذف بيانات ولا تغيّر `gps_geofences`: زونات المزوّد تبقى صالحة للإسناد
 * والمراقبة (`outside_zone`) — القرار قرار **رسم** فقط. ولا تُطبَّق على محرّر
 * زونات المنصة (`ZoneMapEditor`) الذي يعرض زونات المنصة حصراً بحكم وظيفته.
 */
import type { GpsMapGeofence } from '@sdk/gps-lvn.sdk'

export type ZoneSource = 'platform' | 'provider'

/** أقل شكل مشترك: كل مصادر الخرائط (GPS · GBS · البث المباشر) تعطي هذه الحقول */
export interface ZoneLike {
  id: string
  name: string
  source?: string | null
  color?: string | null
}

export const PLATFORM_ZONE_COLOR = '#0e7490'
export const PROVIDER_ZONE_COLOR = '#94a3b8'

/** زون المنصة التشغيلية؟ (أي مصدر غير `lvn` يُعدّ منصةً — لا نخترع صنفاً ثالثاً) */
export function isPlatformZone(zone: Pick<GpsMapGeofence, 'source'> | ZoneLike): boolean {
  return zone.source !== 'lvn'
}

/** ترشيح الزونات المعروضة. الافتراضي: زونات المنصة فقط. */
export function visibleZones<T extends ZoneLike>(zones: readonly T[], showProviderZones: boolean): T[] {
  return showProviderZones ? [...zones] : zones.filter(isPlatformZone)
}

/** فصل كامل — يُغني عن مرّرين في كل شاشة */
export function splitZones<T extends ZoneLike>(zones: readonly T[]): { platform: T[]; provider: T[] } {
  const platform: T[] = []
  const provider: T[] = []
  for (const zone of zones) (isPlatformZone(zone) ? platform : provider).push(zone)
  return { platform, provider }
}

/** نمط Leaflet — شكل مختلف تماماً لكل صنف حتى لا يُشتبه أحدهما بالآخر */
export function zoneLayerStyle(zone: ZoneLike): {
  color: string
  weight: number
  fillOpacity: number
  dashArray?: string
  opacity: number
  className: string
} {
  // `className` يُطبَّق على `<path>` الذي يرسمه Leaflet فعلياً — فهو خطّاف
  // اختبار حقيقي في المتصفح (لا سمة وهمية على مكوّن React) ومرساة تنسيق مستقبلية.
  const base = isPlatformZone(zone) ? 'zone-layer zone-layer--platform' : 'zone-layer zone-layer--provider'
  if (isPlatformZone(zone)) {
    return { color: zone.color || PLATFORM_ZONE_COLOR, weight: 2.5, fillOpacity: 0.1, opacity: 0.95, className: base }
  }
  // زونات المزوّد: خط متقطّع رمادي، بلا تعبئة — «مرجع للمراجعة» لا «حديقة أخرى»
  return { color: zone.color || PROVIDER_ZONE_COLOR, weight: 1.5, fillOpacity: 0, dashArray: '6 5', opacity: 0.7, className: base }
}

/** مفتاح صريح لزونات المزوّد — نص واحد في كل شاشة */
export const providerZoneToggleLabel = (count: number): string =>
  count > 0 ? `إظهار زونات المزوّد (${count})` : 'إظهار زونات المزوّد'

/** وصف قصير يُعرض في نافذة الزون ليعرف المستخدم أصل الحدّ */
export const zoneSourceLabel = (zone: ZoneLike): string =>
  isPlatformZone(zone) ? 'قاطع منصة' : 'منطقة مزوّد GPS — مرجع للمراجعة'

/**
 * 00412 — رسالة واضحة لخطأ تحميل زونات الخريطة.
 *
 * `gbs_zones_list()` تسمح بأدوار محدّدة فقط (`ops_room`, `department_manager`,
 * `follow_up`, `super_admin`) وترمي `GBS_FORBIDDEN` لغيرهم. الخطأ كان يُبتلع
 * كاملاً: `zones.data ?? []` يعطي قائمة فارغة ⇒ خريطة بلا حدود وبلا سبب.
 * (قيس في قاعدة البيانات: ٤ مستخدمين بدور `ops_room_manager` ليسوا في القائمة.)
 */
export function zonesLoadMessage(error: unknown): string | null {
  if (!error) return null
  const msg = error instanceof Error ? error.message : String(error)
  if (msg.includes('GBS_FORBIDDEN'))
    return 'حدود القواطع غير متاحة لحسابك — الدور الحالي لا يملك صلاحية قراءة زونات GPS. راجع تقنية المعلومات لمنح الصلاحية.'
  return 'تعذّر تحميل حدود القواطع — الخريطة تعمل بلا حدود. أعد المحاولة أو راجع الاتصال.'
}
