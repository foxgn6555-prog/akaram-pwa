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
const opsMapHooks = read('src/features/map-planning/hooks/useMapPlanning.ts')
const opsMapSdk = read('src/services/map-planning.sdk.ts')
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
const closedAlleys = read('src/portals/baghdad-amanah/pages/BaghdadAmanahClosedAlleysPage.tsx')
const closedAlleysMigration = read('supabase/migrations/20261227000200_map_closed_alleys.sql')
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
      'map-planning/closed-alleys',
      'approvals',
    ])
    for (const key of [
      'baghdad-amanah.map-planning',
      'baghdad-amanah.map-planning.visits',
      'baghdad-amanah.map-planning.coverage',
      'baghdad-amanah.map-planning.approved-alley-report',
      'baghdad-amanah.map-planning.closed-alleys',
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
      expect(closedAlleys, `الأزقة المغلقة: ${forbidden}`).not.toContain(forbidden)
    }
    expect(editor).toContain('MapTiles theme={theme}')
    for (const page of [editor, visits, coverage, approvedAlleyReport, closedAlleys]) {
      expect(page).toContain('AmanahExportMenu')
    }
  })

  it('يعيد قياس Leaflet عند تغيّر عرض عمود الخريطة', () => {
    expect(editor).toContain('new ResizeObserver(invalidate)')
    expect(editor).toContain('map.invalidateSize({ pan: false })')
    expect(editor).toContain("window.addEventListener('resize', invalidate)")
    expect(editor).toContain('<InvalidateMapSize />')
  })

  it('تربط كل صفحة بيانات تصديرها بالصفوف المعروضة بعد تطبيق مرشحاتها', () => {
    expect(editor).toContain('rows={shownPlaces}')
    expect(visits).toContain('rows={visits}')
    expect(coverage).toContain('rows={filtered}')
    expect(approvedAlleyReport).toContain('rows={rows}')
    expect(closedAlleys).toContain('rows={filtered}')
    for (const page of [editor, visits, coverage, approvedAlleyReport, closedAlleys]) {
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

  it('لا تعرض جداول الأمانة أو ملفاتها أي عمود للمكوث', () => {
    for (const page of [visits, coverage, approvedAlleyReport, closedAlleys]) {
      expect(page).not.toMatch(/dwell_seconds|total_dwell_seconds|المكوث|مدة المكوث/)
    }
    expect(exportColumns).not.toMatch(/dwell_seconds|total_dwell_seconds|المكوث|مدة المكوث/)
  })

  it('يوضح تقرير الأزقة المغلقة بدائل خدمة الكابسات ويضم التوضيح إلى ملف التصدير', () => {
    expect(closedAlleys).toContain('آليات الكابسات لا تستطيع دخول هذه الأزقة')
    expect(closedAlleys).toContain('بآليات أصغر أو بإدخال العمال إليها')
    expect(closedAlleys).toContain("meta={`${activeZone?.name ?? '—'} · ${REPORT_NOTE}`}")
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

  it('قراءة الأمانة للأزقة المغلقة محمية ومحدودة بالأزقة المرتبطة بمحلة', () => {
    const start = closedAlleysMigration.indexOf(
      'create or replace function public.baghdad_amanah_closed_alleys',
    )
    const end = closedAlleysMigration.indexOf('$$;', start)
    const body = closedAlleysMigration.slice(start, end)
    expect(start).toBeGreaterThanOrEqual(0)
    expect(body).toContain('security definer')
    expect(body).toContain('perform app.baghdad_amanah_require_reader()')
    expect(body).toContain('join public.map_mahallas m on m.id = a.mahalla_id')
    expect(body).toContain('a.out_of_scope')
    expect(body).toContain("a.status <> 'archived'")
    expect(body).not.toContain('map_streets')
    expect(body).not.toMatch(/dwell|مكوث/i)
    expect(approvedAlleySdk).toContain("'baghdad_amanah_closed_alleys'")
    expect(hooks).toContain('useBaghdadAmanahClosedAlleys')
    expect(closedAlleysMigration).toContain(
      'grant execute on function public.baghdad_amanah_closed_alleys(uuid) to authenticated',
    )
    expect(closedAlleysMigration).toContain(
      'revoke all on function public.baghdad_amanah_closed_alleys(uuid) from public, anon',
    )
  })

  it('قراءة غرفة العمليات تقتصر على الأزقة الموقوفة المرتبطة بمحلة', () => {
    const start = closedAlleysMigration.indexOf('create or replace function app.map_closed_alleys')
    const end = closedAlleysMigration.indexOf('$$;', start)
    const body = closedAlleysMigration.slice(start, end)
    expect(body).toContain('join public.map_mahallas m on m.id = a.mahalla_id')
    expect(body).toContain('a.out_of_scope')
    expect(body).toContain("a.status <> 'archived'")
    expect(opsMapHooks).toContain('useClosedMapAlleys')
    expect(opsMapSdk).toContain("'map_closed_alleys'")
  })

  it('تحديث السبب يبقي الزقاق موقوفاً ويحفظ وقت الإيقاف وصاحبه الأصليين', () => {
    const start = closedAlleysMigration.indexOf('create or replace function public.map_set_place_scope')
    const end = closedAlleysMigration.indexOf('$$;', start)
    const setter = closedAlleysMigration.slice(start, end)
    expect(setter).toContain("char_length(v_reason) > 500")
    expect(setter).toContain('case when out_of_scope then out_of_scope_at else now() end')
    expect(setter).toContain('case when out_of_scope then out_of_scope_by else auth.uid() end')
    expect(setter).toContain('out_of_scope_reason = case when p_stop then v_reason else null end')
  })
})
