import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { WRITE_BINDINGS } from '@/config/permission-catalog'

const migration = readFileSync(
  'supabase/migrations/20261223100000_map_plan_template_archive.sql',
  'utf8',
)
const multiPlanMigration = readFileSync(
  'supabase/migrations/20261222132700_map_company_plans_multi_plan.sql',
  'utf8',
)
const page = readFileSync('src/portals/ops-room/pages/MapPlanning/OpsMapPlansPage.tsx', 'utf8')
const sdk = readFileSync('src/services/map-plans.sdk.ts', 'utf8')
const hooks = readFileSync('src/features/map-planning/hooks/useMapPlans.ts', 'utf8')

describe('أرشفة قالب خطط الشركة', () => {
  it('تؤرشف القالب بلطف وتحفظ تفعيلاته ونتائجه وتمنع تفعيلات جديدة', () => {
    expect(migration).toContain('create or replace function public.map_plan_template_archive(')
    expect(migration).toContain('set archived_at = clock_timestamp()')
    expect(migration).toContain("a.status = 'active'")
    expect(migration).toContain('a.ends_on >= v_today')
    expect(migration).toContain('MAP_PLAN_TEMPLATE_HAS_ACTIVE_ASSIGNMENTS')
    expect(migration).toContain('create trigger map_plan_assignment_template_active_guard')
    expect(migration).toContain('for share of t')
    expect(migration).toContain("perform app.wrap_write_guard('map_plan_template_archive')")
    expect(migration).not.toMatch(
      /delete\s+from\s+public\.map_plan_(?:templates|template_versions|assignments|daily_results|daily_items)/i,
    )
    expect(multiPlanMigration).toContain('where t.archived_at is null')
  })

  it('يربط الأرشفة بصلاحية الحذف ويمررها عبر SDK وخطاف الواجهة', () => {
    expect(WRITE_BINDINGS.map_plan_template_archive).toEqual([
      'ops-room.map-planning.plans',
      'delete',
    ])
    expect(migration).toContain(
      "('map_plan_template_archive', 'ops-room.map-planning.plans', 'delete')",
    )
    expect(sdk).toContain("'map_plan_template_archive' as never")
    expect(hooks).toContain('useArchiveMapPlanTemplate')
    expect(page).toContain("useCanCall('map_plan_template_archive')")
    expect(page).toContain('أرشفة القالب')
    expect(page).toContain('window.confirm(')
    expect(page).toContain('archiveTemplateMutation.mutate(templateId, { onSuccess: beginNew })')
  })
})
