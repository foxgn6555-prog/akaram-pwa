/**
 * عقد بوابات الإدارة العليا (المدير المفوض / التنفيذي / المعاون / المالية):
 *   · كل بوابة: الرئيسية ← التقارير ← التبليغات (بهذا الترتيب) + وحداتها الخاصة
 *   · بوابة المدير المفوض بلا أي صفحة تقنية (لا تداخل مع التطوير المركزية)
 *   · وارد التبليغات وتفصيله متاحان في كل بوابة على مسار موحّد
 *   · super_admin يهبط في /admin
 */
import { describe, expect, it } from 'vitest'
import type { RouteObject } from 'react-router'
import { PORTAL_UNITS, isManualAttendancePath } from '@config/portals.config'
import { PORTALS } from '@lib/constants/portals.constants'
import { buildPortalRoutes, ANNOUNCEMENT_INBOX_PATH } from '@router/unit-routes'
import { resolvePortal } from '@router/portal.router'
import { customRoutes as adminRoutes } from '@portals/admin/routes'
import { customRoutes as executiveRoutes } from '@portals/executive/routes'
import { customRoutes as deputyRoutes } from '@portals/deputy/routes'
import { customRoutes as financeRoutes } from '@portals/finance/routes'
import sidebar from '@/i18n/ar/sidebar.json'

const paths = (routes: RouteObject[]) =>
  new Set(routes.flatMap((r) => (r.path !== undefined ? [r.path] : [])))
/** وحدات البوابة بدون «الحضور اليدوي» (وحدة عامة تظهر بالتفعيل فقط وتسجّلها buildPortalRoutes لا customRoutes — يغطيها attendance-manual-routes) */
const baseline = (portal: keyof typeof PORTAL_UNITS) =>
  PORTAL_UNITS[portal].filter((u) => !isManualAttendancePath(u.path))
const TECH = [
  'portals',
  'roles',
  'settings',
  'audit-logs',
  'backup',
  'database',
  'permissions',
  'integrations',
  'updates',
  'console',
]

describe('بوابات الإدارة العليا', () => {
  const cases = [
    { portal: PORTALS.ADMIN, routes: adminRoutes, base: '/admin' },
    { portal: PORTALS.EXECUTIVE, routes: executiveRoutes, base: '/executive' },
    { portal: PORTALS.DEPUTY, routes: deputyRoutes, base: '/deputy' },
    { portal: PORTALS.FINANCE, routes: financeRoutes, base: '/finance' },
  ] as const

  for (const c of cases) {
    it(`${c.portal}: الشريط يبدأ بالرئيسية ثم التقارير، ويحوي التبليغات، وكل مسار له صفحة حقيقية`, () => {
      const units = baseline(c.portal)
      expect(units[0]!.path).toBe(c.base)
      expect(units[1]!.path).toBe(`${c.base}/reports`)
      expect(units[1]!.labelKey).toBe('nav.exec_reports')
      expect(
        units.some(
          (u) => u.path === `${c.base}/announcements` && u.labelKey === 'nav.announcements',
        ),
      ).toBe(true)
      const custom = paths(c.routes)
      for (const u of units) {
        const rel = u.path === c.base ? '' : u.path.slice(c.base.length + 1)
        // وارد الموافقات المشترك يُضاف بمولّد المسارات لا ضمن المسارات المحلية للمالية.
        expect(
          custom.has(rel) || (c.portal === PORTALS.FINANCE && rel === 'approvals'),
          `${u.path} يجب أن يكون صفحة حقيقية لا Placeholder`,
        ).toBe(true)
      }
    })
    it(`${c.portal}: وارد التبليغات + التفصيل مبنيان تلقائياً`, () => {
      const built = paths(buildPortalRoutes(c.portal, [...c.routes]))
      expect(built.has(ANNOUNCEMENT_INBOX_PATH)).toBe(true)
      expect(built.has(`${ANNOUNCEMENT_INBOX_PATH}/:announcementId`)).toBe(true)
    })
  }

  it('بوابة المدير المفوض: أعمال صافية — لا صفحات تقنية ولا نصوص تقنية في الشريط', () => {
    const rel = [...paths(adminRoutes)]
    // 2026-11-10: أُضيفت «بيانات الشركة» (/admin/company) — قرار المستخدم بأن المدير يرى كل بيانات الشركة
    // 2026-11-17: أُضيفت «طلبات الصرف» (/admin/disbursements + المعاينة) — قرار المستخدم: رواتب الموظفين وأجور المتعهدين تمرّ بالمدير المفوض ثم تصرفها المالية
    expect(rel.sort()).toEqual([
      '',
      'announcements',
      'approval-performance',
      'approvals',
      'company',
      'disbursements',
      'disbursements/:id',
      'disclosures',
      'procedures',
      'reports',
    ])
    for (const t of TECH) expect(rel).not.toContain(t)
    const labels = baseline(PORTALS.ADMIN).map(
      (u) => (sidebar.nav as Record<string, string>)[u.labelKey.replace('nav.', '')],
    )
    expect(labels).toEqual([
      'الرئيسية',
      'التقارير',
      'التبليغات',
      'طلبات الموافقة',
      'طلبات الصرف',
      'أداء الموافقات',
      'الإجراءات',
      'الكشوفات',
      'بيانات الشركة',
    ])
  })

  it('المعاون يحتفظ بوحداته الميدانية (كشوفات/تجهيزات/فولدر المحطة/تحليل البيانات)', () => {
    const p = PORTAL_UNITS[PORTALS.DEPUTY].map((u) => u.path)
    for (const x of [
      '/deputy/statements',
      '/deputy/deductions',
      '/deputy/sector-supplies',
      '/deputy/station-folders',
      '/deputy/data-analysis',
    ])
      expect(p).toContain(x)
  })

  it('المالية تحتفظ بالرواتب والمشتريات والموازنة ولا تحمل صفحة تدقيق فارغة', () => {
    const p = PORTAL_UNITS[PORTALS.FINANCE].map((u) => u.path)
    expect(p).toEqual(
      expect.arrayContaining(['/finance/payroll', '/finance/purchases', '/finance/budget']),
    )
    expect(p).not.toContain('/finance/audit-report')
  })

  it('00189: المدير التنفيذي يملك وحدات القاصة الأربع، و«الميزانية» صارت «القاصة» في المالية', () => {
    const p = PORTAL_UNITS[PORTALS.EXECUTIVE].map((u) => u.path)
    expect(p).toEqual(
      expect.arrayContaining([
        '/executive/receivables',
        '/executive/rewards',
        '/executive/gps-payments',
        '/executive/events',
      ]),
    )
    const nav = sidebar.nav as Record<string, string>
    expect([
      nav.exec_receivables,
      nav.exec_rewards,
      nav.exec_gps_payments,
      nav.exec_events,
    ]).toEqual(['مستحقات الشركة', 'المكافآت', 'تسديد مستحقات GPS', 'فعاليات الشركة'])
    expect(nav.budget).toBe('القاصة')
    expect(PORTAL_UNITS[PORTALS.FINANCE].find((u) => u.path === '/finance/budget')!.labelKey).toBe(
      'nav.budget',
    )
  })

  it('وارد التبليغات موجود في كل البوابات بلا استثناء (يستهدفه رابط الإشعار)', () => {
    for (const portal of Object.values(PORTALS)) {
      if (portal === PORTALS.PUBLIC) continue
      expect(paths(buildPortalRoutes(portal)).has(ANNOUNCEMENT_INBOX_PATH), portal).toBe(true)
    }
  })

  it('المدير المفوض يهبط في بوابته /admin؛ وصوله محصور بها', () => {
    expect(resolvePortal(['super_admin'])).toEqual({
      type: 'single',
      portal: 'admin',
      path: '/admin',
    })
    expect(resolvePortal(['it_admin'])).toEqual({ type: 'single', portal: 'it', path: '/it' })
    expect(resolvePortal(['executive_director'])).toEqual({
      type: 'single',
      portal: 'executive',
      path: '/executive',
    })
    expect(resolvePortal(['deputy_director'])).toEqual({
      type: 'single',
      portal: 'deputy',
      path: '/deputy',
    })
    expect(resolvePortal(['finance_officer'])).toEqual({
      type: 'single',
      portal: 'finance',
      path: '/finance',
    })
  })

  it('00220 — ترتيب الشريط الجانبي: التنفيذي كالمفوض ثم القاصة؛ المعاون: الميدان ثم المكافآت ثم الموافقات والإجراءات؛ وأيقونات بلا تكرار داخل البوابة', () => {
    expect(baseline(PORTALS.EXECUTIVE).map((u) => u.path)).toEqual([
      '/executive',
      '/executive/reports',
      '/executive/announcements',
      '/executive/approvals',
      '/executive/procedures',
      '/executive/receivables',
      '/executive/gps-payments',
      '/executive/rewards',
      '/executive/letters',
      '/executive/events',
      '/executive/behavior',
      '/executive/stop-hotspots',
      '/executive/attendance-edits',
    ])
    expect(baseline(PORTALS.DEPUTY).map((u) => u.path)).toEqual([
      '/deputy',
      '/deputy/reports',
      '/deputy/announcements',
      '/deputy/statements',
      '/deputy/deductions',
      '/deputy/rented-vehicles',
      '/deputy/overtime',
      '/deputy/attendance-edits',
      '/deputy/sector-supplies',
      '/deputy/station-folders',
      '/deputy/data-analysis',
      '/deputy/rewards',
      '/deputy/letters',
      '/deputy/approvals',
      '/deputy/procedures',
      '/deputy/behavior',
      '/deputy/stop-hotspots',
    ])
    for (const portal of [PORTALS.ADMIN, PORTALS.EXECUTIVE, PORTALS.DEPUTY]) {
      const icons = PORTAL_UNITS[portal].map((u) => u.icon)
      expect(new Set(icons).size, `أيقونات ${portal}`).toBe(icons.length)
    }
    // الوحدات الخمس المشتركة تحمل الأيقونة نفسها في البوابات الثلاث
    for (const tail of ['', '/reports', '/announcements', '/approvals', '/procedures']) {
      const set = new Set(
        [PORTALS.ADMIN, PORTALS.EXECUTIVE, PORTALS.DEPUTY].map(
          (p) => PORTAL_UNITS[p].find((u) => u.path === `/${p}${tail}`)?.icon,
        ),
      )
      expect(set.size, tail).toBe(1)
    }
  })
})
