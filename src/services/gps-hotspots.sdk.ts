/**
 * 00384 — بقع التوقف (خريطة النفايات): قراءة الملخص المنسوخ ليلياً من مستودع GPS إلى المشروع الأول (gps_hotspots).
 * الواجهة لا تلمس المشروع الثاني أبداً؛ RLS/RPC تسمح لغرفة العمليات وIT والمدير العام فقط.
 */
import { supabase } from './client'
import { LvnSyncError } from './gps-lvn.sdk'

export type HotspotClass = 'light' | 'medium' | 'heavy'
export type HotspotRecurrence = 'once' | 'recurring' | 'frequent'
export interface GpsHotspotVehicle { device: string; name: string | null; db_number: string | null; sector: string | null; stops: number; minutes: number }
export interface GpsHotspot {
  id: number
  month: string
  wh_id: number
  lat: number
  lng: number
  stops_count: number
  days_count: number
  vehicles_count: number
  total_minutes: number
  avg_minutes: number
  max_minutes: number
  light_count: number
  medium_count: number
  heavy_count: number
  dominant_class: HotspotClass
  recurrence: HotspotRecurrence
  first_at: string | null
  last_at: string | null
  sector_ids: number[]
  sector_names: string[]
  /** 00387-ب: المنطقة جغرافياً من الزونات (null = خارج الزونات) */
  geo_sector_id?: number | null
  geo_sector_name?: string | null
  geo_zone_name?: string | null
  /** 00405: الحقول الثقيلة تصل فقط من gps_hotspots_details (لوحة البقعة/التصدير) — غير موجودة في قائمة الخريطة */
  vehicles?: GpsHotspotVehicle[]
  days?: string[]
  hours?: number[]
  /** 00405: ساعة/ساعتا الذروة كنص في القائمة المخفّفة (بدل مصفوفة ٢٤ ساعة) */
  peak_hour?: string
}
export interface GpsHotspotsSync { month: string; rows_count: number; thresholds: Record<string, number>; synced_at: string }
export interface GpsHotspotsMonth { month: string; rows: number; synced_at: string }
export interface GpsHotspotsCopyIssue { month: string; attempts: number; last_error: string | null; last_error_at: string | null; completed_at: string | null }
export interface GpsHotspotsList { month: string; rows: GpsHotspot[]; total: number; sync: GpsHotspotsSync | null; months: GpsHotspotsMonth[]; /** 00387-ب: بقع خارج كل الزونات */ unlocated?: number
  /** 20261204001100: تحذير صريح بدل عارض فارغ — GPS_HOTSPOTS_FALLBACK_MONTH/GPS_HOTSPOTS_STALE/GPS_HOTSPOTS_SYNC_MISSING/GPS_HOTSPOTS_INCOMPLETE */
  warning?: string | null
  /** 20261204001100: true = البيانات معروضة من نسخة سابقة لأن آخر نسخة لم تكتمل */
  stale?: boolean
  /** 20261204001100: أشهر لم تكتمل نسخها + سبب الفشل — تُعرض للمشغّل بلا فحص يدوي */
  copy_state?: GpsHotspotsCopyIssue[] }
export interface GpsHotspotsFilters {
  /** YYYY-MM أو YYYY-MM-DD؛ null = آخر شهر منسوخ */
  month?: string | null
  /** null = كل الأصناف؛ الافتراضي في القاعدة = متوسط+ثقيل (الخفيف مخفي) */
  classes?: HotspotClass[] | null
  recurrence?: HotspotRecurrence[] | null
  minVehicles?: number
  sectorIds?: number[] | null
  /** 00405: false = بلا vehicles/days/hours (الخريطة) — الافتراضي true كالسابق */
  details?: boolean
}

export interface GpsHotspotsMonthStats { month: string; spots: number; stops: number; total_minutes: number; multi_vehicle: number; by_class: Partial<Record<HotspotClass, number>>; by_recurrence: Partial<Record<HotspotRecurrence, number>>; by_sector: Array<{ sector_id: number; sector_name: string; spots: number }>; updated_at: string }

export const gpsHotspots = {
  /** 00385: إحصاء شهري دائم (يبقى بعد خروج الشهر من النافذة) — للمقارنة بين الأشهر */
  monthStats: async (): Promise<GpsHotspotsMonthStats[]> => {
    const { data, error } = await supabase.rpc('gps_hotspots_month_stats')
    if (error) throw new LvnSyncError(error.message)
    return (data ?? []) as unknown as GpsHotspotsMonthStats[]
  },
  /** 00405: تفاصيل كاملة لبقعة أو أكثر (لوحة البقعة + التصدير) */
  details: async (ids: number[]): Promise<GpsHotspot[]> => {
    if (!ids.length) return []
    const { data, error } = await supabase.rpc('gps_hotspots_details', { p_ids: ids })
    if (error) throw new LvnSyncError(error.message)
    return (data ?? []) as unknown as GpsHotspot[]
  },
  list: async (f: GpsHotspotsFilters = {}): Promise<GpsHotspotsList> => {
    const { data, error } = await supabase.rpc('gps_hotspots_list', {
      p_month: f.month ? (f.month.length === 7 ? `${f.month}-01` : f.month) : null,
      p_classes: f.classes === undefined ? undefined : f.classes,
      p_recurrence: f.recurrence ?? null,
      p_min_vehicles: f.minVehicles ?? 1,
      p_sector_ids: f.sectorIds && f.sectorIds.length ? f.sectorIds : null,
      p_details: f.details ?? true,
    })
    if (error) throw new LvnSyncError(error.message)
    return data as unknown as GpsHotspotsList
  },
}
