export interface PlanDayMetricRow {
  state: 'complete' | 'incomplete'
  plannedItems: number
  confirmedItems: number | null
  uncertainItems: number | null
  missedItems: number | null
  visitedItems: number | null
  compliancePct: number | null
  anyVisitPct: number | null
}

export interface PlanPeriodMetrics {
  expectedDays: number
  completeDays: number
  incompleteDays: number
  missingDays: number
  unassessedDays: number
  plannedOpportunities: number
  confirmedOpportunities: number
  uncertainOpportunities: number
  missedOpportunities: number
  visitedOpportunities: number
  /** إجمالي المؤكد ÷ إجمالي الفرص اليومية من الأيام المكتملة فقط */
  weightedCompliancePct: number | null
  /** متوسط نسب الأيام المكتملة؛ لا يُخلط مع النسبة الموزونة */
  averageDailyCompliancePct: number | null
  anyVisitPct: number | null
}

/**
 * تلخيص الفترة من لقطات الأيام المكتملة فقط.
 * الأيام غير المكتملة أو غير المسجّلة تبقى ظاهرة كعدد منفصل ولا تدخل المقام،
 * كي لا تتحول فجوة بيانات إلى إخفاق ولا تخفي الأيام الضعيفة متوسطات الشهر.
 */
export function summarizePlanPeriod(
  rows: readonly PlanDayMetricRow[],
  expectedDays: number,
): PlanPeriodMetrics {
  const safeExpected = Math.max(0, Math.trunc(expectedDays))
  const complete = rows.filter(
    (row) => row.state === 'complete' && row.plannedItems > 0 && row.confirmedItems != null,
  )
  const incompleteDays = rows.filter((row) => row.state === 'incomplete').length
  const completeDays = complete.length
  const missingDays = Math.max(0, safeExpected - rows.length)
  const plannedOpportunities = complete.reduce((sum, row) => sum + row.plannedItems, 0)
  const confirmedOpportunities = complete.reduce((sum, row) => sum + (row.confirmedItems ?? 0), 0)
  const uncertainOpportunities = complete.reduce((sum, row) => sum + (row.uncertainItems ?? 0), 0)
  const missedOpportunities = complete.reduce((sum, row) => sum + (row.missedItems ?? 0), 0)
  const visitedOpportunities = complete.reduce((sum, row) => sum + (row.visitedItems ?? 0), 0)
  const averageDailyCompliancePct = complete.length
    ? complete.reduce((sum, row) => sum + (row.compliancePct ?? 0), 0) / complete.length
    : null

  return {
    expectedDays: safeExpected,
    completeDays,
    incompleteDays,
    missingDays,
    unassessedDays: Math.max(0, safeExpected - completeDays),
    plannedOpportunities,
    confirmedOpportunities,
    uncertainOpportunities,
    missedOpportunities,
    visitedOpportunities,
    weightedCompliancePct: plannedOpportunities
      ? (100 * confirmedOpportunities) / plannedOpportunities
      : null,
    averageDailyCompliancePct,
    anyVisitPct: plannedOpportunities ? (100 * visitedOpportunities) / plannedOpportunities : null,
  }
}

/** ISO calendar date arithmetic avoids browser-local timezone shifting Baghdad dates. */
export function listPlanDays(from: string, to: string): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) return []
  const start = new Date(`${from}T00:00:00.000Z`)
  const end = new Date(`${to}T00:00:00.000Z`)
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) return []
  if (start.toISOString().slice(0, 10) !== from || end.toISOString().slice(0, 10) !== to) return []
  const days: string[] = []
  for (
    let cursor = start;
    cursor <= end && days.length < 367;
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  ) {
    days.push(cursor.toISOString().slice(0, 10))
  }
  return days
}
