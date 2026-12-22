import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const migration = readFileSync('supabase/migrations/20261218000100_map_company_plans.sql', 'utf8')
const page = readFileSync('src/portals/ops-room/pages/MapPlanning/OpsMapPlansPage.tsx', 'utf8')
const sdk = readFileSync('src/services/map-plans.sdk.ts', 'utf8')

describe('company map plans — durable result contract', () => {
  it('stores immutable template versions, activations, daily summaries and item snapshots separately', () => {
    for (const table of [
      'map_plan_templates',
      'map_plan_template_versions',
      'map_plan_assignments',
      'map_plan_daily_results',
      'map_plan_daily_items',
    ]) {
      expect(migration).toContain(`create table public.${table}`)
      expect(migration).toMatch(
        new RegExp(`alter table public\\.${table} enable row level security`),
      )
    }
    expect(migration).toContain("outcome in ('confirmed','uncertain','not_visited','unknown')")
    expect(migration).not.toMatch(/references\s+public\.map_visits/i)
    expect(migration).not.toMatch(/(?:delete|update)\s+from\s+public\.map_visits/i)
  })

  it('never turns incomplete GPS evidence or visits past retention into missed places', () => {
    expect(migration).toContain("case when not v_complete then 'unknown'")
    expect(migration).toContain('تجاوز اليوم نافذة حفظ map_visits')
    expect(migration).toContain('v_today date := app.map_baghdad_day(clock_timestamp());')
    expect(migration).toContain(
      'and v_ledger_points > 0 and v_settled and v_within_visit_retention',
    )
    expect(migration).toContain("'within_map_visits_retention', v_within_visit_retention")
    expect(migration).toContain("if found and v_result_state = 'complete' then return v_result_id")
    expect(page).toContain('غير مكتمل')
    expect(page).toContain('لم تُزر')
    expect(page).toContain('لا تستنتج من غياب صف الزيارة')
  })

  it('attributes driver visits only through dated historical vehicle-shift assignments', () => {
    expect(migration).toContain('public.garage_vehicle_shift_assignments g')
    expect(migration).toContain('g.starts_at <= mv.entered_at')
    expect(migration).toContain("coalesce(g.ends_at, 'infinity'::timestamptz) > mv.entered_at")
    expect(migration).not.toMatch(/garage_vehicles\s+gv[\s\S]{0,120}driver_employee_id/i)
  })

  it('shows each day under its assignee and distinguishes visited from uncovered planned places', () => {
    expect(page).toContain('data-testid="map-plan-daily-assignment-context"')
    expect(page).toContain('السائق المسند لهذه الخطة')
    expect(page).toContain('الآلية المسندة لهذه الخطة')
    expect(page).toContain('ليست قائمة عامة بالأماكن غير المزارة')
    expect(page).toContain('map-plan-filter-outcome-${value}')
    expect(page).toContain('map-plan-filter-kind-${value}')
    expect(page).toMatch(
      /const presentation = planOutcomePresentation\(\s*item\.outcome,\s*detailResult\.state,?\s*\)/,
    )
  })

  it('guards all six write RPCs and includes every plan table in both retention and reset catalogs', () => {
    const writes = [
      'map_plan_template_create',
      'map_plan_template_update',
      'map_plan_assignment_create',
      'map_plan_assignment_cancel',
      'map_plan_day_evaluate',
      'map_plan_day_exception_set',
    ]
    for (const fn of writes) {
      expect(migration).toContain(`'${fn}'`)
      expect(migration).toContain(`public.${fn}`)
    }
    expect(migration).toContain('app.require_retention_catalog_complete()')
    expect(migration).toContain('MAP_PLAN_RETENTION_CATALOG_INVALID')
    expect(migration).toContain('MAP_PLAN_RESET_CATALOG_MISSING')
    expect(migration).toContain('15 3 * * *')
    expect(migration).not.toMatch(/PLACEHOLDER_(?:CATALOG|BINDINGS)/)
    expect(sdk).toContain("'map_plan_daily_results_list'")
    expect(sdk).toContain("'map_plan_daily_items_get'")
  })
})
