import { sdkGuard, sdkVoid, supabase } from './client'

export type GpsOnline = 'online' | 'offline' | 'unknown'
export type GpsOperational = 'moving' | 'idle' | 'parked' | 'unknown'
export interface GpsDashboard {
  total: number
  online: number
  offline: number
  moving: number
  stopped: number
  bound: number
  unbound: number
  stale: number
  alarms: number
  last_success_at: string | null
  last_full_sync_at: string | null
  last_incremental_sync_at: string | null
  last_error_code: string | null
  api_version: string | null
}
export interface GpsDevice {
  id: string
  external_id: string
  device_name: string
  imei: string | null
  vin: string | null
  plate_number: string | null
  registration_number: string | null
  object_owner: string | null
  device_model: string | null
  driver_name: string | null
  online_status: GpsOnline
  engine_status: 'on' | 'off' | 'unknown'
  operational_status: GpsOperational
  alarm: string | null
  last_seen_at: string | null
  latitude: number | null
  longitude: number | null
  speed: number | null
  speed_unit: string | null
  course: number | null
  power: string | null
  address: string | null
  fix_time: string | null
  garage_vehicle_id: string | null
  garage_vehicle_name: string | null
  garage_db_number: string | null
  active_departure_id: string | null
  departure_driver: string | null
  departed_at: string | null
  trip_stage: 'none' | 'to_work' | 'at_work' | 'returning_to_garage'
  assigned_zone_count: number
  inside_assigned_zone: boolean
  total_count: number
}
export interface GpsFilters {
  search?: string
  online?: GpsOnline
  operational?: GpsOperational
  binding?: 'bound' | 'unbound'
  freshness?: 'fresh' | 'stale'
  owner?: string
  model?: string
  trip?: 'active' | 'inactive'
  zone?: 'inside' | 'outside' | 'unassigned'
  page?: number
  pageSize?: number
}
export interface GpsOptions {
  owners: string[]
  models: string[]
  drivers: string[]
}
export interface GpsSyncRun {
  id: string
  sync_type: 'connection_test' | 'full' | 'incremental'
  status: 'running' | 'success' | 'partial' | 'failed'
  started_at: string
  finished_at: string | null
  pages_count: number
  received_count: number
  inserted_count: number
  updated_count: number
  error_code: string | null
  error_message: string | null
}
export interface GpsDeviceDetail extends Omit<GpsDevice, 'device_name' | 'total_count'> {
  name: string
  sim_number: string | null
  msisdn: string | null
  group_id: string | null
  protocol: string | null
  is_active: boolean
  vendor_updated_at: string | null
  sensors: Array<{ name?: string; value?: string; show_in_popup?: string }>
  services: Array<{ name?: string; value?: string }>
  altitude: number | null
  garage_plate_number: string | null
  assigned_zones: Array<{
    id: string
    name: string
    source: 'lvn' | 'platform'
    color: string
    inside: boolean
  }>
}
export interface GpsBindingCandidate {
  id: string
  vehicle_name: string
  db_number: string
  plate_number: string
  chassis_number: string
  current_device_id: string | null
}
export interface GpsGeofence {
  id: string
  name: string
  source: 'lvn' | 'platform'
  color: string
  is_assigned: boolean
}
export interface GpsAlertNotificationPolicy {
  alert_type: GpsAlertType
  enabled: boolean
  priority: 'low' | 'normal' | 'high' | 'critical'
  recipient_roles: string[]
  in_app_enabled: boolean
  push_enabled: boolean
  sound_enabled: boolean
  only_during_departure: boolean
  escalation_minutes: number
  escalation_repeat_minutes: number
  escalation_levels: number
  updated_at: string
}
export interface GpsZoneVehicleCandidate {
  vehicle_id: string
  vehicle_name: string
  db_number: string
  plate_number: string | null
  vehicle_category: string
  is_assigned: boolean
  device_id: string | null
  device_name: string | null
}
export interface GpsMapGeofence {
  id: string
  name: string
  source: 'lvn' | 'platform'
  color: string
  polygon: Array<{ lat: number; lng: number } | [number, number]>
  /** 00154: المنطقة التشغيلية المرتبطة بالزون (اتحاد زونات المنطقة = حدودها) */
  sector_id?: number | null
  area_name?: string | null
  parent_sector?: string | null
}
export type GpsAlertType = 'gps_offline' | 'gps_stale' | 'outside_zone' | 'engine_idle' | 'route_deviation'
export interface GpsRouteDeviationSettings {
  grace_minutes: number
  updated_at: string
}
export type GpsLandmarkIcon =
  | 'pin'
  | 'building'
  | 'garage'
  | 'fuel'
  | 'maintenance'
  | 'warehouse'
  | 'office'
  | 'checkpoint'
  | 'warning'
  | 'trash'
  | 'tree'
  | 'park'
  | 'hospital'
  | 'school'
  | 'restaurant'
  | 'water'
  | 'camera'
  | 'parking'
  | 'toilet'
  | 'bridge'
  | 'target'
  | 'flag'
export interface GpsMapLandmark {
  id: string
  name: string
  category:
    'landmark' | 'garage' | 'station' | 'maintenance' | 'office' | 'checkpoint' | 'hazard' | 'other'
  icon: GpsLandmarkIcon
  latitude: number
  longitude: number
  color: string
  notes: string | null
}
export interface GpsLiveDevice {
  device_id: string
  device_name: string
  external_id: string
  latitude: number
  longitude: number
  speed: number | null
  course: number | null
  address: string | null
  fix_time: string | null
  online_status: GpsOnline
  engine_status: 'on' | 'off' | 'unknown'
  operational_status: GpsOperational
  garage_vehicle_id: string | null
  vehicle_name: string | null
  db_number: string | null
  driver_name: string | null
  departure_id: string | null
  trip_stage: GpsDevice['trip_stage']
  assigned_zone_count: number
  inside_assigned_zone: boolean
  /** 00419: آخر لحظة تحركت فيها الآلية — بها تُحسب «متوقفة منذ…» في الواجهة. null = لا حركة في نافذة السجل (٣٦ ساعة) */
  stopped_since: string | null
  /** 00419: هل السائق مرتبط بملف موظف فعلاً (لا نص بديل)؟ */
  driver_linked: boolean
}
export interface GpsOperationalAlert {
  id: string
  device_id: string
  device_name: string
  garage_vehicle_id: string | null
  vehicle_name: string | null
  db_number: string | null
  departure_id: string | null
  alert_type: GpsAlertType
  severity: 'info' | 'warning' | 'critical'
  title: string
  details: Record<string, unknown>
  opened_at: string
  acknowledged_at: string | null
  acknowledged_by: string | null
  occurrence_count: number
  last_detected_at: string
}
export interface GpsZoneEvent {
  id: number
  event_type: 'enter' | 'exit'
  occurred_at: string
  device_id: string
  device_name: string
  garage_vehicle_id: string | null
  vehicle_name: string | null
  db_number: string | null
  departure_id: string | null
  geofence_id: string
  geofence_name: string
  latitude: number
  longitude: number
  total_count: number
}
export interface GpsRoutePoint {
  latitude: number
  longitude: number
  speed: number | null
  course: number | null
  address: string | null
  fix_time: string
  engine_status: 'on' | 'off' | 'unknown'
  operational_status: GpsOperational
  total_count?: number
}
export interface GpsSchedulerHealth {
  last_incremental_at: string | null
  incremental_age_seconds: number | null
  gps_schedule_healthy: boolean
  push_pending: number
  push_overdue: number
  push_processing_stuck: number
  push_failed_24h: number
  active_push_subscriptions: number
  push_schedule_healthy: boolean
}
export interface GpsTripRouteMetric {
  departure_id: string
  moving_seconds: number
  stopped_seconds: number
  stop_count: number
  gap_count: number
  largest_gap_seconds: number
  stored_points: number
}
export interface GpsTripRouteDiagnostic {
  departure_id: string
  diagnosis_code:
    | 'unbound'
    | 'import_failed'
    | 'no_data'
    | 'provider_payload_rejected'
    | 'storage_deficit'
    | 'late_first_fix'
    | 'early_last_fix'
    | 'internal_gaps'
    | 'windows_not_fully_imported'
    | 'healthy'
  expected_seconds: number
  expected_72h_windows: number
  gps_points: number
  first_fix: string | null
  last_fix: string | null
  leading_gap_seconds: number
  trailing_gap_seconds: number
  internal_gap_count: number
  largest_gap_seconds: number
  import_status: 'running' | 'success' | 'partial' | 'failed' | null
  import_range_from: string | null
  import_range_to: string | null
  chunks_requested: number | null
  chunks_completed: number | null
  source_points: number | null
  valid_points: number | null
  stored_points: number | null
  rejected_points: number | null
  error_code: string | null
  source_storage_delta: number
}
export interface GpsHistoryWindowProgress {
  window_index: number
  range_from: string
  range_to: string
  status: 'pending' | 'running' | 'success' | 'partial' | 'failed'
  run_id: string | null
  chunks_requested: number | null
  chunks_completed: number | null
  source_points: number | null
  valid_points: number | null
  stored_points: number | null
  rejected_points: number | null
  error_code: string | null
  finished_at: string | null
}
export interface GpsTripWindowCoverageAudit {
  window_index: number
  range_from: string
  range_to: string
  expected_seconds: number
  import_status: 'pending' | 'running' | 'success' | 'partial' | 'failed'
  run_id: string | null
  chunks_requested: number | null
  chunks_completed: number | null
  source_points: number | null
  valid_points: number | null
  reported_stored_points: number | null
  rejected_points: number | null
  actual_stored_points: number
  renderable_points: number
  first_fix: string | null
  last_fix: string | null
  leading_gap_seconds: number
  trailing_gap_seconds: number
  internal_gap_count: number
  largest_gap_seconds: number
  covered_seconds: number
  coverage_percent: number
  source_acceptance_percent: number
  storage_match_percent: number
  render_complete: boolean
  diagnosis_code:
    | 'unbound'
    | 'not_audited'
    | 'import_failed'
    | 'provider_payload_rejected'
    | 'storage_deficit'
    | 'render_limit'
    | 'no_data'
    | 'late_first_fix'
    | 'early_last_fix'
    | 'internal_gaps'
    | 'window_incomplete'
    | 'healthy'
  error_code: string | null
  finished_at: string | null
}
export interface GpsTripZoneEvent {
  id: number
  event_type: 'enter' | 'exit'
  occurred_at: string
  geofence_id: string
  geofence_name: string
  latitude: number
  longitude: number
}
export interface GpsTripInvestigation {
  id: string
  event_type: 'route' | 'stop' | 'gap' | 'zone_enter' | 'zone_exit'
  event_at: string
  note: string
  status: 'open' | 'in_review' | 'resolved'
  assigned_to: string | null
  created_by: string
  actor_name: string
  created_at: string
  updated_at: string
}
export interface GpsTripRouteEvent {
  departure_id: string
  event_type: 'stop' | 'gap'
  event_start: string
  event_end: string
  duration_seconds: number
  latitude: number
  longitude: number
  address: string | null
}
export interface GpsTripRouteEventPage extends Omit<GpsTripRouteEvent, 'departure_id'> {
  total_count: number
}
export interface GpsAlertEscalationHistory {
  alert_id?: string
  notification_id: string
  level: number
  user_id: string
  created_at: string
  is_read: boolean
  read_at: string | null
  dismissed_at: string | null
}
export interface GpsTripShiftExportContext {
  departure_id: string
  assignment_id: string
  shift: string
  driver_name: string
  area_name: string
  overlap_from: string
  overlap_to: string
  overlap_seconds: number
  is_departure_driver: boolean
}
export interface GpsTripShiftContext {
  assignment_id: string
  shift: string
  driver_name: string
  sector_id: number
  area_name: string
  starts_at: string
  ends_at: string | null
  overlap_from: string
  overlap_to: string
  overlap_seconds: number
  is_departure_driver: boolean
}
export interface GpsTripHistory {
  departure_id: string
  vehicle_id: string
  device_id: string | null
  db_number: string
  vehicle_name: string
  driver_name: string
  departed_at: string
  returned_at: string | null
  gps_points: number
  first_fix: string | null
  last_fix: string | null
  covered_seconds: number
  total_seconds: number
  coverage_percent: number
  gap_count: number
  largest_gap_seconds: number
  gps_coverage: 'covered' | 'partial' | 'no_data' | 'unbound'
  last_import_status: 'success' | 'partial' | 'failed' | null
  source_points: number | null
  stored_points: number | null
  imported_at: string | null
}
export interface GpsSyncResult {
  ok: boolean
  action: 'test' | 'full' | 'incremental' | 'history'
  /** 00366: تحديث جزئي تُخطّي لأن مزامنة أخرى جارية (ليس خطأ) */
  skipped?: boolean
  reason?: string
  message?: string
  pages?: number
  received?: number
  inserted?: number
  updated?: number
  cursorSaved?: boolean
  status?: 'success' | 'partial'
  sourcePoints?: number
  validPoints?: number
  insertedPoints?: number
  storedPoints?: number
  rejectedPoints?: number
  chunks?: number
  rangeTruncated?: boolean
  windowIndex?: number
  nextWindowIndex?: number
}

/* 00386-أ: أُزيلت أنواع بقع التوقف القديمة (00362) — الخلف: @sdk/gps-hotspots.sdk */

export interface GpsShiftWindow {
  shift_id: string
  shift_name: string
  /** HH:MM بتوقيت بغداد */
  start: string
  end: string
  start_utc: string
  end_utc: string
  crosses_midnight: boolean
  hours?: number | null
  note?: string | null
}

export interface GpsShiftWindows {
  day: string
  windows: Array<GpsShiftWindow & { overlaps_with?: string[] }>
}

export type ShiftPullState = 'local' | 'missing' | 'built_points_purged'

export interface GpsShiftPending {
  day: string
  fleet: number
  shifts: Array<{
    shift_id: string
    shift_name: string
    start: string
    end: string
    start_utc: string
    end_utc: string
    crosses_midnight: boolean
    points: number
    oldest: string | null
    newest: string | null
    visits_built: number
    state: ShiftPullState
    /** مزوّد LVN يحتفظ >شهر — بعده لا يمكن السحب */
    can_pull: boolean
  }>
}

export interface LvnHistoryTarget {
  batch_no: number
  device_id: string
  external_id: string
  device_name: string
  vehicle_name: string
}

/**
 * سحب نقاط شفت كامل من المزوّد — دفعةً دفعة.
 *
 * لماذا لا نستدعي جهازاً واحداً؟ لأن السحب جهازاً جهازاً عبر ١٤٩ آلية يعني ١٤٩
 * طلباً متتابعاً في نافذة واحدة، وأي انقطاع يفقد ما بعده بلا أثر. هنا:
 *   · نمرّ على الدفعات (٢٥ جهازاً) ونستدعي `history` لكل جهاز بنافذة الشفت.
 *   · نتوقّف عند أول فشل **بلا** إخفائه: نُعيد ما نجح وما فشل ولماذا.
 *   · `onProgress` يُبلّغ الواجهة بعد كل جهاز لتظهر تقدُّم حقيقي لا وهمي.
 *   · الإلغاء عبر AbortSignal يوقف بين جهازين — لا في منتصف كتابة.
 */
export async function pullShiftWindow(opts: {
  day: string
  window: { from: string; to: string }
  batchSize?: number
  onProgress?: (p: { done: number; total: number; inserted: number; device: string }) => void
  signal?: AbortSignal
}): Promise<ShiftPullResult> {
  const size = Math.max(1, Math.min(opts.batchSize ?? 25, 50))
  const targets = await gpsLvn.historyTargets()
  const total = targets.total_devices
  const batches = targets.total_batches
  const result: ShiftPullResult = {
    day: opts.day, window: opts.window, total, done: 0, inserted: 0,
    failed: [], aborted: false,
  }
  for (let b = 0; b < batches; b++) {
    if (opts.signal?.aborted) { result.aborted = true; break }
    const devices = await gpsLvn.historyTargetBatch(b, size)
    for (const d of devices) {
      if (opts.signal?.aborted) { result.aborted = true; break }
      try {
        const r = await gpsLvn.importDayHistory(d.device_id, opts.day, opts.window)
        result.inserted += Number(r.insertedPoints ?? 0)
      } catch (e) {
        result.failed.push({
          device: d.vehicle_name || d.device_name,
          error: (e as { message?: string }).message ?? 'LVN_HISTORY_SYNC_FAILED',
        })
      }
      result.done++
      opts.onProgress?.({
        done: result.done, total, inserted: result.inserted,
        device: d.vehicle_name || d.device_name,
      })
    }
  }
  return result
}

export interface ShiftPullResult {
  day: string
  window: { from: string; to: string }
  total: number
  done: number
  inserted: number
  failed: Array<{ device: string; error: string }>
  aborted: boolean
}

export const gpsLvn = {
  dashboard: async () =>
    (await sdkGuard(supabase.rpc('gps_lvn_dashboard'))) as unknown as GpsDashboard,
  devices: async (filter: GpsFilters = {}) => {
    const size = filter.pageSize ?? 30,
      page = filter.page ?? 1
    return ((await sdkGuard(
      supabase.rpc('gps_lvn_devices_v2', {
        p_search: filter.search?.trim() || null,
        p_online: filter.online ?? null,
        p_operational: filter.operational ?? null,
        p_binding: filter.binding ?? null,
        p_freshness: filter.freshness ?? null,
        p_owner: filter.owner ?? null,
        p_model: filter.model ?? null,
        p_trip: filter.trip ?? null,
        p_zone: filter.zone ?? null,
        p_limit: size,
        p_offset: (page - 1) * size,
      }),
    )) ?? []) as unknown as GpsDevice[]
  },
  options: async () =>
    (await sdkGuard(supabase.rpc('gps_lvn_filter_options'))) as unknown as GpsOptions,
  syncRuns: async () =>
    ((await sdkGuard(supabase.rpc('gps_lvn_sync_runs', { p_limit: 20 }))) ??
      []) as unknown as GpsSyncRun[],
  mapGeofences: async () =>
    ((await sdkGuard(supabase.rpc('gps_lvn_map_geofences'))) ?? []) as unknown as GpsMapGeofence[],
  mapLandmarks: async () =>
    ((await sdkGuard(supabase.rpc('gps_map_landmarks_list'))) ?? []) as unknown as GpsMapLandmark[],
  saveMapLandmark: async (landmark: Omit<GpsMapLandmark, 'id'> & { id: string | null }) =>
    (await sdkGuard(
      supabase.rpc('gps_map_landmark_save', {
        p_id: landmark.id,
        p_name: landmark.name.trim(),
        p_category: landmark.category,
        p_latitude: landmark.latitude,
        p_longitude: landmark.longitude,
        p_color: landmark.color,
        p_notes: landmark.notes?.trim() || null,
        p_icon: landmark.icon,
      }),
    )) as unknown as string,
  archiveMapLandmark: async (id: string) => {
    await sdkVoid(supabase.rpc('gps_map_landmark_archive', { p_id: id }))
  },
  liveMap: async () =>
    ((await sdkGuard(supabase.rpc('gps_lvn_live_map'))) ?? []) as unknown as GpsLiveDevice[],
  openAlerts: async () =>
    ((await sdkGuard(supabase.rpc('gps_lvn_open_alerts', { p_limit: 100 }))) ??
      []) as unknown as GpsOperationalAlert[],
  acknowledgeAlert: async (alertId: string) => {
    await sdkVoid(supabase.rpc('gps_alert_acknowledge', { p_alert_id: alertId }))
  },
  resolveAlert: async (alertId: string, note: string) => {
    await sdkVoid(supabase.rpc('gps_alert_resolve', { p_alert_id: alertId, p_note: note.trim() }))
  },
  zoneEvents: async (from: string, to: string, page = 1, pageSize = 100) =>
    ((await sdkGuard(
      supabase.rpc('gps_zone_events_list', {
        p_from: from,
        p_to: to,
        p_vehicle_id: null,
        p_geofence_id: null,
        p_limit: pageSize,
        p_offset: (page - 1) * pageSize,
      }),
    )) ?? []) as unknown as GpsZoneEvent[],
  savePlatformGeofence: async (
    id: string | null,
    name: string,
    polygon: GpsMapGeofence['polygon'],
    color: string,
    sectorId: number | null = null,
  ) =>
    (await sdkGuard(
      supabase.rpc('gps_platform_geofence_save', {
        p_id: id,
        p_name: name.trim(),
        p_polygon: polygon,
        p_color: color,
        p_sector_id: sectorId,
      }),
    )) as unknown as string,
  /** 00154: ربط أي زون نشط بمنطقة تشغيلية (أو فكّه بـ null) */
  setGeofenceSector: async (id: string, sectorId: number | null) => {
    await sdkVoid(supabase.rpc('gps_geofence_set_sector', { p_id: id, p_sector_id: sectorId }))
  },
  routeDeviationSettings: async () => {
    const rows = ((await sdkGuard(supabase.rpc('gps_route_deviation_settings_get'))) ?? []) as unknown as GpsRouteDeviationSettings[]
    return rows[0] ?? { grace_minutes: 3, updated_at: '' }
  },
  saveRouteDeviationSettings: async (graceMinutes: number) => {
    await sdkVoid(supabase.rpc('gps_route_deviation_settings_save', { p_grace_minutes: graceMinutes }))
  },
  archivePlatformGeofence: async (id: string) => {
    await sdkVoid(supabase.rpc('gps_platform_geofence_archive', { p_id: id }))
  },
  alertNotificationPolicies: async () =>
    ((await sdkGuard(supabase.rpc('gps_alert_notification_policies_list'))) ??
      []) as unknown as GpsAlertNotificationPolicy[],
  saveAlertNotificationPolicy: async (policy: Omit<GpsAlertNotificationPolicy, 'updated_at'>) => {
    await sdkVoid(supabase.rpc('gps_alert_notification_policy_save', {
        p_alert_type: policy.alert_type,
        p_enabled: policy.enabled,
        p_priority: policy.priority,
        p_recipient_roles: policy.recipient_roles,
        p_in_app: policy.in_app_enabled,
        p_push: policy.push_enabled,
        p_sound: policy.sound_enabled,
        p_only_during_departure: policy.only_during_departure,
        p_escalation_minutes: policy.escalation_minutes,
        p_escalation_repeat_minutes: policy.escalation_repeat_minutes,
        p_escalation_levels: policy.escalation_levels,
      }),
    )
  },
  zoneVehicleCandidates: async (geofenceId: string, search = '') =>
    ((await sdkGuard(
      supabase.rpc('gps_zone_vehicle_candidates', {
        p_geofence_id: geofenceId,
        p_search: search.trim() || null,
      }),
    )) ?? []) as unknown as GpsZoneVehicleCandidate[],
  replaceZoneVehicles: async (geofenceId: string, vehicleIds: string[]) =>
    (await sdkGuard(
      supabase.rpc('gps_zone_replace_vehicles', {
        p_geofence_id: geofenceId,
        p_vehicle_ids: vehicleIds,
      }),
    )) as unknown as number,
  detail: async (id: string) =>
    (await sdkGuard(
      supabase.rpc('gps_lvn_device_detail', { p_device_id: id }),
    )) as unknown as GpsDeviceDetail,
  schedulerHealth: async () => {
    const rows = ((await sdkGuard(supabase.rpc('gps_scheduler_health'))) ??
      []) as unknown as GpsSchedulerHealth[]
    return rows[0] ?? null
  },
  tripShiftContext: async (departureId: string) =>
    ((await sdkGuard(supabase.rpc('gps_trip_shift_context', { p_departure_id: departureId }))) ??
      []) as unknown as GpsTripShiftContext[],
  tripShiftContexts: async (departureIds: string[]) =>
    ((await sdkGuard(
      supabase.rpc('gps_trip_shift_context_bulk', { p_departure_ids: departureIds }),
    )) ?? []) as unknown as GpsTripShiftExportContext[],
  tripRouteMetrics: async (departureIds: string[]) =>
    ((await sdkGuard(
      supabase.rpc('gps_trip_route_metrics_bulk', { p_departure_ids: departureIds }),
    )) ?? []) as unknown as GpsTripRouteMetric[],
  tripRouteDiagnostics: async (departureIds: string[]) =>
    ((await sdkGuard(
      supabase.rpc('gps_trip_route_diagnostics_bulk', { p_departure_ids: departureIds }),
    )) ?? []) as unknown as GpsTripRouteDiagnostic[],
  tripHistoryWindows: async (departureId: string) =>
    ((await sdkGuard(supabase.rpc('gps_trip_history_windows', { p_departure_id: departureId }))) ??
      []) as unknown as GpsHistoryWindowProgress[],
  tripWindowCoverageAudit: async (departureId: string) =>
    ((await sdkGuard(
      supabase.rpc('gps_trip_window_coverage_audit', { p_departure_id: departureId }),
    )) ?? []) as unknown as GpsTripWindowCoverageAudit[],
  tripZoneEvents: async (departureId: string) =>
    ((await sdkGuard(supabase.rpc('gps_trip_zone_events', { p_departure_id: departureId }))) ??
      []) as unknown as GpsTripZoneEvent[],
  tripInvestigations: async (departureId: string) =>
    ((await sdkGuard(
      supabase.rpc('gps_trip_investigations_list', { p_departure_id: departureId }),
    )) ?? []) as unknown as GpsTripInvestigation[],
  saveTripInvestigation: async (input: {
    id?: string
    departureId: string
    eventType: GpsTripInvestigation['event_type']
    eventAt: string
    note: string
    status: GpsTripInvestigation['status']
    assignedTo?: string
  }) =>
    (await sdkGuard(
      supabase.rpc('gps_trip_investigation_save', {
        p_id: input.id ?? null,
        p_departure_id: input.departureId,
        p_event_type: input.eventType,
        p_event_at: input.eventAt,
        p_note: input.note.trim(),
        p_status: input.status,
        p_assigned_to: input.assignedTo ?? null,
      }),
    )) as unknown as string,
  tripRouteEvents: async (departureIds: string[]) =>
    ((await sdkGuard(
      supabase.rpc('gps_trip_route_events_bulk', { p_departure_ids: departureIds, p_limit: 10000 }),
    )) ?? []) as unknown as GpsTripRouteEvent[],
  tripRouteEventsPage: async (departureId: string, eventType: '' | 'stop' | 'gap', page: number) =>
    ((await sdkGuard(
      supabase.rpc('gps_trip_route_events_page', {
        p_departure_id: departureId,
        p_event_type: eventType || null,
        p_limit: 20,
        p_offset: (page - 1) * 20,
      }),
    )) ?? []) as unknown as GpsTripRouteEventPage[],
  alertEscalationHistory: async (alertId: string) =>
    ((await sdkGuard(supabase.rpc('gps_alert_escalation_history', { p_alert_id: alertId }))) ??
      []) as unknown as GpsAlertEscalationHistory[],
  alertEscalationsBulk: async (alertIds: string[]) =>
    ((await sdkGuard(supabase.rpc('gps_alert_escalations_bulk', { p_alert_ids: alertIds }))) ??
      []) as unknown as GpsAlertEscalationHistory[],
  routeWindow: async (id: string, from: string, to: string) => {
    const pageSize = 5000,
      rows: GpsRoutePoint[] = []
    for (let offset = 0; offset < 100_000; offset += pageSize) {
      const page = ((await sdkGuard(
        supabase.rpc('gps_lvn_route_window', {
          p_device_id: id,
          p_from: from,
          p_to: to,
          p_limit: pageSize,
          p_offset: offset,
        }),
      )) ?? []) as unknown as GpsRoutePoint[]
      rows.push(...page)
      const total = Number(page[0]?.total_count ?? page.length)
      if (rows.length >= total || page.length < pageSize) return rows
    }
    throw new Error('GPS_ROUTE_PAGE_LIMIT_EXCEEDED')
  },
  route: async (id: string, day: string) => {
    const from = new Date(`${day}T00:00:00+03:00`),
      nextDay = new Date(from.getTime() + 86_400_000),
      to = new Date(Math.min(nextDay.getTime(), Date.now()))
    return gpsLvn.routeWindow(id, from.toISOString(), to.toISOString())
  },
  tripHistory: async (from: string, to: string) =>
    ((await sdkGuard(supabase.rpc('gps_lvn_trip_integrity', { p_from: from, p_to: to }))) ??
      []) as unknown as GpsTripHistory[],
  geofences: async (vehicleId: string) =>
    ((await sdkGuard(supabase.rpc('gps_lvn_geofences', { p_vehicle_id: vehicleId }))) ??
      []) as unknown as GpsGeofence[],
  assignGeofence: async (vehicleId: string, geofenceId: string) => {
    await sdkVoid(supabase.rpc('gps_assign_vehicle_geofence', {
        p_vehicle_id: vehicleId,
        p_geofence_id: geofenceId,
      }),
    )
  },
  unassignGeofence: async (vehicleId: string, geofenceId: string) => {
    await sdkVoid(supabase.rpc('gps_unassign_vehicle_geofence', {
        p_vehicle_id: vehicleId,
        p_geofence_id: geofenceId,
      }),
    )
  },
  candidates: async (search = '') =>
    ((await sdkGuard(
      supabase.rpc('gps_lvn_binding_candidates', { p_search: search.trim() || null }),
    )) ?? []) as unknown as GpsBindingCandidate[],
  bind: async (deviceId: string, vehicleId: string, notes?: string) => {
    await sdkVoid(supabase.rpc('gps_lvn_bind_vehicle', {
        p_device_id: deviceId,
        p_garage_vehicle_id: vehicleId,
        p_notes: notes?.trim() || null,
      }),
    )
  },
  unbind: async (deviceId: string) => {
    await sdkVoid(supabase.rpc('gps_lvn_unbind_vehicle', { p_device_id: deviceId }))
  },
  sync: async (action: 'test' | 'full' | 'incremental') => {
    const { data, error } = await supabase.functions.invoke<GpsSyncResult>('lvn-gps-sync', {
      body: { action },
    })
    if (error) throw await toLvnError(error)
    if (!data?.ok) throw new LvnSyncError((data as { error?: string } | null)?.error ?? 'LVN_SYNC_FAILED')
    return data
  },
  /**
   * سحب تاريخ يوم لجهاز واحد.
   *
   * `window` — 20261128000200: نافذة ساعات الشفت بتوقيت بغداد (HH:MM).
   * كان السحب بلا هذا المعامل يعطي اليوم كاملاً فقط، فيُقطع الشفت العابر
   * لمنتصف الليل نصفين ولا يمكن سحب شفت واحد بلا سحب اليوم كله.
   * `to <= from` تعني عبور منتصف الليل.
   */
  importDayHistory: async (
    deviceId: string,
    day: string,
    window?: { from: string; to: string } | null,
  ) => {
    const { data, error } = await supabase.functions.invoke<GpsSyncResult>('lvn-gps-sync', {
      body: window
        ? { action: 'history', deviceId, day, fromTime: window.from, toTime: window.to }
        : { action: 'history', deviceId, day },
    })
    if (error) throw await toLvnError(error)
    if (!data?.ok) throw new LvnSyncError((data as { error?: string } | null)?.error ?? 'LVN_HISTORY_SYNC_FAILED')
    return data
  },
  importDepartureHistory: async (departureId: string, windowIndex = 0) => {
    const { data, error } = await supabase.functions.invoke<GpsSyncResult>('lvn-gps-sync', {
      body: { action: 'history', departureId, windowIndex },
    })
    if (error) throw await toLvnError(error)
    if (!data?.ok) throw new LvnSyncError((data as { error?: string } | null)?.error ?? 'LVN_HISTORY_SYNC_FAILED')
    return data
  },
  /* ─── 20261128000200: نوافذ الشفتات وسحبها من المزوّد ─── */

  /** نوافذ الشفتات النشطة ليوم بغداد (من hr_shifts، مع دعم العبور والتداخل) */
  shiftWindows: async (day?: string) =>
    (await sdkGuard(supabase.rpc('gps_shift_windows', { p_day: day ?? null }))) as unknown as GpsShiftWindows,

  /** نافذة شفت واحد — بالاسم أو بالمعرّف */
  shiftWindow: async (opts: { shiftId?: string | null; shiftName?: string | null; day?: string }) =>
    (await sdkGuard(supabase.rpc('gps_shift_window', {
      p_shift_id: opts.shiftId ?? null,
      p_shift_name: opts.shiftName ?? null,
      p_day: opts.day ?? null,
    }))) as unknown as GpsShiftWindow,

  /**
   * حالة كل شفت في يوم: هل نقاطه في القاعدة (local) أم لم تُسحب (missing) أم
   * بُني ثم حُذفت نقاطه بعد ٤٨ ساعة (built_points_purged).
   * هذا ما يمنع «صفر كاذب»: شفت بلا نقاط ليس شفتاً فارغاً.
   */
  shiftPending: async (day?: string) =>
    (await sdkGuard(supabase.rpc('gps_shift_pending', { p_day: day ?? null }))) as unknown as GpsShiftPending,

  /** عدد أجهزة الأسطول وعدد دفعات السحب */
  historyTargets: async () =>
    ((await sdkGuard(supabase.rpc('lvn_history_targets', {}))) as unknown as Array<{
      total_devices: number; total_batches: number
    }>)[0] ?? { total_devices: 0, total_batches: 0 },

  /** جهاز واحد من دفعة — السحب يجري دفعةً دفعة لا مصفوفةً واحدة */
  historyTargetBatch: async (batch: number, size = 25) =>
    (await sdkGuard(supabase.rpc('lvn_history_target_batch', {
      p_batch: batch, p_size: size,
    }))) as unknown as LvnHistoryTarget[],

  /* ─── 00342: محرّك مسار الانطلاقية ─── */
  tripRouteSettings: async () =>
    (await sdkGuard(supabase.rpc('trip_route_settings_get'))) as unknown as TripRouteSettings,
  saveTripRouteSettings: async (patch: Partial<TripRouteSettings>) =>
    (await sdkGuard(supabase.rpc('trip_route_settings_save', { p: patch }))) as unknown as TripRouteSettings,
  tripRoute: async (departureId: string, maxPoints = 3000) =>
    (await sdkGuard(
      supabase.rpc('trip_route_get_v2', { p_departure: departureId, p_max_points: maxPoints }),
    )) as unknown as TripRouteDetail,
  /** 00343: قائمة مسارات الانطلاقيات مع الفلاتر والملخص والترقيم */
  tripRoutesList: async (filters: TripRoutesFilters, limit = 50, offset = 0) =>
    (await sdkGuard(
      supabase.rpc('trip_routes_list', { p_filters: filters, p_limit: limit, p_offset: offset }),
    )) as unknown as TripRoutesListResult,
  tripRoutesFilterOptions: async () =>
    (await sdkGuard(supabase.rpc('trip_routes_filter_options'))) as unknown as TripRoutesFilterOptions,
  /** «سحب الآن»: يقدّم الانطلاقية في الطابور ويسحبها فوراً من LVN */
  pullTripRouteNow: async (departureId: string) => {
    const { data, error } = await supabase.functions.invoke<TripRoutePullResult>('lvn-gps-sync', {
      body: { action: 'trip', departureId },
    })
    if (error) throw await toLvnError(error)
    if (!data?.ok) throw new LvnSyncError((data as { error?: string } | null)?.error ?? 'TRIP_ROUTE_PULL_FAILED')
    // 00347: دالة حافة قديمة (قبل 00342) تجهل action='trip' فتجري مزامنة عادية وترد ok بلا مسار — نكشف ذلك بدل «نجاح» كاذب
    if (data.action !== 'trip') throw new LvnSyncError('LVN_FUNCTION_OUTDATED')
    return data
  },
}

/**
 * 00210 — خطأ مزامنة LVN يحمل رمز الدالة الخادمية (مثل LVN_LOGIN_REJECTED) بدل
 * «Edge Function returned a non-2xx status code»: FunctionsHttpError يضع الاستجابة
 * غير المقروءة في error.context، ونقرأ منها { error: 'CODE' }.
 */
export class LvnSyncError extends Error {
  readonly code: string
  /** حالة HTTP إن وُجدت — تُميّز «جلسة ميتة» (401) عن «دور ناقص» (403). */
  readonly status?: number
  constructor(code: string, cause?: unknown, status?: number) {
    super(code)
    this.name = 'LvnSyncError'
    this.code = code
    this.status = status
    if (cause !== undefined) (this as { cause?: unknown }).cause = cause
  }
}
/**
 * 00377-I: تصنيف موحّد لأخطاء الدالة الخادمية.
 *
 * القياس (اختبار وحدة على هذا الملف) كشف ثلاث ثغرات:
 *  ① رد البوابة 401 (`UNAUTHORIZED_NO_AUTH_HEADER`) جسمُه `{code,message}` بلا
 *    `error` ⇒ كان يسقط إلى الرسالة العامة، فيظهر «Edge Function returned a
 *    non-2xx status code» بدل «انتهت الجلسة».
 *  ② الحالة (401/403) كانت تُفقد تماماً، فلا يمكن التمييز بين جلسة ميتة
 *    ودور ناقص — والاثنان يحتاجان معالجة مختلفة.
 *  ③ الخطأ الشبكي بلا حالة كان يظهر برسالته الإنجليزية الخام.
 */
const NETWORK_MESSAGE = /Failed to send a request|Failed to fetch|networkerror|load failed/i
async function toLvnError(error: unknown): Promise<LvnSyncError> {
  if (error instanceof LvnSyncError) return error
  const context = (error as { context?: Response }).context
  const status = typeof context?.status === 'number' ? context.status : undefined

  /**
   * 401 يعني دائماً جلسة غير صالحة — سواء ردّت البوابة (`UNAUTHORIZED_NO_AUTH_HEADER`،
   * `INVALID_JWT`) أو ردّت الدالة (`INVALID_CALLER`). الرموز الخام تختلف في اللفظ
   * وتتفق في المعنى والعلاج، فنوحّدها إلى رمز واحد له رسالة عربية واحدة.
   */
  if (status === 401) return new LvnSyncError('LVN_SESSION_INVALID', error, 401)

  if (context && typeof context.json === 'function') {
    try {
      const body = (await context.json()) as { error?: string; code?: string; message?: string }
      const code = body?.error ?? body?.code
      if (code) return new LvnSyncError(String(code), error, status)
      if (body?.message) return new LvnSyncError(String(body.message), error, status)
    } catch {
      /* الجسم ليس JSON — نكمل بالحالة أو الرسالة */
    }
  }

  // 401 بلا جسم مفهوم: جلسة غير صالحة من البوابة — رمز صريح لا رسالة إنجليزية خام
  if (status === 401) return new LvnSyncError('LVN_SESSION_INVALID', error, 401)
  if (status === 403) return new LvnSyncError('GPS_SYNC_FORBIDDEN', error, 403)

  const message = (error as { message?: string })?.message ?? ''
  if (NETWORK_MESSAGE.test(message)) return new LvnSyncError('LVN_NETWORK', error, status)
  return new LvnSyncError(message || 'LVN_SYNC_FAILED', error, status)
}

/* ─── 00342: أنواع مسار الانطلاقية ─── */
export interface TripRouteSettings {
  stop_speed_kmh: number
  stop_min_seconds: number
  gap_min_seconds: number
  max_speed_kmh: number
  jitter_meters: number
  live_pull_minutes: number
  final_after_minutes: number
  updated_at?: string | null
  updated_by_name?: string | null
}
export type TripRouteStatus = 'pending' | 'no_device' | 'partial' | 'complete' | 'empty' | 'failed'
export type TripRoutePointState = 'moving' | 'stopped' | 'gap'
export interface TripRoutePoint {
  seq: number
  leg_id: string | null
  t: string
  lat: number
  lng: number
  speed: number | null
  course: number | null
  address: string | null
  dist_m: number
  seconds: number
  state: TripRoutePointState
}
export interface TripRouteStop {
  id: number
  seq: number
  leg_id: string | null
  started_at: string
  ended_at: string
  duration_seconds: number
  lat: number
  lng: number
  address: string | null
  address_source: 'lvn' | 'osm' | 'zone' | null
  geofence_id: string | null
  geofence_name: string | null
}
export interface TripRouteGap {
  seq: number
  leg_id: string | null
  started_at: string
  ended_at: string
  seconds: number
  from_lat: number
  from_lng: number
  to_lat: number
  to_lng: number
}
export interface TripRouteLeg {
  leg_id: string
  sequence_no: number
  origin_type: string
  destination_type: string
  departed_at: string
  arrived_at: string | null
  points: number
  distance_m: number
  moving_seconds: number
  stopped_seconds: number
  max_speed_kmh: number
  avg_speed_kmh: number
  stops_count: number
  gaps_count: number
  first_fix: string | null
  last_fix: string | null
}
export interface TripRouteDetail {
  departure_id: string
  status: TripRouteStatus
  is_final: boolean
  device_id: string | null
  range_from: string | null
  range_to: string | null
  points_source: number
  points_kept: number
  points_rejected: number
  points_returned: number
  downsample_step: number
  distance_m: number
  moving_seconds: number
  stopped_seconds: number
  max_speed_kmh: number
  avg_speed_kmh: number
  stops_count: number
  gaps_count: number
  gap_seconds: number
  first_fix: string | null
  last_fix: string | null
  pulled_at: string | null
  next_pull_at: string | null
  pull_count: number
  error_code: string | null
  legs: TripRouteLeg[]
  stops: TripRouteStop[]
  gaps: TripRouteGap[]
  points: TripRoutePoint[]
  /** 00345: بيانات الانطلاقية للترويسة (trip_route_get_v2) */
  trip?: TripRouteTripInfo | null
}
export interface TripRouteTripInfo {
  departure_id: string
  vehicle_id: string
  vehicle_name: string
  db_number: string | null
  plate_number: string | null
  vehicle_category: string | null
  driver_name: string
  shift: string | null
  sector_id: number | null
  sector_name: string | null
  departed_at: string
  site_arrived_at: string | null
  site_departed_at: string | null
  returned_at: string | null
  departed_by_name: string | null
  returned_by_name: string | null
  notes: string | null
  device_name: string | null
  device_external_id: string | null
}
export interface TripRoutePullResult {
  ok: boolean
  action?: string
  departureId: string
  status: TripRouteStatus
  points: number
  final: boolean
  error?: string
}

/* ─── 00343: قائمة المسارات والفلاتر ─── */
export type TripRoutePlaceKind = 'zone' | 'landmark' | 'station' | 'circle'
export interface TripRoutePlace {
  kind: TripRoutePlaceKind
  id?: string
  lat?: number
  lng?: number
  radius_m?: number
  /** للعرض فقط */
  label?: string
}
export type TripRoutesOrder = 'departed_desc' | 'departed_asc' | 'distance_desc' | 'stops_desc' | 'duration_desc' | 'gaps_desc'
export interface TripRoutesFilters {
  date_from?: string
  date_to?: string
  sector_id?: number | null
  vehicle_id?: string | null
  driver?: string
  shift?: string
  trip?: 'open' | 'returned' | ''
  status?: TripRouteStatus | ''
  search?: string
  has_gaps?: boolean | null
  min_stops?: number | null
  min_km?: number | null
  from_place?: TripRoutePlace | null
  to_place?: TripRoutePlace | null
  via_place?: TripRoutePlace | null
  /** 00378: مرّت بمقطع إلى هذا النوع من الوجهات */
  leg_type?: 'work_site' | 'transfer_station' | 'maintenance' | 'garage' | ''
  /** 00378: أدنى عدد مقاطع بعد موقع العمل */
  min_legs?: number | null
  /** 00378: حالة آخر مقطع — بلا مقاطع / وصلت / في الطريق */
  leg_state?: 'none' | 'arrived' | 'en_route' | ''
  order?: TripRoutesOrder
}
export interface TripRoutesRow {
  departure_id: string
  vehicle_id: string
  vehicle_name: string
  db_number: string | null
  plate_number: string | null
  vehicle_category: string | null
  driver_name: string
  shift: string | null
  sector_id: number | null
  sector_name: string | null
  departed_at: string
  returned_at: string | null
  site_arrived_at: string | null
  site_departed_at: string | null
  status: TripRouteStatus
  is_final: boolean
  distance_m: number
  moving_seconds: number
  stopped_seconds: number
  max_speed_kmh: number
  avg_speed_kmh: number
  stops_count: number
  gaps_count: number
  gap_seconds: number
  points_kept: number
  points_rejected: number
  first_fix: string | null
  last_fix: string | null
  pulled_at: string | null
  next_pull_at: string | null
  error_code: string | null
  device_id: string | null
  legs_count: number
  last_destination: string | null
  last_leg_arrived: boolean | null
  trip_seconds: number
  from_lat: number | null
  from_lng: number | null
  from_address: string | null
  to_lat: number | null
  to_lng: number | null
  to_address: string | null
}
export interface TripRoutesSummary {
  total: number
  distance_m: number
  stops: number
  gaps: number
  open: number
  complete: number
  partial: number
  no_device: number
  pending: number
  empty: number
  moving_seconds: number
  stopped_seconds: number
  max_speed_kmh: number
}
export interface TripRoutesListResult {
  total: number
  limit: number
  offset: number
  summary: TripRoutesSummary
  rows: TripRoutesRow[]
}
export interface TripRoutesFilterOptions {
  sectors: { id: number; name: string }[]
  vehicles: { id: string; name: string; db_number: string | null; plate_number: string | null; sector_id: number | null; has_gps: boolean }[]
  zones: { id: string; name: string; source: string; color: string }[]
  landmarks: { id: string; name: string; category: string; lat: number; lng: number; color: string }[]
  stations: { id: string; name: string; geofence_id: string }[]
  shifts: string[]
}
