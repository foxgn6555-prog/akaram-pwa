import { describe, expect, it } from 'vitest'
import {
  effectivePlanOutcome,
  filterPlanItems,
  filterPlanItemsByZone,
  groupPlanItemsByZone,
  planDetailZoneKey,
  planOutcomePresentation,
  summarizePlanItems,
  type PlanDetailFilterableItem,
} from '@features/map-planning/plan-detail'

const items: PlanDetailFilterableItem[] = [
  {
    outcome: 'confirmed',
    placeKind: 'alley',
    placeCode: 'ALY-01',
    placeName: 'زقاق النخيل',
    zoneCode: 'ARK-01',
    zoneName: 'الكرادة',
    mahallaCode: 'M-01',
  },
  {
    outcome: 'uncertain',
    placeKind: 'street',
    placeCode: 'STR-02',
    placeName: 'شارع الجامعة',
    zoneCode: 'ARK-01',
    zoneName: 'الكرادة',
    mahallaCode: null,
  },
  {
    outcome: 'not_visited',
    placeKind: 'alley',
    placeCode: 'ALY-03',
    placeName: 'زقاق السوق',
    zoneCode: 'ARK-02',
    zoneName: 'الجادرية',
    mahallaCode: 'M-02',
  },
  {
    outcome: 'unknown',
    placeKind: 'street',
    placeCode: 'STR-04',
    placeName: null,
    zoneCode: 'ARK-02',
    zoneName: 'الجادرية',
    mahallaCode: null,
  },
]

describe('map plan daily detail presentation', () => {
  it('uses distinct green, amber, red and neutral visual states', () => {
    expect(planOutcomePresentation('confirmed', 'complete').rowClass).toContain('emerald')
    expect(planOutcomePresentation('uncertain', 'complete').rowClass).toContain('amber')
    expect(planOutcomePresentation('not_visited', 'complete').rowClass).toContain('rose')
    expect(planOutcomePresentation('unknown', 'incomplete').rowClass).toContain('slate')
  })

  it('never displays an incomplete result as a missed place', () => {
    expect(effectivePlanOutcome('not_visited', 'incomplete')).toBe('unknown')
    expect(planOutcomePresentation('not_visited', 'incomplete').rowClass).toContain('slate')
    expect(summarizePlanItems(items, 'incomplete')).toEqual({
      total: 4,
      confirmed: 0,
      uncertain: 0,
      notVisited: 0,
      unknown: 4,
      visited: 0,
    })
    expect(
      filterPlanItems(items, {
        resultState: 'incomplete',
        outcome: 'not_visited',
        placeKind: 'all',
        search: '',
      }),
    ).toEqual([])
  })

  it('counts confirmed, uncertain and missed places separately for complete days', () => {
    expect(summarizePlanItems(items, 'complete')).toEqual({
      total: 4,
      confirmed: 1,
      uncertain: 1,
      notVisited: 1,
      unknown: 1,
      visited: 2,
    })
  })

  it('filters by alley or street, visit state, and Arabic place/mahalla search', () => {
    expect(
      filterPlanItems(items, {
        resultState: 'complete',
        outcome: 'visited',
        placeKind: 'all',
        search: '',
      }).map((item) => item.placeCode),
    ).toEqual(['ALY-01', 'STR-02'])

    expect(
      filterPlanItems(items, {
        resultState: 'complete',
        outcome: 'all',
        placeKind: 'alley',
        search: 'السوق',
      }).map((item) => item.placeCode),
    ).toEqual(['ALY-03'])

    expect(
      filterPlanItems(items, {
        resultState: 'complete',
        outcome: 'not_visited',
        placeKind: 'alley',
        search: 'M-02',
      }).map((item) => item.placeCode),
    ).toEqual(['ALY-03'])
  })

  it('groups daily details by zone and scopes the zone filter without changing all-zone results', () => {
    const groups = groupPlanItemsByZone(items)
    expect(
      groups.map(({ zoneCode, zoneName, items: zoneItems }) => [
        zoneCode,
        zoneName,
        zoneItems.length,
      ]),
    ).toEqual([
      ['ARK-01', 'الكرادة', 2],
      ['ARK-02', 'الجادرية', 2],
    ])

    const firstItem = items[0]
    if (!firstItem) throw new Error('Expected a fixture detail item')
    const selectedZone = planDetailZoneKey(firstItem)
    expect(filterPlanItemsByZone(items, selectedZone).map((item) => item.placeCode)).toEqual([
      'ALY-01',
      'STR-02',
    ])
    expect(filterPlanItemsByZone(items, 'all')).toEqual(items)
  })
})
