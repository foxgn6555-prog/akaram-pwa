/** عقد بوابة أمانة بغداد: دور مستقل، قراءة محدودة، محرر عرض/تصدير، وتغطية بلا إيقاف. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PORTALS } from '@lib/constants/portals.constants'
import { PORTAL_ROLE, PERMISSION_CATALOG } from '@config/permission-catalog'
import { PORTAL_DEFINITIONS } from '@lib/constants/portals.constants'
import { PORTAL_ROUTES } from '@router/routes.config'
import { customRoutes } from '@portals/baghdad-amanah/routes'

const read = (path: string): string => readFileSync(join(process.cwd(), path), 'utf8')
const migration = read('supabase/migrations/20261225000100_baghdad_amanah_map_portal.sql')
const hooks = read('src/features/baghdad-amanah-map/hooks.ts')
const editor = read('src/portals/baghdad-amanah/pages/BaghdadAmanahMapEditorPage.tsx')
const visits = read('src/portals/baghdad-amanah/pages/BaghdadAmanahVisitsPage.tsx')
const coverage = read('src/portals/baghdad-amanah/pages/BaghdadAmanahCoveragePage.tsx')
const exportMenu = read('src/portals/baghdad-amanah/components/AmanahExportMenu.tsx')
const exportColumns = read('src/portals/baghdad-amanah/lib/export-columns.ts')
const approvedAlleySdk = read('src/services/baghdad-amanah-map.sdk.ts')
const approvedAlleyCategoryMigration = read(
  'supabase/migrations/20261227000100_baghdad_amanah_approved_vehicle_category.sql',
)
const approvedAlleyReport = read(
  'src/portals/baghdad-amanah/pages/BaghdadAmanahApprovedAlleyReportPage.tsx',
)
const outOfScopeMigration = read('supabase/migrations/20261211000100_map_place_out_of_scope.sql')

const publicFunction = (name: string): string => {
  const start = migration.indexOf(`create or replace function public.${name}`)
  const end = migration.indexOf('$$;', start)
  expect(start, name).toBeGreaterThanOrEqual(0)
  expect(end, name).toBeGreaterThan(start)
  return migration.slice(start, end)
}

describe('بوابة أمانة بغداد — تسجيل مستقل', () => {
  it('تستخدم دوراً ومساراً منفصلين ولا تعيد استخدام غرفة العمليات', () => {
    expect(PORTALS.BAGHDAD_AMANAH).toBe('baghdad-amanah')
    expect(PORTAL_ROLE[PORTALS.BAGHDAD_AMANAH]).toBe('baghdad_amanah')
    expect(PORTAL_ROLE[PORTALS.OPS_ROOM]).toBe('ops_room')
    expect(
      PORTAL_DEFINITIONS.find((portal) => portal.id === PORTALS.BAGHDAD_AMANAH)?.allowedRoles,
    ).toEqual(['baghdad_amanah'])
    expect(
      PORTAL_ROUTES.find((route) => route.portal === PORTALS.BAGHDAD_AMANAH)?.allowedRoles,
    ).toEqual(['baghdad_amanah'])
    expect(migration).toContain("'baghdad_amanah'")
  })

  it('تسجل الرئيسية والمحرر والزيارات والتغطية والتقرير المعتمد كمسارات فعلية', () => {
    expect(customRoutes.map((route) => route.path)).toEqual([
      '',
      'map-planning',
      'map-planning/visits',
      'map-planning/coverage',
      'map-planning/approved-alley-report',
      'approvals',
    ])
    for (const key of [
      'baghdad-amanah.map-planning',
      'baghdad-amanah.map-planning.visits',
      'baghdad-amanah.map-planning.coverage',
      'baghdad-amanah.map-planning.approved-alley-report',
    ]) {
      expect(PERMISSION_CATALOG.find((unit) => unit.key === key)?.actions, key).toEqual([
        'view',
        'export',
      ])
    }
  })

  it('واجهة المحرر والتغطية لا تستدعي أي دالة تغيير نطاق أو تعديل للخريطة', () => {
    for (const forbidden of [
      'useSaveStreet',
      'useSaveAlley',
      'useSetPlaceScope',
      'useOutOfScopePlaces',
      'map_mark_out_of_scope',
      'map_return_to_scope',
    ]) {
      expect(editor, `المحرر: ${forbidden}`).not.toContain(forbidden)
      expect(coverage, `التغطية: ${forbidden}`).not.toContain(forbidden)
    }
    expect(editor).toContain('MapTiles theme={theme}')
    for (const page of [editor, visits, coverage, approvedAlleyReport]) {
      expect(page).toContain('AmanahExportMenu')
    }
  })

  it('تربط كل صفحة بيانات تصديرها بالصفوف المعروضة بعد تطبيق مرشحاتها', () => {
    expect(editor).toContain('rows={shownPlaces}')
    expect(visits).toContain('rows={visits}')
    expect(coverage).toContain('rows={filtered}')
    expect(approvedAlleyReport).toContain('rows={rows}')
    for (const page of [editor, visits, coverage, approvedAlleyReport]) {
      expect(page).toContain('canExport={canExport}')
    }
    expect(exportMenu).toContain('const enabled = canExport && !disabled && rows.length > 0')
  })

  it('يُرجع تصنيف الآلية من الفئات الحية ويعرضه في الجدول والتصدير', () => {
    expect(approvedAlleyCategoryMigration).toContain(
      'drop function if exists public.baghdad_amanah_approved_alley_report',
    )
    expect(approvedAlleyCategoryMigration).toContain(
      'vehicle_category text, vehicle_category_label text',
    )
    expect(approvedAlleyCategoryMigration).toContain(
      'left join public.vehicle_categories vc on vc.code = g.vehicle_category',
    )
    expect(approvedAlleyCategoryMigration).toContain('g.vehicle_category, vc.label')
    expect(approvedAlleyCategoryMigration).toContain('perform app.baghdad_amanah_require_reader()')
    expect(approvedAlleyCategoryMigration).toContain(
      'grant execute on function public.baghdad_amanah_approved_alley_report',
    )
    expect(approvedAlleySdk).toContain('vehicle_category_label: string | null')
    expect(approvedAlleyReport).toContain('<th className="p-3">نوع الآلية</th>')
    expect(approvedAlleyReport).toContain("row.vehicle_category_label ?? 'غير محدد'")
    expect(exportColumns).toContain("header: 'نوع الآلية'")
    expect(exportColumns).toContain("key: 'vehicle_category_label'")
  })

  it('توفّر صيغ CSV وExcel الاحترافي وPDF مع اختيار الأعمدة من مصدر موحّد', () => {
    expect(exportMenu).toContain('CSV — ملف بيانات')
    expect(exportMenu).toContain('Excel احترافي (.xlsx)')
    expect(exportMenu).toContain('PDF للطباعة والمشاركة')
    expect(exportMenu).toContain('buildExcelReport')
    expect(exportMenu).toContain('exportTablePdf')
    expect(exportMenu).toContain('downloadCsv')
    expect(exportMenu).toContain('type="checkbox"')
    expect(exportMenu).toContain('resolveAmanahExportColumns')
    expect(exportMenu).toContain('rowsPerPage: 20')
  })
})

describe('أمان قراءات الخريطة في قاعدة البيانات', () => {
  it('كل RPC عامة تتحقق من الدور المستقل ولا تضيفه إلى حارس الخريطة العام', () => {
    const names = [
      'baghdad_amanah_map_zones',
      'baghdad_amanah_map_places',
      'baghdad_amanah_visits',
      'baghdad_amanah_coverage_by_place',
      'baghdad_amanah_coverage_rollup',
      'baghdad_amanah_approved_alley_report',
    ]
    for (const name of names) {
      const body = publicFunction(name)
      expect(body, name).toContain('security definer')
      expect(body, name).toContain('perform app.baghdad_amanah_require_reader()')
      expect(migration, name).toContain(`grant execute on function public.${name}`)
    }
    expect(migration).not.toMatch(/create or replace function public\.map_require_reader\s*\(/i)
    expect(migration).toContain(
      "coalesce(app.has_role(array['baghdad_amanah']), false) is not true",
    )
    expect(migration).toContain("role in (\n    'employee'")
    expect(migration).toContain("'central_garage_officer', 'follow_up', 'baghdad_amanah'")
  })

  it('يفرض حدود الفترة الشاملة في الاستعلامات والـRPCs', () => {
    expect(hooks).toContain('isInclusiveRangeWithin(from, to, 93)')
    expect(hooks).toContain('isInclusiveRangeWithin(from, to, 32)')
    expect(coverage).toContain(
      'disabled={zonesLoading || placesQuery.isLoading || periodTooLong || invalidRange}',
    )
    expect(coverage).toContain('canExport={canExport}')
    expect(approvedAlleyReport).toContain(
      'disabled={zonesLoading || isLoading || rangeTooLong || invalidRange}',
    )
    expect(approvedAlleyReport).toContain('canExport={canExport}')
    expect(exportMenu).toContain('const enabled = canExport && !disabled && rows.length > 0')
    expect(migration.match(/p_to - p_from > 92/g)).toHaveLength(2)
    expect(migration).toContain('p_to - p_from > 31')
  })

  it('المحرر والزيارات والتقرير يستبعدون المؤرشف وخارج النطاق؛ والتغطية تستعمل مصدر القراءة المصفّى', () => {
    const places = publicFunction('baghdad_amanah_map_places')
    const visits = publicFunction('baghdad_amanah_visits')
    const report = publicFunction('baghdad_amanah_approved_alley_report')
    const rangeCoverage = publicFunction('baghdad_amanah_coverage_by_place')
    const rollupCoverage = publicFunction('baghdad_amanah_coverage_rollup')

    expect(places.match(/status <> 'archived'/g)?.length).toBeGreaterThanOrEqual(2)
    expect(places.match(/not [sa]\.out_of_scope/g)?.length).toBeGreaterThanOrEqual(2)
    expect(visits).toContain('active_places as')
    expect(visits).toContain("s.status <> 'archived' and not s.out_of_scope")
    expect(visits).toContain("a.status <> 'archived' and not a.out_of_scope")
    expect(report).toContain("v.status = 'confirmed'")
    expect(report).toContain("a.status <> 'archived' and not a.out_of_scope")
    expect(rangeCoverage).toContain(
      "from app.map_coverage_by_place_range(p_zone, p_from, p_to, p_kind, 'any')",
    )
    expect(rollupCoverage).toContain(
      "from app.map_coverage_rollup_range(p_zone, p_from, p_to, p_kind, 'any')",
    )
    expect(outOfScopeMigration).toContain('and not s.out_of_scope')
    expect(outOfScopeMigration).toContain('and not a.out_of_scope')
  })
})
