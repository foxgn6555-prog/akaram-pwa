/** عقد بوابة الكراج المركزي: الوحدات والصفحات والدور متسقة دون فتح وصول بيانات مبكر. */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PORTAL_UNITS, isManualAttendancePath } from '@config/portals.config'
import { PORTALS } from '@lib/constants/portals.constants'
import { customRoutes } from '@portals/central-garage/routes'
import { PORTAL_ROUTES } from '@router/routes.config'

const migration = readFileSync('supabase/migrations/00073_central_garage_portal_role.sql', 'utf8')
const automaticDispatch = readFileSync(
  'supabase/migrations/00113_automatic_sector_manager_dispatch.sql',
  'utf8',
)
const managerResolutionRepair = readFileSync(
  'supabase/migrations/00114_sector_manager_resolution_repair.sql',
  'utf8',
)
const fleetScope = readFileSync(
  'supabase/migrations/00117_ops_owned_fleet_and_garage_scope.sql',
  'utf8',
)
const opsRoutes = readFileSync('src/portals/ops-room/routes.tsx', 'utf8')
const vehiclesPage = readFileSync(
  'src/portals/central-garage/pages/VehiclesDatabasePage.tsx',
  'utf8',
)
const dispatchPage = readFileSync(
  'src/portals/central-garage/pages/DriversDispatchPage.tsx',
  'utf8',
)
const adminUsers = readFileSync('supabase/functions/admin-users/index.ts', 'utf8')
const sidebar = JSON.parse(readFileSync('src/i18n/ar/sidebar.json', 'utf8')) as {
  nav: Record<string, string>
}

describe('بوابة الكراج المركزي', () => {
  it('تسجل وحدات التشغيل والتقارير بالترتيب', () => {
    const units = PORTAL_UNITS[PORTALS.CENTRAL_GARAGE].filter((u) => !isManualAttendancePath(u.path))   // الحضور اليدوي (وحدة عامة مشروطة بالتفعيل) خارج المجموعة الثابتة — يغطيها attendance-manual-routes.test.ts
    expect(units).toHaveLength(13)   // 00206: + الكشوفات · 00207: + الموظفون · 00208: + الطلبات · 00209: + الإجراءات · المهمة ٢٠: + السائقون
    expect(units.map((unit) => unit.path)).toEqual([
      '/central-garage',
      '/central-garage/drivers-dispatch',
      '/central-garage/drivers',
      '/central-garage/maintenance-coordination',
      '/central-garage/vehicles-database',
      '/central-garage/fuel',
      '/central-garage/employees',
      '/central-garage/requests',
      '/central-garage/procedures',
      '/central-garage/disclosures',
      '/central-garage/reports',
      '/central-garage/archive',
      '/central-garage/approvals',
    ])
  })

  it('تحتوي وحدة الوقود الصفحات الأربع المعتمدة', () => {
    const fuel = PORTAL_UNITS[PORTALS.CENTRAL_GARAGE].find((unit) => unit.path.endsWith('/fuel'))
    expect(fuel?.children?.map((page) => page.path)).toEqual([
      '/central-garage/fuel/gas-oil',
      '/central-garage/fuel/hydraulic',
      '/central-garage/fuel/grease',
      '/central-garage/fuel/c-oil',
    ])
    expect([
      sidebar.nav.garage_gas_oil,
      sidebar.nav.garage_hydraulic,
      sidebar.nav.garage_grease,
      sidebar.nav.garage_c_oil,
    ]).toEqual(['الكاز', 'الهيدروليك', 'الدهن', 'C-Oil'])
  })

  it('لكل وحدة وصفحة وقود مسار فعلي', () => {
    expect(customRoutes.map((route) => route.path)).toEqual([
      '',
      'drivers-dispatch',
      'drivers',
      'maintenance-coordination',
      'vehicles-database',
      'vehicles-database/:vehicleId',
      'fuel',
      'fuel/gas-oil',
      'fuel/hydraulic',
      'fuel/grease',
      'fuel/c-oil',
      'employees',
      'requests',
      'procedures',
      'disclosures',
      'reports',
      'archive',
    ])
  })

  it('V-32 · الحارس يسمح لمسؤول الكراج وحده (لا استثناء لتقنية المعلومات)', () => {
    const route = PORTAL_ROUTES.find((item) => item.portal === PORTALS.CENTRAL_GARAGE)
    expect(route?.allowedRoles).toEqual(['central_garage_officer'])
  })

  it('يسند الانطلاقية لمسؤول المنطقة لكل شفتات السائقين دون اختيار العميل', () => {
    expect(automaticDispatch).toContain('app.resolve_sector_shift_manager')
    expect(automaticDispatch).toContain("raise exception 'GARAGE_SECTOR_MANAGER_AMBIGUOUS'")
    expect(automaticDispatch).toContain(
      'drop function if exists public.garage_record_shift_departure(uuid,text,text,uuid)',
    )
    expect(managerResolutionRepair).toContain('assigned_sector=any(mp.sectors)')
    expect(managerResolutionRepair).not.toContain(
      'assigned_sector=any(mp.sectors) and mp.shift=p_shift',
    )
    expect(dispatchPage).not.toContain('departure-recipient')
    expect(dispatchPage).toContain('المسؤول المستلم تلقائياً')
  })

  it('تملك غرفة العمليات سجل الآليات ويقتصر الكراج على قاطعه والتشغيل فقط', () => {
    expect(fleetScope).toContain('app.require_fleet_master_actor()')
    expect(fleetScope).toContain(
      "parent_sector text not null check(parent_sector in('karrada','zaafaraniya'))",
    )
    expect(fleetScope).toContain("raise exception'GARAGE_VEHICLE_SCOPE_FORBIDDEN'")
    expect(opsRoutes).toContain("path: 'vehicles-database'")
    expect(vehiclesPage).toContain('managementMode &&')
    expect(dispatchPage).not.toContain('change-assignment-')
    expect(adminUsers).toContain('GARAGE_PARENT_SECTOR_REQUIRED')
    expect(adminUsers).toContain("from('garage_user_profiles').insert")
  })

  it('تسجل migration الدور في القيد وJWT وRPC دون فتح RLS', () => {
    expect(migration).toContain("'central_garage_officer'")
    expect(migration).toContain('app.custom_access_token_hook')
    expect(migration).toContain('app.set_user_role')
    expect(migration).not.toMatch(/create\s+policy/i)
    expect(migration).not.toMatch(/disable\s+row\s+level\s+security/i)
    expect(adminUsers).toContain("'central_garage_officer'")
  })
})
