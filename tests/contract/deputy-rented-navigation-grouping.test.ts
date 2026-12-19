/** عقد تجميع وحدتي الآليات المؤجرة في تنقّل واحد مع بقاء المسارين والصلاحيتين منفصلين. */
import { describe, expect, it } from 'vitest'
import { PORTALS } from '@lib/constants/portals.constants'
import { PORTAL_UNITS } from '@config/portals.config'
import { PERMISSION_CATALOG } from '@config/permission-catalog'
import { customRoutes as deputyRoutes } from '@portals/deputy/routes'
import { buildPortalRoutes } from '@router/unit-routes'
import sidebar from '@/i18n/ar/sidebar.json'

const PARENT_PATH = '/deputy/rented-vehicles'
const TAX_PATH = '/deputy/rented-tax'
const units = PORTAL_UNITS[PORTALS.DEPUTY]
const group = units.find((unit) => unit.path === PARENT_PATH)
const customPaths = new Set(
  deputyRoutes.flatMap((route) => (typeof route.path === 'string' ? [route.path] : [])),
)

describe('تنقّل الآليات المؤجرة لدى المعاون', () => {
  it('مدخل رئيسي واحد وتحته ضريبة الموظفين؛ لا تُكرر الصفحتان كمدخلين مسطحين', () => {
    expect(units.filter((unit) => unit.path === PARENT_PATH)).toHaveLength(1)
    expect(units.some((unit) => unit.path === TAX_PATH)).toBe(false)
    expect(group?.children?.map((child) => child.path)).toEqual([TAX_PATH])
  })

  it('يحافظ على المسارين الحاليين وصفحتيهما الفعليتين', () => {
    expect([...customPaths]).toEqual(expect.arrayContaining(['rented-vehicles', 'rented-tax']))
    const builtPaths = new Set(
      buildPortalRoutes(PORTALS.DEPUTY, [...deputyRoutes]).flatMap((route) =>
        typeof route.path === 'string' ? [route.path] : [],
      ),
    )
    expect(builtPaths).toContain('rented-vehicles')
    expect(builtPaths).toContain('rented-tax')
  })

  it('يبقي وحدتي الصلاحيات منفصلتين ويربط الابن بالأب في الكتالوج فقط', () => {
    const parent = PERMISSION_CATALOG.find((unit) => unit.key === 'deputy.rented-vehicles')
    const tax = PERMISSION_CATALOG.find((unit) => unit.key === 'deputy.rented-tax')
    expect(parent?.path).toBe(PARENT_PATH)
    expect(parent?.parentKey).toBeNull()
    expect(tax?.path).toBe(TAX_PATH)
    expect(tax?.parentKey).toBe(parent?.key)
    expect(parent?.actions).toContain('decide')
    expect(tax?.actions).toContain('edit')
  })

  it('التسميتان العربيتان واضحتان وموجودتان', () => {
    const nav = sidebar.nav as Record<string, string>
    expect(nav.deputy_rented_vehicles).toBe('الآليات المؤجرة')
    expect(nav.deputy_rented_tax).toBe('ضريبة الآليات المؤجرة')
  })
})
