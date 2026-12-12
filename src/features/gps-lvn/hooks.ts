import { useEffect, useRef, useState } from 'react'
import { lvnErrorToast } from './lvn-errors'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  gpsLvn,
  pullShiftWindow,
  type GpsFilters,
  type GpsMapLandmark,
  type GpsTripInvestigation,
  type TripRoutesFilters,
} from '@sdk/gps-lvn.sdk'
import { useUiStore } from '@stores/ui.store'
import { handleAppError } from '@lib/errors/error.handler'

export const gpsKeys = {
  all: ['gps-lvn'] as const,
  dashboard: () => ['gps-lvn', 'dashboard'] as const,
  liveMap: () => ['gps-lvn', 'live-map'] as const,
  mapGeofences: () => ['gps-lvn', 'map-geofences'] as const,
  mapLandmarks: () => ['gps-lvn', 'map-landmarks'] as const,
  alerts: () => ['gps-lvn', 'alerts'] as const,
  zoneEvents: (from: string, to: string) => ['gps-lvn', 'zone-events', from, to] as const,
  zoneVehicles: (zoneId: string, search: string) =>
    ['gps-lvn', 'zone-vehicles', zoneId, search] as const,
  alertPolicies: ['gps-lvn', 'alert-notification-policies'] as const,
  schedulerHealth: ['gps-lvn', 'scheduler-health'] as const,
  devices: (f: GpsFilters) => ['gps-lvn', 'devices', f] as const,
  options: () => ['gps-lvn', 'options'] as const,
  runs: () => ['gps-lvn', 'runs'] as const,
  // 20261128000200: نوافذ الشفتات وحالة سحبها
  shiftWindows: (day: string) => ['gps-lvn', 'shift-windows', day] as const,
  shiftPending: (day: string) => ['gps-lvn', 'shift-pending', day] as const,
  detail: (id: string) => ['gps-lvn', 'detail', id] as const,
  route: (id: string, day: string) => ['gps-lvn', 'route', id, day] as const,
  routeWindow: (id: string, from: string, to: string) =>
    ['gps-lvn', 'route-window', id, from, to] as const,
  trips: (from: string, to: string) => ['gps-lvn', 'trips', from, to] as const,
  tripShiftContext: (departureId: string) =>
    ['gps-lvn', 'trip-shift-context', departureId] as const,
  tripMetrics: (departureIds: string[]) => ['gps-lvn', 'trip-metrics', departureIds] as const,
  tripDiagnostics: (departureIds: string[]) =>
    ['gps-lvn', 'trip-diagnostics', departureIds] as const,
  tripHistoryWindows: (departureId: string) =>
    ['gps-lvn', 'trip-history-windows', departureId] as const,
  tripWindowCoverageAudit: (departureId: string) =>
    ['gps-lvn', 'trip-window-coverage-audit', departureId] as const,
  tripEvents: (departureId: string, eventType: string, page: number) =>
    ['gps-lvn', 'trip-events', departureId, eventType, page] as const,
  tripZoneEvents: (departureId: string) => ['gps-lvn', 'trip-zone-events', departureId] as const,
  tripInvestigations: (departureId: string) =>
    ['gps-lvn', 'trip-investigations', departureId] as const,
  alertEscalations: (alertId: string) => ['gps-lvn', 'alert-escalations', alertId] as const,
  zones: (vehicleId: string) => ['gps-lvn', 'zones', vehicleId] as const,
  candidates: (q: string) => ['gps-lvn', 'candidates', q] as const,
}
/** 00379: تحديث شاشات GPS كل 5 ثوانٍ (كانت 30) — المزامنة مع المزوّد تبقى كل ثانية من useGpsAutoSync */
export const GPS_SCREEN_REFRESH_MS = 5_000
export const useGpsDashboard = () =>
  useQuery({ queryKey: gpsKeys.dashboard(), queryFn: gpsLvn.dashboard, refetchInterval: GPS_SCREEN_REFRESH_MS })
export const useGpsMapGeofences = () =>
  useQuery({ queryKey: gpsKeys.mapGeofences(), queryFn: gpsLvn.mapGeofences, staleTime: 60_000 })
export const useGpsMapLandmarks = () =>
  useQuery({ queryKey: gpsKeys.mapLandmarks(), queryFn: gpsLvn.mapLandmarks, staleTime: 60_000 })
export const useGpsLiveMap = () =>
  useQuery({ queryKey: gpsKeys.liveMap(), queryFn: gpsLvn.liveMap, refetchInterval: GPS_SCREEN_REFRESH_MS })
export const useGpsOpenAlerts = () =>
  useQuery({ queryKey: gpsKeys.alerts(), queryFn: gpsLvn.openAlerts, refetchInterval: GPS_SCREEN_REFRESH_MS })
export const useGpsZoneEvents = (from: string, to: string) =>
  useQuery({
    queryKey: gpsKeys.zoneEvents(from, to),
    queryFn: () => gpsLvn.zoneEvents(from, to),
    enabled: Boolean(from && to),
    refetchInterval: GPS_SCREEN_REFRESH_MS,
  })
export const useGpsSchedulerHealth = () =>
  useQuery({
    queryKey: gpsKeys.schedulerHealth,
    queryFn: gpsLvn.schedulerHealth,
    refetchInterval: GPS_SCREEN_REFRESH_MS,
  })
/** 00154: ربط الزون بالمنطقة + مهلة تنبيه الخروج عن المسار */
export function useGpsZoneSector() {
  const invalidate = useInvalidate(),
    toast = useUiStore((s) => s.addToast)
  return useMutation({
    mutationFn: (x: { id: string; sectorId: number | null }) => gpsLvn.setGeofenceSector(x.id, x.sectorId),
    onSuccess: (_, x) => {
      invalidate()
      toast({ type: 'success', message: x.sectorId ? 'رُبط الزون بالمنطقة — آليات المنطقة تُراقَب ضده تلقائياً' : 'فُكّ ربط الزون بالمنطقة' })
    },
    onError: (error) => toast({ type: 'error', message: handleAppError(error, { scope: 'gpsZoneSector' }).message }),
  })
}
export const useGpsRouteDeviationSettings = () =>
  useQuery({ queryKey: ['gps-lvn', 'route-deviation-settings'] as const, queryFn: gpsLvn.routeDeviationSettings })
export function useSaveGpsRouteDeviationSettings() {
  const qc = useQueryClient(),
    toast = useUiStore((s) => s.addToast)
  return useMutation({
    mutationFn: (graceMinutes: number) => gpsLvn.saveRouteDeviationSettings(graceMinutes),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['gps-lvn', 'route-deviation-settings'] })
      toast({ type: 'success', message: 'حُفظت مهلة التسامح لتنبيه الخروج عن المسار' })
    },
    onError: (error) => toast({ type: 'error', message: handleAppError(error, { scope: 'gpsRouteDeviation' }).message }),
  })
}
export const useGpsAlertNotificationPolicies = () =>
  useQuery({ queryKey: gpsKeys.alertPolicies, queryFn: gpsLvn.alertNotificationPolicies })
export const useGpsZoneVehicles = (zoneId: string, search: string) =>
  useQuery({
    queryKey: gpsKeys.zoneVehicles(zoneId, search),
    queryFn: () => gpsLvn.zoneVehicleCandidates(zoneId, search),
    enabled: Boolean(zoneId),
  })
export const useGpsDevices = (filters: GpsFilters) =>
  useQuery({
    queryKey: gpsKeys.devices(filters),
    queryFn: () => gpsLvn.devices(filters),
    placeholderData: (previous) => previous,
    refetchInterval: GPS_SCREEN_REFRESH_MS,
  })
export const useGpsOptions = () =>
  useQuery({ queryKey: gpsKeys.options(), queryFn: gpsLvn.options })
export const useGpsSyncRuns = () =>
  useQuery({ queryKey: gpsKeys.runs(), queryFn: gpsLvn.syncRuns, refetchInterval: 15_000 })
export const useGpsDetail = (id: string) =>
  useQuery({ queryKey: gpsKeys.detail(id), queryFn: () => gpsLvn.detail(id), enabled: Boolean(id) })
export const useGpsTripHistory = (from: string, to: string) =>
  useQuery({
    queryKey: gpsKeys.trips(from, to),
    queryFn: () => gpsLvn.tripHistory(from, to),
    enabled: Boolean(from && to),
  })
export const useGpsTripMetrics = (departureIds: string[]) =>
  useQuery({
    queryKey: gpsKeys.tripMetrics(departureIds),
    queryFn: () => gpsLvn.tripRouteMetrics(departureIds),
    enabled: departureIds.length > 0,
  })
export const useGpsTripInvestigations = (departureId: string) =>
  useQuery({
    queryKey: gpsKeys.tripInvestigations(departureId),
    queryFn: () => gpsLvn.tripInvestigations(departureId),
    enabled: Boolean(departureId),
  })
export const useGpsAlertEscalations = (alertId: string) =>
  useQuery({
    queryKey: gpsKeys.alertEscalations(alertId),
    queryFn: () => gpsLvn.alertEscalationHistory(alertId),
    enabled: Boolean(alertId),
  })
export const useGpsGeofences = (vehicleId: string, enabled = true) =>
  useQuery({
    queryKey: gpsKeys.zones(vehicleId),
    queryFn: () => gpsLvn.geofences(vehicleId),
    enabled: enabled && Boolean(vehicleId),
  })
export const useGpsCandidates = (search: string, enabled: boolean) =>
  useQuery({
    queryKey: gpsKeys.candidates(search),
    queryFn: () => gpsLvn.candidates(search),
    enabled,
  })
const useInvalidate = () => {
  const qc = useQueryClient()
  return () => void qc.invalidateQueries({ queryKey: gpsKeys.all })
}
export function useGpsAutoSync(enabled = true) {
  const qc = useQueryClient(),
    running = useRef(false),
    [lastAttempt, setLastAttempt] = useState<string | null>(null),
    /**
     * 00377-I: سبب التوقف. `null` = يعمل.
     * كان المؤقت يقرع كل ثانية إلى الأبد حتى بعد رفض دائم (403)، فلا تتغيّر
     * النتيجة أبداً في الجلسة نفسها. الآن نتوقف عند الرفض ونعود عند تغيّر الحالة.
     */
    [blocked, setBlocked] = useState<'forbidden' | 'session' | null>(null)
  const syncCode = gpsKeys.all
  useEffect(() => {
    if (!enabled || blocked) return
    const execute = async () => {
      if (document.visibilityState !== 'visible' || running.current) return
      running.current = true
      try {
        await gpsLvn.sync('incremental')
        await qc.invalidateQueries({ queryKey: syncCode })
        setLastAttempt(new Date().toISOString())
      } catch (error) {
        // The visible sync log reports data failures; avoid a toast every second.
        const status = (error as { status?: number }).status
        const code = (error as { code?: string }).code
        if (status === 403 || code === 'GPS_SYNC_FORBIDDEN') {
          // دور ناقص: لا يتغيّر في هذه الجلسة ⇒ توقّف (والرسالة في لائحة GPS)
          setBlocked('forbidden')
        } else if (status === 401 || code === 'LVN_SESSION_INVALID') {
          // جلسة ميتة: التوقف لا يفيد — حارس `useRevokedSessionWatch` سيطرد المستخدم
          setBlocked('session')
        }
        // بقية الأخطاء (شبكة/مزوّد/قاعدة) مؤقتة: نكمل المحاولة
      } finally {
        running.current = false
      }
    }
    /**
     * كان `setInterval(1000)` مع عمل يستغرق ~٢ ثانية (قياس: متوسط ٢.٠٧ث لـ٨٠٢ تشغيلاً)،
     * أي مؤقت أسرع من عمله فيقرع ويُرفض دائماً. صار ٥ ثوانٍ: أطول من العمل، وأقرب
     * لتحديث شاشة GPS (GPS_SCREEN_REFRESH_MS = ٥ ثوانٍ) فلا يسبق الشاشة.
     */
    const timer = window.setInterval(() => void execute(), 5_000)
    return () => window.clearInterval(timer)
  }, [enabled, qc, blocked, syncCode])
  return { lastAttempt, blocked }
}
export function useGpsAlertWorkflow() {
  const invalidate = useInvalidate(),
    toast = useUiStore((s) => s.addToast)
  return useMutation({
    mutationFn: (
      action:
        | { type: 'acknowledge'; alertId: string }
        | { type: 'resolve'; alertId: string; note: string },
    ) =>
      action.type === 'acknowledge'
        ? gpsLvn.acknowledgeAlert(action.alertId)
        : gpsLvn.resolveAlert(action.alertId, action.note),
    onSuccess: (_, action) => {
      invalidate()
      toast({
        type: 'success',
        message:
          action.type === 'acknowledge'
            ? 'تم إقرار متابعة التنبيه'
            : 'تم إغلاق التنبيه وتسجيل المعالجة',
      })
    },
    onError: (error) =>
      toast({
        type: 'error',
        message: handleAppError(error, { scope: 'gpsAlertWorkflow' }).message,
      }),
  })
}
export function useGpsAlertNotificationPolicySave() {
  const client = useQueryClient(),
    toast = useUiStore((s) => s.addToast)
  return useMutation({
    mutationFn: gpsLvn.saveAlertNotificationPolicy,
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: gpsKeys.alertPolicies })
      toast({ type: 'success', message: 'تم حفظ سياسة إشعار GPS' })
    },
    onError: (error) =>
      toast({ type: 'error', message: handleAppError(error, { scope: 'gpsAlertPolicy' }).message }),
  })
}
export function useGpsZoneVehicleAssignment() {
  const invalidate = useInvalidate(),
    toast = useUiStore((s) => s.addToast)
  return useMutation({
    mutationFn: (input: { zoneId: string; vehicleIds: string[] }) =>
      gpsLvn.replaceZoneVehicles(input.zoneId, input.vehicleIds),
    onSuccess: (count) => {
      invalidate()
      toast({ type: 'success', message: `تم حفظ إسناد الزون إلى ${count} آلية` })
    },
    onError: (error) =>
      toast({
        type: 'error',
        message: handleAppError(error, { scope: 'gpsZoneVehicles' }).message,
      }),
  })
}
export function useGpsPlatformGeofence() {
  const invalidate = useInvalidate(),
    toast = useUiStore((s) => s.addToast)
  return useMutation({
    mutationFn: (
      action:
        | {
            type: 'save'
            id: string | null
            name: string
            polygon: Array<{ lat: number; lng: number } | [number, number]>
            color: string
            sectorId?: number | null
          }
        | { type: 'archive'; id: string },
    ) => {
      if (action.type === 'save')
        return gpsLvn
          .savePlatformGeofence(action.id, action.name, action.polygon, action.color, action.sectorId ?? null)
          .then(() => undefined)
      return gpsLvn.archivePlatformGeofence(action.id)
    },
    onSuccess: (_, action) => {
      invalidate()
      toast({
        type: 'success',
        message: action.type === 'save' ? 'تم حفظ الزون التشغيلي' : 'تمت أرشفة الزون',
      })
    },
    onError: (error) =>
      toast({
        type: 'error',
        message: handleAppError(error, { scope: 'gpsPlatformZone' }).message,
      }),
  })
}
export function useGpsMapLandmark() {
  const qc = useQueryClient()
  const toast = useUiStore((state) => state.addToast)
  return useMutation({
    mutationFn: (
      action:
        | { type: 'save'; landmark: Omit<GpsMapLandmark, 'id'> & { id: string | null } }
        | { type: 'archive'; id: string },
    ) =>
      action.type === 'save'
        ? gpsLvn.saveMapLandmark(action.landmark).then(() => undefined)
        : gpsLvn.archiveMapLandmark(action.id),
    onSuccess: (_, action) => {
      void qc.invalidateQueries({ queryKey: gpsKeys.mapLandmarks() })
      toast({
        type: 'success',
        message: action.type === 'save' ? 'تم حفظ المعلم على الخريطة الحية' : 'تمت أرشفة المعلم',
      })
    },
    onError: (error) =>
      toast({
        type: 'error',
        message: handleAppError(error, { scope: 'gpsMapLandmark' }).message,
      }),
  })
}
export function useGpsTripInvestigationSave() {
  const client = useQueryClient(),
    toast = useUiStore((state) => state.addToast)
  return useMutation({
    mutationFn: (input: {
      id?: string
      departureId: string
      eventType: GpsTripInvestigation['event_type']
      eventAt: string
      note: string
      status: GpsTripInvestigation['status']
    }) => gpsLvn.saveTripInvestigation(input),
    onSuccess: (_, input) => {
      void client.invalidateQueries({ queryKey: gpsKeys.tripInvestigations(input.departureId) })
      toast({
        type: 'success',
        message: input.id ? 'تم تحديث معالجة ملاحظة GPS' : 'تم حفظ ملاحظة التحقيق وتدقيقها',
      })
    },
    onError: (error) =>
      toast({
        type: 'error',
        message: handleAppError(error, { scope: 'gpsTripInvestigation' }).message,
      }),
  })
}
export function useGpsSync() {
  const invalidate = useInvalidate(),
    toast = useUiStore((s) => s.addToast)
  return useMutation({
    mutationFn: (action: 'test' | 'full' | 'incremental') => gpsLvn.sync(action),
    onSuccess: (data) => {
      invalidate()
      if (data.skipped) {
        toast({ type: 'info', message: 'مزامنة أخرى جارية الآن — ستظهر نتيجتها في سجل المزامنة خلال لحظات.' })
        return
      }
      toast({
        type: 'success',
        message:
          data.action === 'test'
            ? 'تم الاتصال بخدمة LVN بنجاح'
            : `اكتملت المزامنة: ${data.received ?? 0} جهاز مستلم، ${data.inserted ?? 0} جديد`,
      })
    },
    onError: (error) => {
      handleAppError(error, { scope: 'gpsLvnSync' })
      toast({ type: 'error', message: lvnErrorToast((error as { code?: string; message?: string }).code ?? (error as Error).message) })
    },
  })
}
export function useGpsBind() {
  const invalidate = useInvalidate(),
    toast = useUiStore((s) => s.addToast)
  return useMutation({
    mutationFn: (x: { deviceId: string; vehicleId: string; notes?: string }) =>
      gpsLvn.bind(x.deviceId, x.vehicleId, x.notes),
    onSuccess: () => {
      invalidate()
      toast({ type: 'success', message: 'تم ربط جهاز GPS بالآلية' })
    },
    onError: (error) =>
      toast({ type: 'error', message: handleAppError(error, { scope: 'gpsLvnBind' }).message }),
  })
}
export function useGpsGeofenceAssignment() {
  const invalidate = useInvalidate(),
    toast = useUiStore((s) => s.addToast)
  return useMutation({
    mutationFn: (x: { vehicleId: string; geofenceId: string; assigned: boolean }) =>
      x.assigned
        ? gpsLvn.unassignGeofence(x.vehicleId, x.geofenceId)
        : gpsLvn.assignGeofence(x.vehicleId, x.geofenceId),
    onSuccess: () => {
      invalidate()
      toast({ type: 'success', message: 'تم تحديث الزون المخصص للآلية' })
    },
    onError: (error) =>
      toast({ type: 'error', message: handleAppError(error, { scope: 'gpsGeofence' }).message }),
  })
}
export function useGpsUnbind() {
  const invalidate = useInvalidate(),
    toast = useUiStore((s) => s.addToast)
  return useMutation({
    mutationFn: (deviceId: string) => gpsLvn.unbind(deviceId),
    onSuccess: () => {
      invalidate()
      toast({ type: 'success', message: 'تم فك ارتباط جهاز GPS عن الآلية' })
    },
    onError: (error) =>
      toast({ type: 'error', message: handleAppError(error, { scope: 'gpsLvnUnbind' }).message }),
  })
}

/* 00343: قائمة مسارات الانطلاقيات */
export const useTripRoutesList = (filters: TripRoutesFilters, limit: number, offset: number, live = false) =>
  useQuery({
    queryKey: ['gps-lvn', 'trip-routes', filters, limit, offset] as const,
    queryFn: () => gpsLvn.tripRoutesList(filters, limit, offset),
    placeholderData: (prev) => prev,
    refetchInterval: live ? 60_000 : false,
  })
export const useTripRoutesFilterOptions = () =>
  useQuery({ queryKey: ['gps-lvn', 'trip-routes', 'options'] as const, queryFn: gpsLvn.tripRoutesFilterOptions, staleTime: 5 * 60_000 })
export const usePullTripRouteNow = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (departureId: string) => gpsLvn.pullTripRouteNow(departureId),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['gps-lvn', 'trip-routes'] }),
  })
}
/* 00344: مسار انطلاقية واحدة (يُحدَّث كل دقيقة ما دام غير نهائي) */
export const useTripRoute = (departureId: string | null | undefined, maxPoints = 3000) =>
  useQuery({
    queryKey: ['gps-lvn', 'trip-routes', 'detail', departureId, maxPoints] as const,
    queryFn: () => gpsLvn.tripRoute(departureId as string, maxPoints),
    enabled: Boolean(departureId),
    refetchInterval: (q) => (q.state.data && !q.state.data.is_final ? 60_000 : false),
  })

/* ─────────── 20261128000200: نوافذ الشفتات وسحبها ─────────── */

/** نوافذ الشفتات النشطة ليوم — من hr_shifts مع دعم العبور لمنتصف الليل */
export function useGpsShiftWindows(day: string) {
  return useQuery({
    queryKey: gpsKeys.shiftWindows(day),
    queryFn: () => gpsLvn.shiftWindows(day),
    enabled: Boolean(day),
    staleTime: 300_000,
  })
}

/**
 * حالة كل شفت: نقاطه في القاعدة أم تحتاج سحباً من المزوّد.
 * يُعاد الجلب بعد أي سحب أو بناء.
 */
export function useGpsShiftPending(day: string) {
  return useQuery({
    queryKey: gpsKeys.shiftPending(day),
    queryFn: () => gpsLvn.shiftPending(day),
    enabled: Boolean(day),
    staleTime: 30_000,
  })
}

/**
 * سحب شفت كامل من المزوّد — دفعةً دفعة مع تقدُّم حقيقي.
 * لا يبدأ تلقائياً: يحتاج نقرة صريحة لأن كل جهاز = طلب خارجي.
 */
export function usePullShiftWindow() {
  const qc = useQueryClient()
  const toast = useUiStore((s) => s.addToast)
  return useMutation({
    mutationFn: (v: { day: string; window: { from: string; to: string }; onProgress?: (p: { done: number; total: number; inserted: number; device: string }) => void; signal?: AbortSignal }) =>
      pullShiftWindow(v),
    onSuccess: (r, v) => {
      void qc.invalidateQueries({ queryKey: gpsKeys.shiftPending(v.day) })
      void qc.invalidateQueries({ queryKey: gpsKeys.runs() })
      void qc.invalidateQueries({ queryKey: ['map-planning'] })
      const failed = r.failed.length
      if (r.aborted) {
        toast({
          type: 'info',
          message: `أُوقف السحب: ${r.done} من ${r.total} جهازاً · ${r.inserted} نقطة جديدة`,
        })
        return
      }
      toast({
        type: failed > 0 ? 'error' : 'success',
        message: failed > 0
          ? `اكتمل السحب مع ${failed} فشلاً: ${r.inserted} نقطة جديدة من ${r.done - failed} جهازاً`
          : `اكتمل السحب: ${r.inserted} نقطة جديدة من ${r.done} جهازاً`,
      })
    },
    onError: (error) => {
      toast({ type: 'error', message: handleAppError(error, { scope: 'gpsLvnSync' }).message })
    },
  })
}
