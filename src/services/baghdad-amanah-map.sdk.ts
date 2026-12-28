/**
 * قراءة التخطيط الجغرافي لبوابة أمانة بغداد فقط.
 * كل النداءات إلى RPC ضيقة تتحقق من الدور وتُصفّي الأماكن الموقوفة في PostgreSQL.
 * لا تُستخدم خدمات map-planning العامة ولا توجد دوال كتابة في هذا الملف.
 */
import { supabase } from './client'

export type BaghdadAmanahPlaceKind = 'street' | 'alley'
export type BaghdadAmanahVisitStatus = 'confirmed' | 'uncertain'

export interface BaghdadAmanahZone {
  id: string
  code: string
  name: string
  streets_count: number
  alleys_count: number
}

export interface BaghdadAmanahPlace {
  place_kind: BaghdadAmanahPlaceKind
  place_id: string
  place_code: string
  place_name: string | null
  /** [latitude, longitude] */
  path: [number, number][]
  length_m: number
  width_m: number | null
  street_kind: 'primary' | 'secondary' | 'tertiary' | 'local' | null
  mahalla_code: string | null
  mahalla_name: string | null
}

export interface BaghdadAmanahVisit {
  visit_id: string
  placeday: string
  place_kind: BaghdadAmanahPlaceKind
  place_code: string
  place_name: string | null
  entered_at: string
  exited_at: string | null
  dwell_seconds: number | null
  status: BaghdadAmanahVisitStatus
  db_number: string | null
  vehicle_name: string | null
  driver_name: string | null
}

export interface BaghdadAmanahCoverageRow {
  place_kind: BaghdadAmanahPlaceKind
  place_id: string
  place_code: string
  place_name: string | null
  mahalla_code: string | null
  width_m: number | null
  length_m: number
  visited: boolean
  confirmed: boolean
  uncertain_visits: number
  visits_count: number
  first_entered_at: string | null
  last_exited_at: string | null
  total_dwell_seconds: number
  vehicles_count: number
  max_depth_m: number | null
  street_kind: string | null
  days_visited: number
}

export interface BaghdadAmanahCoverageRollup {
  places_total: number
  places_visited: number
  places_confirmed: number
  places_uncertain: number
  places_not_entered: number
  visits_total: number
  visits_confirmed: number
  visits_uncertain: number
  coverage_pct: number
  confirmed_pct: number
  uncertain_pct: number
  vehicles_active: number
  total_dwell_seconds: number
}

export interface BaghdadAmanahClosedAlley {
  place_id: string
  place_code: string
  place_name: string | null
  mahalla_id: string
  mahalla_code: string | null
  mahalla_number: string | null
  mahalla_name: string | null
  out_of_scope_reason: string | null
  out_of_scope_at: string | null
}

export interface BaghdadAmanahApprovedAlleyRow {
  placeday: string
  zone_code: string
  zone_name: string
  db_number: string | null
  vehicle_name: string | null
  driver_name: string | null
  vehicle_category: string | null
  vehicle_category_label: string | null
  mahalla_code: string | null
  mahalla_number: string | null
  mahalla_name: string | null
  alley_names: string | null
  alley_numbers: string | null
  alleys_count: number
  visits_count: number
  total_dwell_seconds: number
  first_entered_at: string | null
  last_exited_at: string | null
}

async function rows<T>(
  operation: PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<T[]> {
  const { data, error } = await operation
  if (error) throw new Error(error.message)
  return (data ?? []) as T[]
}

export const baghdadAmanahMapSdk = {
  async zones(): Promise<BaghdadAmanahZone[]> {
    return rows(supabase.rpc('baghdad_amanah_map_zones'))
  },

  async places(zoneId: string, kind?: BaghdadAmanahPlaceKind): Promise<BaghdadAmanahPlace[]> {
    return rows(
      supabase.rpc('baghdad_amanah_map_places', {
        p_zone: zoneId,
        p_kind: kind ?? null,
      }),
    )
  },

  async visits(input: {
    zoneId: string
    day: string
    kind?: BaghdadAmanahPlaceKind
    status?: BaghdadAmanahVisitStatus
  }): Promise<BaghdadAmanahVisit[]> {
    return rows(
      supabase.rpc('baghdad_amanah_visits', {
        p_zone: input.zoneId,
        p_day: input.day,
        p_kind: input.kind ?? null,
        p_status: input.status ?? null,
      }),
    )
  },

  async coverage(input: {
    zoneId: string
    from: string
    to: string
    kind?: BaghdadAmanahPlaceKind
  }): Promise<BaghdadAmanahCoverageRow[]> {
    return rows(
      supabase.rpc('baghdad_amanah_coverage_by_place', {
        p_zone: input.zoneId,
        p_from: input.from,
        p_to: input.to,
        p_kind: input.kind ?? null,
      }),
    )
  },

  async coverageRollup(input: {
    zoneId: string
    from: string
    to: string
    kind?: BaghdadAmanahPlaceKind
  }): Promise<BaghdadAmanahCoverageRollup | null> {
    const result = await rows<BaghdadAmanahCoverageRollup>(
      supabase.rpc('baghdad_amanah_coverage_rollup', {
        p_zone: input.zoneId,
        p_from: input.from,
        p_to: input.to,
        p_kind: input.kind ?? null,
      }),
    )
    return result[0] ?? null
  },

  async closedAlleys(zoneId: string): Promise<BaghdadAmanahClosedAlley[]> {
    return rows(
      supabase.rpc('baghdad_amanah_closed_alleys', {
        p_zone: zoneId,
      }),
    )
  },

  async approvedAlleyReport(input: {
    zoneId: string
    from: string
    to: string
    mahalla?: string | null
  }): Promise<BaghdadAmanahApprovedAlleyRow[]> {
    return rows(
      supabase.rpc('baghdad_amanah_approved_alley_report', {
        p_zone: input.zoneId,
        p_from: input.from,
        p_to: input.to,
        p_mahalla: input.mahalla ?? null,
      }),
    )
  },
}
