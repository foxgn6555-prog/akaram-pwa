/**
 * خطط الشركة على الخريطة — طبقة مستقلة عن SDK ومحرك الزيارات.
 * كل نتيجة يومية تُقرأ من map_plan_daily_results/items ولا تُعاد من map_visits.
 */
import { sdkGuard, sdkVoid, supabase } from './client'

export type MapPlanAssigneeType = 'vehicle' | 'employee_driver' | 'external_driver'
export type MapPlanDailyState = 'complete' | 'incomplete'
export type MapPlanItemOutcome = 'confirmed' | 'uncertain' | 'not_visited' | 'unknown'

export interface MapPlanItemInput {
  zone_id: string
  place_kind: 'street' | 'alley'
  place_id: string
}

export interface MapPlanTemplateItem extends MapPlanItemInput {
  zone_code: string
  zone_name: string
  place_code: string
  place_name: string | null
  mahalla_id: string | null
  mahalla_code: string | null
  street_kind: string | null
}

export interface MapPlanTemplate {
  templateId: string
  name: string
  description: string | null
  currentVersion: number
  versionId: string
  planCount: number
  itemCount: number
  zoneCount: number
  updatedAt: string
}

export interface MapPlanTemplatePlanInput {
  name: string
  items: MapPlanItemInput[]
}

export interface MapPlanTemplatePlan {
  planId: string
  name: string
  planOrder: number
  items: MapPlanTemplateItem[]
  itemCount: number
  zoneCount: number
}

export interface MapPlanTemplateDraft {
  templateId: string
  name: string
  description: string | null
  versionId: string
  versionNo: number
  plans: MapPlanTemplatePlan[]
  itemCount: number
}

export interface MapPlanVersionSaveResult {
  templateId: string
  versionId: string
  versionNo: number
}

export interface MapPlanAssignment {
  assignmentId: string
  versionId: string
  planId: string
  planName: string
  templateId: string
  templateName: string
  versionNo: number
  startsOn: string
  endsOn: string
  assigneeType: MapPlanAssigneeType
  assigneeId: string
  assigneeName: string
  assigneeNumber: string | null
  vehicleId: string | null
  vehicleName: string | null
  vehicleDb: string | null
  driverEmployeeId: string | null
  driverExternalId: string | null
  status: 'active' | 'cancelled'
  cancelledOn: string | null
  cancelReason: string | null
  createdAt: string
  itemCount: number
}

export interface MapPlanDailyResult {
  resultId: string
  targetDay: string
  state: MapPlanDailyState
  incompleteReason: string | null
  plannedItems: number
  confirmedItems: number | null
  uncertainItems: number | null
  missedItems: number | null
  visitedItems: number | null
  compliancePct: number | null
  anyVisitPct: number | null
  evaluatedAt: string
  assigneeNameSnapshot: string
  vehicleNameSnapshot: string | null
  vehicleDbSnapshot: string | null
  driverNamesSnapshot: string[]
}

export interface MapPlanUnplannedPlace {
  zoneId: string
  zoneCode: string
  zoneName: string
  placeKind: 'street' | 'alley'
  placeId: string
  placeCode: string
  placeName: string | null
  mahallaCode: string | null
  streetKind: string | null
}

export interface MapPlanDailyItem {
  itemId: string
  itemOrder: number
  zoneCode: string
  zoneName: string
  placeKind: 'street' | 'alley'
  placeCode: string
  placeName: string | null
  mahallaCode: string | null
  streetKind: string | null
  outcome: MapPlanItemOutcome
  visitsCount: number | null
  confirmedVisits: number | null
  uncertainVisits: number | null
  vehiclesCount: number | null
  firstVisitAt: string | null
  lastVisitAt: string | null
  dwellSeconds: number | null
  exceptionReason: string | null
}

type Row = Record<string, unknown>

function nullableString(value: unknown): string | null {
  return value == null ? null : String(value)
}

function mapTemplate(row: Row): MapPlanTemplate {
  return {
    templateId: String(row.template_id),
    name: String(row.name ?? ''),
    description: nullableString(row.description),
    currentVersion: Number(row.current_version ?? 0),
    versionId: String(row.version_id),
    planCount: Number(row.plan_count ?? 0),
    itemCount: Number(row.item_count ?? 0),
    zoneCount: Number(row.zone_count ?? 0),
    updatedAt: String(row.updated_at ?? ''),
  }
}

function mapTemplateItem(row: Row): MapPlanTemplateItem {
  return {
    zone_id: String(row.zone_id),
    zone_code: String(row.zone_code ?? ''),
    zone_name: String(row.zone_name ?? ''),
    place_kind: String(row.place_kind) as MapPlanTemplateItem['place_kind'],
    place_id: String(row.place_id),
    place_code: String(row.place_code ?? ''),
    place_name: nullableString(row.place_name),
    mahalla_id: nullableString(row.mahalla_id),
    mahalla_code: nullableString(row.mahalla_code),
    street_kind: nullableString(row.street_kind),
  }
}

function mapAssignment(row: Row): MapPlanAssignment {
  return {
    assignmentId: String(row.assignment_id),
    versionId: String(row.version_id),
    planId: String(row.plan_id ?? ''),
    planName: String(row.plan_name ?? ''),
    templateId: String(row.template_id),
    templateName: String(row.template_name ?? ''),
    versionNo: Number(row.version_no ?? 0),
    startsOn: String(row.starts_on),
    endsOn: String(row.ends_on),
    assigneeType: String(row.assignee_type) as MapPlanAssigneeType,
    assigneeId: String(row.assignee_id),
    assigneeName: String(row.assignee_name ?? ''),
    assigneeNumber: nullableString(row.assignee_number),
    vehicleId: nullableString(row.vehicle_id),
    vehicleName: nullableString(row.vehicle_name),
    vehicleDb: nullableString(row.vehicle_db),
    driverEmployeeId: nullableString(row.driver_employee_id),
    driverExternalId: nullableString(row.driver_external_id),
    status: String(row.status) as MapPlanAssignment['status'],
    cancelledOn: nullableString(row.cancelled_on),
    cancelReason: nullableString(row.cancel_reason),
    createdAt: String(row.created_at),
    itemCount: Number(row.item_count ?? 0),
  }
}

function mapDailyResult(row: Row): MapPlanDailyResult {
  const drivers = Array.isArray(row.driver_names_snapshot) ? row.driver_names_snapshot : []
  return {
    resultId: String(row.result_id),
    targetDay: String(row.target_day),
    state: String(row.state) as MapPlanDailyState,
    incompleteReason: nullableString(row.incomplete_reason),
    plannedItems: Number(row.planned_items ?? 0),
    confirmedItems: row.confirmed_items == null ? null : Number(row.confirmed_items),
    uncertainItems: row.uncertain_items == null ? null : Number(row.uncertain_items),
    missedItems: row.missed_items == null ? null : Number(row.missed_items),
    visitedItems: row.visited_items == null ? null : Number(row.visited_items),
    compliancePct: row.compliance_pct == null ? null : Number(row.compliance_pct),
    anyVisitPct: row.any_visit_pct == null ? null : Number(row.any_visit_pct),
    evaluatedAt: String(row.evaluated_at ?? ''),
    assigneeNameSnapshot: String(row.assignee_name_snapshot ?? ''),
    vehicleNameSnapshot: nullableString(row.vehicle_name_snapshot),
    vehicleDbSnapshot: nullableString(row.vehicle_db_snapshot),
    driverNamesSnapshot: drivers.map(String),
  }
}

function mapDailyItem(row: Row): MapPlanDailyItem {
  return {
    itemId: String(row.item_id),
    itemOrder: Number(row.item_order ?? 0),
    zoneCode: String(row.zone_code ?? ''),
    zoneName: String(row.zone_name ?? ''),
    placeKind: String(row.place_kind) as MapPlanDailyItem['placeKind'],
    placeCode: String(row.place_code ?? ''),
    placeName: nullableString(row.place_name),
    mahallaCode: nullableString(row.mahalla_code),
    streetKind: nullableString(row.street_kind),
    outcome: String(row.outcome) as MapPlanItemOutcome,
    visitsCount: row.visits_count == null ? null : Number(row.visits_count),
    confirmedVisits: row.confirmed_visits == null ? null : Number(row.confirmed_visits),
    uncertainVisits: row.uncertain_visits == null ? null : Number(row.uncertain_visits),
    vehiclesCount: row.vehicles_count == null ? null : Number(row.vehicles_count),
    firstVisitAt: nullableString(row.first_visit_at),
    lastVisitAt: nullableString(row.last_visit_at),
    dwellSeconds: row.dwell_seconds == null ? null : Number(row.dwell_seconds),
    exceptionReason: nullableString(row.exception_reason),
  }
}

function mapTemplatePlan(value: unknown): MapPlanTemplatePlan {
  const row = (value && typeof value === 'object' ? value : {}) as Row
  const items = Array.isArray(row.items) ? row.items.map(mapTemplateItem) : []
  return {
    planId: String(row.plan_id ?? ''),
    name: String(row.name ?? ''),
    planOrder: Number(row.plan_order ?? 0),
    items,
    itemCount: Number(row.item_count ?? items.length),
    zoneCount: Number(row.zone_count ?? new Set(items.map((item) => item.zone_id)).size),
  }
}

function mapUnplannedPlace(row: Row): MapPlanUnplannedPlace {
  return {
    zoneId: String(row.zone_id),
    zoneCode: String(row.zone_code ?? ''),
    zoneName: String(row.zone_name ?? ''),
    placeKind: String(row.place_kind) as MapPlanUnplannedPlace['placeKind'],
    placeId: String(row.place_id),
    placeCode: String(row.place_code ?? ''),
    placeName: nullableString(row.place_name),
    mahallaCode: nullableString(row.mahalla_code),
    streetKind: nullableString(row.street_kind),
  }
}

export const mapPlansSdk = {
  async templates(): Promise<MapPlanTemplate[]> {
    const rows = (await sdkGuard(
      supabase.rpc('map_plan_templates_list_v2' as never, {} as never),
    )) as unknown as Row[] | null
    return (rows ?? []).map(mapTemplate)
  },

  async template(templateId: string): Promise<MapPlanTemplateDraft | null> {
    const rows = (await sdkGuard(
      supabase.rpc('map_plan_template_get_v2' as never, { p_template_id: templateId } as never),
    )) as unknown as Row[] | null
    const row = rows?.[0]
    if (!row) return null
    const plans = Array.isArray(row.plans) ? row.plans.map(mapTemplatePlan) : []
    return {
      templateId: String(row.template_id),
      name: String(row.name ?? ''),
      description: nullableString(row.description),
      versionId: String(row.version_id),
      versionNo: Number(row.version_no ?? 0),
      plans,
      itemCount: Number(row.item_count ?? plans.reduce((sum, plan) => sum + plan.itemCount, 0)),
    }
  },

  async createTemplate(input: {
    name: string
    description: string
    plans: MapPlanTemplatePlanInput[]
  }): Promise<MapPlanVersionSaveResult> {
    const rows = (await sdkGuard(
      supabase.rpc(
        'map_plan_template_create' as never,
        {
          p_name: input.name,
          p_description: input.description || null,
          p_items: input.plans,
        } as never,
      ),
    )) as unknown as Row[] | null
    const row = rows?.[0]
    if (!row) throw new Error('MAP_PLAN_SAVE_EMPTY')
    return {
      templateId: String(row.template_id),
      versionId: String(row.version_id),
      versionNo: Number(row.version_no ?? 0),
    }
  },

  async updateTemplate(input: {
    templateId: string
    name: string
    description: string
    plans: MapPlanTemplatePlanInput[]
  }): Promise<MapPlanVersionSaveResult> {
    const rows = (await sdkGuard(
      supabase.rpc(
        'map_plan_template_update' as never,
        {
          p_template_id: input.templateId,
          p_name: input.name,
          p_description: input.description || null,
          p_items: input.plans,
        } as never,
      ),
    )) as unknown as Row[] | null
    const row = rows?.[0]
    if (!row) throw new Error('MAP_PLAN_SAVE_EMPTY')
    return {
      templateId: String(row.template_id),
      versionId: String(row.version_id),
      versionNo: Number(row.version_no ?? 0),
    }
  },

  archiveTemplate(templateId: string): Promise<void> {
    return sdkVoid(
      supabase.rpc('map_plan_template_archive' as never, { p_template_id: templateId } as never),
    )
  },

  async assignments(): Promise<MapPlanAssignment[]> {
    const rows = (await sdkGuard(
      supabase.rpc('map_plan_assignments_list_v2' as never, {} as never),
    )) as unknown as Row[] | null
    return (rows ?? []).map(mapAssignment)
  },

  async createAssignment(input: {
    planId: string
    assigneeType: MapPlanAssigneeType
    assigneeId: string
    startsOn: string
    endsOn: string
  }): Promise<string> {
    return (await sdkGuard(
      supabase.rpc(
        'map_plan_assignment_create' as never,
        {
          // اسم وسيط RPC قديم؛ في عقد تعدد الخطط يحمل معرّف الخطة لا version_id.
          p_version_id: input.planId,
          p_assignee_type: input.assigneeType,
          p_assignee_id: input.assigneeId,
          p_starts_on: input.startsOn,
          p_ends_on: input.endsOn,
        } as never,
      ),
    )) as unknown as string
  },

  cancelAssignment(assignmentId: string, reason: string): Promise<void> {
    return sdkVoid(
      supabase.rpc(
        'map_plan_assignment_cancel' as never,
        {
          p_assignment_id: assignmentId,
          p_reason: reason,
        } as never,
      ),
    )
  },

  async evaluateDay(assignmentId: string, day: string): Promise<string> {
    return (await sdkGuard(
      supabase.rpc(
        'map_plan_day_evaluate' as never,
        {
          p_assignment_id: assignmentId,
          p_day: day,
        } as never,
      ),
    )) as unknown as string
  },

  async unplannedPlaces(
    assignmentId: string,
    from: string,
    to: string,
  ): Promise<MapPlanUnplannedPlace[]> {
    const rows = (await sdkGuard(
      supabase.rpc(
        'map_plan_unplanned_places_get' as never,
        { p_assignment_id: assignmentId, p_from: from, p_to: to } as never,
      ),
    )) as unknown as Row[] | null
    return (rows ?? []).map(mapUnplannedPlace)
  },

  async dailyResults(
    assignmentId: string,
    from: string,
    to: string,
  ): Promise<MapPlanDailyResult[]> {
    const rows = (await sdkGuard(
      supabase.rpc(
        'map_plan_daily_results_list' as never,
        {
          p_assignment_id: assignmentId,
          p_from: from,
          p_to: to,
        } as never,
      ),
    )) as unknown as Row[] | null
    return (rows ?? []).map(mapDailyResult)
  },

  async dailyItems(resultId: string): Promise<MapPlanDailyItem[]> {
    const rows = (await sdkGuard(
      supabase.rpc('map_plan_daily_items_get' as never, { p_result_id: resultId } as never),
    )) as unknown as Row[] | null
    return (rows ?? []).map(mapDailyItem)
  },

  setException(itemId: string, reason: string): Promise<void> {
    return sdkVoid(
      supabase.rpc(
        'map_plan_day_exception_set' as never,
        {
          p_item_id: itemId,
          p_reason: reason,
        } as never,
      ),
    )
  },
}
