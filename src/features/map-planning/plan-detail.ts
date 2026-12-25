import type { MapPlanItemOutcome } from '@sdk/map-plans.sdk'

export type PlanDailyResultState = 'complete' | 'incomplete'
export type PlanDetailOutcomeFilter = 'all' | 'visited' | MapPlanItemOutcome
export type PlanDetailPlaceKind = 'all' | 'street' | 'alley'

export interface PlanDetailFilterableItem {
  outcome: MapPlanItemOutcome
  placeKind: 'street' | 'alley'
  placeCode: string
  placeName: string | null
  zoneCode: string
  zoneName: string
  mahallaCode: string | null
}

export interface PlanItemOutcomeCounts {
  total: number
  confirmed: number
  uncertain: number
  notVisited: number
  unknown: number
  visited: number
}

export interface PlanDetailZoneGroup<T extends PlanDetailFilterableItem> {
  key: string
  zoneCode: string
  zoneName: string
  items: T[]
}

export function planDetailZoneKey(item: Pick<PlanDetailFilterableItem, 'zoneCode' | 'zoneName'>) {
  return `${item.zoneCode}\u0000${item.zoneName}`
}

export function groupPlanItemsByZone<T extends PlanDetailFilterableItem>(
  items: readonly T[],
): PlanDetailZoneGroup<T>[] {
  const groups = new Map<string, PlanDetailZoneGroup<T>>()
  for (const item of items) {
    const key = planDetailZoneKey(item)
    const group = groups.get(key) ?? {
      key,
      zoneCode: item.zoneCode,
      zoneName: item.zoneName,
      items: [],
    }
    group.items.push(item)
    groups.set(key, group)
  }
  return [...groups.values()].sort((a, b) => a.zoneCode.localeCompare(b.zoneCode, 'ar'))
}

export function filterPlanItemsByZone<T extends PlanDetailFilterableItem>(
  items: readonly T[],
  zoneKey: string,
): T[] {
  return zoneKey === 'all'
    ? [...items]
    : items.filter((item) => planDetailZoneKey(item) === zoneKey)
}

export const PLAN_OUTCOME_PRESENTATION: Readonly<
  Record<
    MapPlanItemOutcome,
    { label: string; rowClass: string; rowMarkerClass: string; badgeClass: string }
  >
> = {
  confirmed: {
    label: 'زيارة مؤكدة',
    rowClass: 'bg-emerald-50/80',
    rowMarkerClass: 'border-r-4 border-r-emerald-500',
    badgeClass: 'bg-emerald-100 text-emerald-800 ring-emerald-200',
  },
  uncertain: {
    label: 'زيارة غير مؤكدة',
    rowClass: 'bg-amber-50/80',
    rowMarkerClass: 'border-r-4 border-r-amber-500',
    badgeClass: 'bg-amber-100 text-amber-800 ring-amber-200',
  },
  not_visited: {
    label: 'لم تُزر',
    rowClass: 'bg-rose-50/80',
    rowMarkerClass: 'border-r-4 border-r-rose-500',
    badgeClass: 'bg-rose-100 text-rose-800 ring-rose-200',
  },
  unknown: {
    label: 'غير معلوم — اليوم غير مكتمل',
    rowClass: 'bg-slate-50',
    rowMarkerClass: 'border-r-4 border-r-slate-300',
    badgeClass: 'bg-slate-100 text-slate-700 ring-slate-200',
  },
}

/** Never present a missed place when the day itself is incomplete. */
export function effectivePlanOutcome(
  outcome: MapPlanItemOutcome,
  resultState: PlanDailyResultState,
): MapPlanItemOutcome {
  return resultState === 'complete' ? outcome : 'unknown'
}

export function planOutcomePresentation(
  outcome: MapPlanItemOutcome,
  resultState: PlanDailyResultState,
) {
  return PLAN_OUTCOME_PRESENTATION[effectivePlanOutcome(outcome, resultState)]
}

export function summarizePlanItems(
  items: readonly Pick<PlanDetailFilterableItem, 'outcome'>[],
  resultState: PlanDailyResultState,
): PlanItemOutcomeCounts {
  const counts: PlanItemOutcomeCounts = {
    total: items.length,
    confirmed: 0,
    uncertain: 0,
    notVisited: 0,
    unknown: 0,
    visited: 0,
  }

  for (const item of items) {
    const outcome = effectivePlanOutcome(item.outcome, resultState)
    if (outcome === 'confirmed') counts.confirmed += 1
    else if (outcome === 'uncertain') counts.uncertain += 1
    else if (outcome === 'not_visited') counts.notVisited += 1
    else counts.unknown += 1
  }

  counts.visited = counts.confirmed + counts.uncertain
  return counts
}

export function filterPlanItems<T extends PlanDetailFilterableItem>(
  items: readonly T[],
  options: {
    resultState: PlanDailyResultState
    outcome: PlanDetailOutcomeFilter
    placeKind: PlanDetailPlaceKind
    search: string
  },
): T[] {
  const query = options.search.trim().toLocaleLowerCase('ar')
  return items.filter((item) => {
    if (options.placeKind !== 'all' && item.placeKind !== options.placeKind) return false

    const outcome = effectivePlanOutcome(item.outcome, options.resultState)
    if (options.outcome === 'visited' && outcome !== 'confirmed' && outcome !== 'uncertain')
      return false
    if (options.outcome !== 'all' && options.outcome !== 'visited' && outcome !== options.outcome)
      return false

    if (!query) return true
    const searchable = `${item.zoneCode} ${item.zoneName} ${item.placeCode} ${item.placeName ?? ''} ${item.mahallaCode ?? ''}`
    return searchable.toLocaleLowerCase('ar').includes(query)
  })
}
