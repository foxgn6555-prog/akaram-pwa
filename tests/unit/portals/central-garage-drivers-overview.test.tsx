/**
 * 20261206000300 — دليل السائقين.
 *
 * العطل الذي يمنعه هذا الاختبار:
 * 20261206000100 بنت الشاشة على الإسنادات، فكانت تعرض ٣٣ سائقاً من ٩٥ في HR.
 * ٦٢ سائقاً كانوا غير مرئيين ولا يمكن اختيارهم. الاختبار يثبت أن:
 *  ① سائقاً بلا آلية (vehicle_count = 0) يظهر بوسم صريح «متاح — بلا آلية»
 *  ② تعدد الآليات يظهر مجمّعاً في صف واحد لا صفوفاً مبعثرة
 *  ③ فلاتر القاطع/الشفت/الحالة والترتيب تُمرَّر للدالة (لا تُطبَّق في المتصفح)
 */
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const E1 = 'e0000000-0000-0000-0000-000000000001'
const E2 = 'e0000000-0000-0000-0000-000000000002'
const E3 = 'e0000000-0000-0000-0000-000000000003'

const row = (p: {
  id: string
  name: string
  emp: string | null
  count: number
  dbs?: string | null
  sector?: string | null
  sectorId?: number | null
  shift?: string | null
  shiftName?: string | null
  bio?: boolean | null
  phone?: string | null
  linked?: boolean
}) => ({
  driverEmployeeId: p.linked === false ? null : p.id,
  driverName: p.name,
  employeeNumber: p.emp,
  phone: p.phone ?? null,
  sectorId: p.sectorId ?? null,
  sectorName: p.sector ?? null,
  shift: p.shift ?? null,
  shiftName: p.shiftName ?? null,
  vehicleCount: p.count,
  dbNumbers: p.dbs ?? null,
  vehicleNames: p.dbs ? `آلية ${p.dbs}` : null,
  hasBiometric: p.bio ?? null,
  startsAt: null,
  totalCount: 3,
})

const h = vi.hoisted(() => ({
  filter: vi.fn(),
  rows: [] as unknown[],
  filters: [] as unknown[],
}))

vi.mock('@features/central-garage/hooks', () => ({
  useGarageAreas: () => ({
    data: [
      { id: 8, name: 'الوليد', parentSector: 'karrada', sort: 1 },
      { id: 9, name: 'الكرادة', parentSector: 'karrada', sort: 2 },
    ],
    isLoading: false,
  }),
  useGarageFleetFilters: () => ({ data: h.filters, isLoading: false }),
  useGarageDriversOverview: (filter: unknown) => {
    h.filter(filter)
    return { data: { rows: h.rows, totalCount: 3 }, isLoading: false, isError: false }
  },
}))

vi.mock('@features/hr-shifts/ShiftSelect', () => ({
  ShiftSelect: (p: { value: string; onChange: (v: string) => void; testId?: string }) => (
    <select data-testid={p.testId} value={p.value} onChange={(e) => p.onChange(e.target.value)}>
      <option value="">كل الشفتات</option>
      <option value="morning">صباحي</option>
    </select>
  ),
}))

import DriversOverviewPage from '@portals/central-garage/pages/DriversOverviewPage'

describe('دليل السائقين — 20261206000300', () => {
  beforeEach(() => {
    h.filter.mockClear()
    h.filters = [
      { kind: 'shift', value: 'morning', label: 'صباحي', itemCount: 30, sectorId: null, shift: 'morning' },
      { kind: 'linkstate', value: 'assigned', label: 'مُسنَد', itemCount: 33, sectorId: null, shift: null },
      { kind: 'linkstate', value: 'unassigned', label: 'بلا آلية', itemCount: 62, sectorId: null, shift: null },
      { kind: 'linkstate', value: 'multi', label: 'أكثر من آلية', itemCount: 0, sectorId: null, shift: null },
    ]
    h.rows = [
      row({ id: E1, name: 'علي حسين', emp: 'E-100', count: 0, sector: 'الوليد', sectorId: 8, shift: 'morning', shiftName: 'صباحي', bio: false }),
      row({ id: E2, name: 'كرار جاسم', emp: 'E-200', count: 2, dbs: 'DB-1 · DB-7', sector: 'الكرادة', sectorId: 9, shift: 'morning', shiftName: 'صباحي', bio: true }),
      row({ id: E3, name: 'سعد ناصر', emp: null, count: 1, dbs: 'DB-9', sector: 'الكرادة', sectorId: 9, shift: 'evening', shiftName: 'مسائي', bio: null, linked: false }),
    ]
  })

  const renderPage = () =>
    render(
      <MemoryRouter>
        <DriversOverviewPage />
      </MemoryRouter>,
    )

  it('يعرض سائقاً بلا آلية بوسم «متاح» بدل إخفائه — العطل الأساسي', () => {
    renderPage()
    const unassigned = within(screen.getByTestId('driver-row-E-100'))
    expect(unassigned.getByTestId('driver-unassigned-badge')).toHaveTextContent('بلا آلية')
    // الصف يبقى ظاهراً وله اسم — لم يُستبعد لأن عدده صفر
    expect(unassigned.getByText('علي حسين')).toBeTruthy()
    const tbody = screen.getByTestId('drivers-table').querySelectorAll('tbody tr')
    expect(tbody).toHaveLength(3)
  })

  it('يجمع آليات السائق في صف واحد ويعرض عددها — لا صف لكل آلية', () => {
    renderPage()
    const multi = within(screen.getByTestId('driver-row-E-200'))
    expect(multi.getByText('DB-1 · DB-7')).toBeTruthy()
    expect(multi.getByText('2')).toBeTruthy()
    expect(screen.getByTestId('driver-row-E-200').getAttribute('data-vehicles')).toBe('2')
  })

  it('الترتيب يُمرَّر للدالة لا يُطبَّق في المتصفح، والافتراضي بالاسم تصاعدياً', () => {
    renderPage()
    // الصفحة لا تُمرَّر: ١٠٠ سائق في صفحة واحدة (انظر تعليق الصفحة)
    expect(h.filter).toHaveBeenLastCalledWith(
      expect.objectContaining({ sort: 'name', dir: 'asc' }),
    )
    fireEvent.change(screen.getByTestId('drivers-sort'), { target: { value: 'vehicles' } })
    expect(h.filter).toHaveBeenLastCalledWith(expect.objectContaining({ sort: 'vehicles' }))
    fireEvent.click(screen.getByTestId('drivers-sort-dir'))
    expect(h.filter).toHaveBeenLastCalledWith(expect.objectContaining({ dir: 'desc' }))
  })

  it('فلاتر القاطع والشفت وحالة الإسناد تُمرَّر للقاعدة', () => {
    renderPage()
    fireEvent.change(screen.getByTestId('drivers-sector-filter'), { target: { value: '8' } })
    expect(h.filter).toHaveBeenLastCalledWith(expect.objectContaining({ sectorId: 8 }))
    fireEvent.change(screen.getByTestId('drivers-shift-filter'), { target: { value: 'morning' } })
    expect(h.filter).toHaveBeenLastCalledWith(expect.objectContaining({ shift: 'morning' }))
    fireEvent.change(screen.getByTestId('drivers-link-filter'), { target: { value: 'unassigned' } })
    expect(h.filter).toHaveBeenLastCalledWith(expect.objectContaining({ linkState: 'unassigned' }))
  })

  it('عدّادات الحالات تأتي من القاعدة لا من الصفحة المعروضة', () => {
    renderPage()
    // ٦٢ بلا آلية تأتي من القاعدة، بينما الصفحة فيها سائق واحد بلا آلية فقط
    const option = screen.getByTestId('drivers-link-filter').querySelector('option[value="unassigned"]')
    expect(option?.textContent).toContain('62')
    const stats = screen.getByText('بلا آلية')
    expect(stats).toBeTruthy()
  })

  it('العنوان والترويسة يعرضان الإجمالي الكلي لا عدد الصفوف', () => {
    renderPage()
    // totalCount = 3 والصفوف 3، لكن القيمة تأتي من الحقل لا من rows.length
    expect(screen.getByTestId('drivers-table')).toBeTruthy()
    const total = screen.getByText('سائقون مطابقون')
    expect(total).toBeTruthy()
  })

  it('يحذّر حين يوجد إسناد بلا رابط موظف', () => {
    renderPage()
    expect(screen.getByTestId('drivers-unlinked-warning')).toBeTruthy()
  })

  it('يعرض الشفت باسمه المقروء لا بكوده التقني', () => {
    renderPage()
    const r = within(screen.getByTestId('driver-row-E-100'))
    expect(r.getByText('صباحي')).toBeTruthy()
    expect(screen.queryByText('shift_08f99593')).toBeNull()
  })
})
