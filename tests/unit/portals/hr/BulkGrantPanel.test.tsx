/** المهمة ٣٧ · لوحة المنح الجماعي (20261211000300) — نطاقات الاختيار والمعاينة والاستثناء */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const mockPreview = vi.fn()
const mockGrant = vi.fn()

vi.mock('@features/departments', () => ({
  useDepartments: () => ({
    data: [
      { id: 'd1', name: 'غرفة العمليات', code: 'OPS', parent_id: null, is_active: true },
      { id: 'd2', name: 'وردية أ', code: 'OPS-A', parent_id: 'd1', is_active: true },
    ],
  }),
}))

vi.mock('@features/hr', () => ({
  useBulkGrantPreview: (f: { employeeIds?: string[] | null; excludeIds?: string[] | null }, enabled: boolean) => {
    if (enabled) mockPreview(f)
    // يحاكي ترشيح الدالة الحقيقية: employeeIds ثم استثناء excludeIds
    const rows = !enabled ? []
      : ROWS.filter((r) => !f.employeeIds || f.employeeIds.includes(r.employee_id))
            .filter((r) => !f.excludeIds || !f.excludeIds.includes(r.employee_id))
    return { data: rows, isLoading: false }
  },
  useBulkGrant: () => ({ mutate: mockGrant, isPending: false }),
  useHrEmployees: () => ({ data: EMPLOYEES }),
  useHrJobTitles: () => ({ data: [{ id: 'j1', name: 'فني', code: 'T', department_id: 'd1', department_name: 'غرفة العمليات', drives_vehicles: false, is_active: true, employees_active: 3 }] }),
  useHrShifts: () => ({ data: [{ id: 's1', name: 'صباحي', start_time: '08:00:00', end_time: '16:00:00', is_active: true }] }),
}))

const ROWS = [
  { employee_id: 'e1', employee_number: 'E-1', full_name: 'علي حسن', department_name: 'غرفة العمليات', shift_name: 'صباحي', current_grant: 30, has_grant: true },
  { employee_id: 'e2', employee_number: 'E-2', full_name: 'سعد كريم', department_name: 'غرفة العمليات', shift_name: null, current_grant: 0, has_grant: false },
]
const EMPLOYEES = [
  { id: 'e1', employee_number: 'E-1', full_name: 'علي حسن' },
  { id: 'e2', employee_number: 'E-2', full_name: 'سعد كريم' },
]

import { BulkGrantPanel } from '../../../../src/portals/hr/components/leaves/BulkGrantPanel'

describe('BulkGrantPanel — المنح الجماعي', () => {
  beforeEach(() => { mockPreview.mockReset(); mockGrant.mockReset() })

  it('لا تستدعي المعاينة قبل اختيار نطاق', async () => {
    render(<BulkGrantPanel year={2026} />)
    expect(screen.getByTestId('bulk-grant-panel')).toBeInTheDocument()
    await waitFor(() => expect(mockPreview).not.toHaveBeenCalled())
  })

  it('القسم الافتراضي ١٢ يوماً ويعرض المعاينة بعد الاختيار', async () => {
    const user = userEvent.setup()
    render(<BulkGrantPanel year={2026} />)
    expect(screen.getByTestId('bulk-days')).toHaveValue(12)
    await user.selectOptions(screen.getByTestId('bulk-department'), 'd1')
    await waitFor(() => expect(mockPreview).toHaveBeenCalled())
    expect(mockPreview).toHaveBeenCalledWith(expect.objectContaining({ year: 2026, departmentId: 'd1', employeeIds: null }))
    expect(await screen.findByTestId('bulk-exclude-E-1')).toBeInTheDocument()
    expect(screen.getByTestId('bulk-apply')).toHaveTextContent('تطبيق على 2 موظفاً')
  })

  it('يعرض القسم الفرعي تحت القسم الأب', async () => {
    const user = userEvent.setup()
    render(<BulkGrantPanel year={2026} />)
    await user.selectOptions(screen.getByTestId('bulk-department'), 'd1')
    expect(await screen.findByText(/يشمل 1 قسماً فرعياً/)).toBeInTheDocument()
  })

  it('استثناء فرد يزيله من نطاق التطبيق', async () => {
    const user = userEvent.setup()
    render(<BulkGrantPanel year={2026} />)
    await user.selectOptions(screen.getByTestId('bulk-department'), 'd1')
    await screen.findByTestId('bulk-exclude-E-2')
    await user.click(screen.getByTestId('bulk-exclude-E-2'))
    await waitFor(() => {
      const last = mockPreview.mock.calls.at(-1)?.[0]
      expect(last?.excludeIds).toEqual(['e2'])
    })
  })

  it('نمط الإضافة يراكم على الرصيد الحالي، والتعيين يستبدله', async () => {
    const user = userEvent.setup()
    render(<BulkGrantPanel year={2026} />)
    await user.selectOptions(screen.getByTestId('bulk-department'), 'd1')
    await screen.findByTestId('bulk-mode-add')
    // تعيين: الكل = 12
    expect(screen.getByTestId('bulk-apply')).toHaveTextContent('تطبيق على 2 موظفاً')
    await user.click(screen.getByTestId('bulk-mode-add'))
    // إضافة: e1 = 30 + 12 = 42، e2 = 0 + 12 = 12 ⇒ 54
    await waitFor(() => expect(screen.getByText(/المجموع بعد التطبيق 54.00/)).toBeInTheDocument())
  })

  it('ينادي المنح بالنمط والمقدار المختارين', async () => {
    const user = userEvent.setup()
    render(<BulkGrantPanel year={2026} />)
    await user.selectOptions(screen.getByTestId('bulk-department'), 'd1')
    await screen.findByTestId('bulk-apply')
    await user.click(screen.getByTestId('bulk-apply'))
    await waitFor(() => expect(mockGrant).toHaveBeenCalled())
    // فصل الحقول لتفادي noUncheckedIndexedAccess و toHaveBeenCalledWith الصارم
    const grantArg = mockGrant.mock.calls.at(-1)?.[0]
    expect(grantArg).toMatchObject({ year: 2026, departmentId: 'd1', days: 12, mode: 'set' })
  })

  it('نطاق الأفراد يتطلب اختيار موظف واحد على الأقل', async () => {
    const user = userEvent.setup()
    render(<BulkGrantPanel year={2026} />)
    await user.click(screen.getByTestId('bulk-scope-people'))
    expect(screen.getByTestId('bulk-apply')).toBeDisabled()
    await user.click(screen.getByTestId('bulk-pick-E-2'))
    await waitFor(() => expect(screen.getByTestId('bulk-apply')).toHaveTextContent('تطبيق على 1 موظفاً'))
    expect(mockPreview.mock.calls.at(-1)?.[0]).toMatchObject({ employeeIds: ['e2'], departmentId: null })
  })

  it('نطاق الشفت يمرر shiftId لا departmentId', async () => {
    const user = userEvent.setup()
    render(<BulkGrantPanel year={2026} />)
    await user.click(screen.getByTestId('bulk-scope-shift'))
    await user.selectOptions(screen.getByTestId('bulk-shift'), 's1')
    await waitFor(() => {
      const last = mockPreview.mock.calls.at(-1)?.[0]
      expect(last).toMatchObject({ shiftId: 's1', departmentId: null, jobTitleId: null })
    })
  })
})
