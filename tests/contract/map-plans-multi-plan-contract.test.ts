import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { routeAllowed } from '../../src/features/permissions/my-permissions'
import { PERMISSION_UNIT_KEYS } from '../../src/config/permission-catalog'

const migration = readFileSync(
  'supabase/migrations/20261222132700_map_company_plans_multi_plan.sql',
  'utf8',
)
const sdk = readFileSync('src/services/map-plans.sdk.ts', 'utf8')
const page = readFileSync('src/portals/ops-room/pages/MapPlanning/OpsMapPlansPage.tsx', 'utf8')
const planExport = readFileSync('src/features/map-planning/plan-export.ts', 'utf8')
const routes = readFileSync('src/portals/ops-room/routes.tsx', 'utf8')
const navigation = readFileSync('src/config/portals.config.ts', 'utf8')
const printCss = readFileSync('src/portals/ops-room/pages/MapPlanning/map-plans-print.css', 'utf8')

describe('multi-plan company map planning', () => {
  it('backfills legacy versions and pins each activation to one plan in its version', () => {
    expect(migration).toContain("add column plans jsonb not null default '[]'::jsonb")
    expect(migration).toContain("'name', 'الخطة الأساسية'")
    expect(migration).toContain('add column plan_id uuid')
    expect(migration).toContain('add column plan_name_snapshot text')
    expect(migration).toContain("plan.value->>'plan_id' = selected.plan_id::text")
    expect(sdk).toContain('plans: MapPlanTemplatePlan[]')
    expect(sdk).toContain('planId: string')
    expect(page).toContain('planId: selectedPlan.planId')
    expect(migration).toContain("where p.plan->>'plan_id' = p_version_id::text")
    expect(sdk).toContain('p_version_id: input.planId')
    expect(page).toContain('سيُفعّل «{selectedPlan.name}» فقط')
  })

  it('builds unplanned places from map inventory and active-plan union, never from GPS visits', () => {
    const start = migration.indexOf(
      'create or replace function public.map_plan_unplanned_places_get(',
    )
    const end = migration.indexOf(
      '\nrevoke all on function public.map_plan_templates_list_v2()',
      start,
    )
    const fn = migration.slice(start, end)
    expect(fn).toContain('target_zones as')
    expect(fn).toContain('active_assignments as')
    expect(fn).toContain('planned_places as')
    expect(fn).toContain('from public.map_streets s')
    expect(fn).toContain('from public.map_alleys a')
    expect(fn).toContain('where not exists (')
    expect(fn).toContain('selected.starts_on <= p_to')
    expect(fn).not.toMatch(/map_visits|gps_visit|visit_stats/i)

    const snapshotStart = migration.indexOf(
      'create or replace function app.map_plan_snapshot_assignment_day(',
    )
    const snapshotEnd = migration.indexOf('-- <<catalog>>', snapshotStart)
    const snapshot = migration.slice(snapshotStart, snapshotEnd)
    expect(snapshot).toContain("p.plan->>'plan_id' = v_assignment.plan_id::text")
    expect(snapshot).toContain('jsonb_array_elements(v_items)')
    expect(snapshot).toContain('mv.place_id = p.place_id')
  })

  it('uses independent templates, activation and result routes with visible navigation labels', () => {
    for (const route of [
      "path: 'map-planning/plans'",
      "path: 'map-planning/plans/activation'",
      "path: 'map-planning/plans/results'",
    ]) {
      expect(routes).toContain(route)
    }
    for (const path of [
      '/ops-room/map-planning/plans',
      '/ops-room/map-planning/plans/activation',
      '/ops-room/map-planning/plans/results',
    ]) {
      expect(navigation).toContain(path)
    }
    expect(page).toContain("key: 'templates'")
    expect(page).toContain("key: 'activation'")
    expect(page).toContain("key: 'results'")
  })

  it('gates activation and results by their own view permissions', () => {
    const pages = [
      ['/ops-room/map-planning/plans/activation', 'ops-room.map-planning.plans.activation'],
      ['/ops-room/map-planning/plans/results', 'ops-room.map-planning.plans.results'],
    ] as const

    for (const [path, key] of pages) {
      expect(PERMISSION_UNIT_KEYS.has(key)).toBe(true)
      expect(routeAllowed(path, { [key]: ['view'] })).toBe(true)
      expect(routeAllowed(path, { [key]: [] })).toBe(false)
    }
  })

  it('improves results discovery while keeping activation a separate single-plan action', () => {
    expect(page).toContain('data-testid="map-plan-results-overview"')
    expect(page).toContain('map-plan-assignment-search')
    expect(page).toContain('map-plan-assignment-status')
    expect(page).toContain('map-plan-assignment-template')
    expect(page).toContain('data-testid="map-plan-filter-zone"')
    expect(page).toContain('groupPlanItemsByZone')
    expect(page).toContain('filterPlanItemsByZone')
    expect(page).toContain('ولا يوجد تفعيل جماعي من هذه الصفحة')
    expect(page).toContain('سيُفعّل «{selectedPlan.name}» فقط')
    expect(page).toContain("mode === 'activation' && (")
  })

  it('exports complete template and plan-scoped result reports and supports printable views', () => {
    for (const exportName of [
      'exportMapPlanTemplateExcel',
      'exportMapPlanTemplatePdf',
      'exportMapPlanResultsExcel',
      'exportMapPlanResultsPdf',
    ]) {
      expect(planExport).toContain(`export async function ${exportName}`)
    }
    expect(planExport).toContain('PlanPeriodMetrics')
    expect(page).toContain('summarizePlanPeriod')
    expect(planExport).toContain('planOutcomePresentation')
    expect(planExport).toContain('report.unplannedPlaces')
    expect(planExport).toContain('لا تُدرج زيارات GPS خارج الخطة')
    expect(page).toContain('map-plan-template-printable')
    expect(page).toContain('map-plan-results-printable')
    expect(page).toContain('const templateReportBlocked =')
    expect(page).toContain("data-print-ready={resultsExportBlocked ? 'false' : 'true'}")
    expect(printCss).toContain(".map-plan-print-root[data-print-ready='false']")
    expect(printCss).toContain('@media print')
    expect(printCss).toContain('.map-plan-print-root')
    expect(page).toContain("useCanI('ops-room.map-planning.plans', 'export')")
  })
})
