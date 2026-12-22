import { describe, expect, it } from 'vitest'
import {
  listPlanDays,
  summarizePlanPeriod,
  type PlanDayMetricRow,
} from '@features/map-planning/plan-metrics'

const day = (overrides: Partial<PlanDayMetricRow> = {}): PlanDayMetricRow => ({
  state: 'complete',
  plannedItems: 1,
  confirmedItems: 1,
  uncertainItems: 0,
  missedItems: 0,
  visitedItems: 1,
  compliancePct: 100,
  anyVisitPct: 100,
  ...overrides,
})

describe('map plan period metrics', () => {
  it('separates weighted compliance from the average of complete days', () => {
    const summary = summarizePlanPeriod(
      [
        day({
          plannedItems: 10,
          confirmedItems: 10,
          uncertainItems: 0,
          missedItems: 0,
          visitedItems: 10,
          compliancePct: 100,
        }),
        day({
          plannedItems: 100,
          confirmedItems: 0,
          uncertainItems: 20,
          missedItems: 80,
          visitedItems: 20,
          compliancePct: 0,
          anyVisitPct: 20,
        }),
        day({
          state: 'incomplete',
          plannedItems: 100,
          confirmedItems: null,
          uncertainItems: null,
          missedItems: null,
          visitedItems: null,
          compliancePct: null,
          anyVisitPct: null,
        }),
      ],
      5,
    )

    expect(summary.completeDays).toBe(2)
    expect(summary.incompleteDays).toBe(1)
    expect(summary.missingDays).toBe(2)
    expect(summary.unassessedDays).toBe(3)
    expect(summary.plannedOpportunities).toBe(110)
    expect(summary.confirmedOpportunities).toBe(10)
    expect(summary.uncertainOpportunities).toBe(20)
    expect(summary.missedOpportunities).toBe(80)
    expect(summary.visitedOpportunities).toBe(30)
    expect(summary.weightedCompliancePct).toBeCloseTo(9.09, 2)
    expect(summary.averageDailyCompliancePct).toBe(50)
    expect(summary.anyVisitPct).toBeCloseTo(27.27, 2)
  })

  it('does not treat incomplete or absent evidence as a missed opportunity', () => {
    const incomplete = day({
      state: 'incomplete',
      plannedItems: 12,
      confirmedItems: null,
      uncertainItems: null,
      missedItems: null,
      visitedItems: null,
      compliancePct: null,
      anyVisitPct: null,
    })
    const onlyIncomplete = summarizePlanPeriod([incomplete], 3)
    expect(onlyIncomplete.plannedOpportunities).toBe(0)
    expect(onlyIncomplete.missedOpportunities).toBe(0)
    expect(onlyIncomplete.weightedCompliancePct).toBeNull()
    expect(onlyIncomplete.averageDailyCompliancePct).toBeNull()
    expect(onlyIncomplete.unassessedDays).toBe(3)

    const noEvidence = summarizePlanPeriod([], 0)
    expect(noEvidence.expectedDays).toBe(0)
    expect(noEvidence.missingDays).toBe(0)
    expect(noEvidence.weightedCompliancePct).toBeNull()
  })
})

describe('map plan ISO calendar days', () => {
  it('returns inclusive Baghdad calendar-date keys without local-time conversion', () => {
    expect(listPlanDays('2026-02-27', '2026-03-02')).toEqual([
      '2026-02-27',
      '2026-02-28',
      '2026-03-01',
      '2026-03-02',
    ])
    expect(listPlanDays('2026-02-28', '2026-02-28')).toEqual(['2026-02-28'])
  })

  it('rejects malformed and reversed ranges', () => {
    expect(listPlanDays('2026-02-30', '2026-03-02')).toEqual([])
    expect(listPlanDays('2026-03-02', '2026-03-01')).toEqual([])
    expect(listPlanDays('', '2026-03-01')).toEqual([])
  })
})
