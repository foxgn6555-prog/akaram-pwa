/** صفحة إنشاء المستخدم: تحقق Zod + بناء الطلب الصحيح + تحذير الصلاحية العالية */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'

const mockNavigate = vi.fn()
const mockMutateAsync = vi.fn()

vi.mock('react-router', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return { ...actual, useNavigate: () => mockNavigate }
})

vi.mock('@features/user-management', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    useCreateUser: () => ({ mutateAsync: mockMutateAsync, isPending: false }),
    // 00377: قائمة المستخدمين تُستعمل لاستبعاد الموظفين المرتبطين من المنتقي
    useUsers: () => ({ data: [], isLoading: false }),
  }
})

vi.mock('@features/departments', () => ({
  useDepartments: () => ({
    data: [{ id: 'd1', name: 'تقنية المعلومات', code: 'IT', parent_id: null, is_active: true }],
  }),
}))

// 00377: منتقي ربط الموظف القائم يحتاج قائمة موظفي HR (بلا QueryClient في هذا الاختبار)
vi.mock('@features/hr', () => ({
  useHrEmployees: () => ({
    data: [
      { id: 'e96', employee_number: '96', full_name: 'علي حسين عباس', job_title: null, phone: null, department_id: null, department_name: null, branch_id: null, branch_name: null, employment_status: 'active', contract_type: 'permanent', hire_date: '2026-01-01', terminated_at: null, biometric_pin: null, photo_path: null, shift_id: null, shift_name: null, salary_status: 'defined' },
      { id: 'e94', employee_number: '94', full_name: 'كرار ثائر', job_title: null, phone: null, department_id: null, department_name: null, branch_id: null, branch_name: null, employment_status: 'active', contract_type: 'permanent', hire_date: '2026-01-01', terminated_at: null, biometric_pin: null, photo_path: null, shift_id: null, shift_name: null, salary_status: 'defined' },
    ],
  }),
}))

vi.mock('@features/sector', () => ({
  useSectors: () => ({
    data: [
      { id: 1, code: 'S1', name: 'أرخيته', sort: 1, parent_sector: 'karrada' },
      { id: 2, code: 'S2', name: 'الرياض', sort: 2, parent_sector: 'karrada' },
      { id: 3, code: 'S3', name: 'الواثق', sort: 3, parent_sector: 'karrada' },
      { id: 4, code: 'S4', name: 'الجادرية', sort: 4, parent_sector: 'karrada' },
      { id: 5, code: 'S5', name: 'السندباد', sort: 5, parent_sector: 'zaafaraniya' },
      { id: 6, code: 'S6', name: 'الزعفرانية', sort: 6, parent_sector: 'zaafaraniya' },
      { id: 7, code: 'S7', name: 'ديالى', sort: 7, parent_sector: 'zaafaraniya' },
      { id: 8, code: 'S8', name: 'الوليد', sort: 8, parent_sector: 'zaafaraniya' },
    ],
  }),
  SHIFT_LABELS: { morning: 'الشفت الصباحي', evening: 'الشفت المسائي', night: 'الشفت الليلي' },
}))

vi.mock('@features/contractors/hooks', () => ({
  useContractorManagerOptions: () => ({
    data: [
      { user_id: 'm1', full_name: 'مسؤول الكرادة', shift: 'morning', sectors: [1, 2], contractors: 0, areas: [{ id: 1, name: 'أرخيته', parent_sector: 'karrada', taken_by: null }, { id: 2, name: 'الرياض', parent_sector: 'karrada', taken_by: 'متعهد آخر' }] },
      { user_id: 'm2', full_name: 'مسؤول الزعفرانية', shift: 'evening', sectors: [5], contractors: 0, areas: [{ id: 5, name: 'السندباد', parent_sector: 'zaafaraniya', taken_by: null }] },
    ],
  }),
}))

import CreateUser from '@portals/it/pages/UserManagement/CreateUser'

function renderPage() {
  return render(
    <MemoryRouter>
      <CreateUser />
    </MemoryRouter>,
  )
}

const FILL = async (): Promise<void> => {
  const user = userEvent.setup()
  await user.type(screen.getByLabelText('البريد الإلكتروني'), 'new@akram.iq')
  await user.type(screen.getByLabelText('الاسم الكامل'), 'علي حسن محمد')
  await user.type(screen.getByLabelText('كلمة المرور المبدئية'), 'Passw0rd12')
  await user.type(screen.getByLabelText('الرقم الوظيفي'), 'EMP-099')
}

describe('CreateUser — إنشاء مستخدم', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockMutateAsync.mockResolvedValue({ user_id: 'uid-1' })
  })

  it('حساب متعهد (الدور الافتراضي): يلزم مسؤول قسم؛ مسؤول بمنطقة واحدة → المنطقة تلقائياً وتُرسل في الحمولة', async () => {
    renderPage()
    await FILL()
    expect(screen.getByTestId('contractor-assignment')).toBeInTheDocument()
    await userEvent.click(screen.getByTestId('create-submit'))
    await waitFor(() => expect(screen.getAllByRole('alert').length).toBeGreaterThan(0))
    expect(mockMutateAsync).not.toHaveBeenCalled()
    await userEvent.selectOptions(screen.getByTestId('contractor-manager'), 'm2')
    expect(screen.getByTestId('contractor-area-auto')).toHaveTextContent('السندباد')
    await userEvent.click(screen.getByTestId('create-submit'))
    await waitFor(() => {
      expect(mockMutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({ email: 'new@akram.iq', role: 'employee', employee_number: 'EMP-099', contractor_manager_id: 'm2', contractor_sector_id: 5 }),
      )
    })
  })

  it('مسؤول القاطع: يلزم قاطع واحد على الأقل + رقم وظيفي؛ يمكن اختيار القاطعين معاً', async () => {
    renderPage()
    await FILL()
    await userEvent.selectOptions(screen.getByTestId('create-role'), 'admin_ops')
    expect(screen.getByTestId('sector-manager-assignment')).toBeInTheDocument()
    await userEvent.click(screen.getByTestId('create-submit'))
    await waitFor(() => expect(screen.getAllByRole('alert').length).toBeGreaterThan(0))
    expect(mockMutateAsync).not.toHaveBeenCalled()
    await userEvent.click(screen.getByTestId('sm-parent-karrada'))
    await userEvent.click(screen.getByTestId('sm-parent-zaafaraniya'))
    await userEvent.click(screen.getByTestId('create-submit'))
    await waitFor(() => expect(mockMutateAsync).toHaveBeenCalledWith(expect.objectContaining({ role: 'admin_ops', employee_number: 'EMP-099', sector_manager_parent_sectors: ['karrada', 'zaafaraniya'] })))
  })

  it('العمليات الميدانية (00161): يلزم رقم وظيفي ولا يلزم قاطع أو مسؤول قسم', async () => {
    renderPage()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('البريد الإلكتروني'), 'fo@akram.iq')
    await user.type(screen.getByLabelText('الاسم الكامل'), 'قائد العمليات الميدانية')
    await user.type(screen.getByLabelText('كلمة المرور المبدئية'), 'Passw0rd12')
    await user.selectOptions(screen.getByTestId('create-role'), 'field_ops')
    expect(screen.queryByTestId('sector-manager-assignment')).toBeNull()
    await user.click(screen.getByTestId('create-submit'))
    await waitFor(() => expect(screen.getAllByRole('alert').length).toBeGreaterThan(0))
    expect(mockMutateAsync).not.toHaveBeenCalled()
    await user.type(screen.getByLabelText('الرقم الوظيفي'), 'EMP-500')
    await user.click(screen.getByTestId('create-submit'))
    await waitFor(() => expect(mockMutateAsync).toHaveBeenCalledWith(expect.objectContaining({ role: 'field_ops', employee_number: 'EMP-500' })))
  })

  it('مسؤول بأكثر من منطقة: يجب اختيار منطقة، والمنطقة المشغولة بمتعهد معطلة', async () => {
    renderPage()
    await FILL()
    await userEvent.selectOptions(screen.getByTestId('contractor-manager'), 'm1')
    expect(screen.getByTestId('contractor-area-2')).toBeDisabled()
    await userEvent.click(screen.getByTestId('create-submit'))
    await waitFor(() => expect(mockMutateAsync).not.toHaveBeenCalled())
    await userEvent.click(screen.getByTestId('contractor-area-1'))
    await userEvent.click(screen.getByTestId('create-submit'))
    await waitFor(() => expect(mockMutateAsync).toHaveBeenCalledWith(expect.objectContaining({ contractor_manager_id: 'm1', contractor_sector_id: 1 })))
  })

  it('يرفض كلمة مرور بلا أرقام — بلا اتصال', async () => {
    renderPage()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('البريد الإلكتروني'), 'new@akram.iq')
    await user.type(screen.getByLabelText('الاسم الكامل'), 'علي حسن')
    await user.type(screen.getByLabelText('كلمة المرور المبدئية'), 'Abcdefgh')
    await user.click(screen.getByTestId('create-submit'))

    await waitFor(() => {
      expect(screen.getAllByRole('alert').length).toBeGreaterThan(0)
    })
    expect(mockMutateAsync).not.toHaveBeenCalled()
  })

  it('يظهر تحذير الصلاحية العالية عند اختيار الإدارة العليا', async () => {
    renderPage()
    const user = userEvent.setup()
    await user.selectOptions(screen.getByTestId('create-role'), 'super_admin')
    expect(screen.getByRole('note')).toHaveTextContent('صلاحية مرتفعة')
  })

  it('لا تحذير للدور العادي', () => {
    renderPage()
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })

  it('يلزم حساب الكراج بقاطع ويرسله ضمن طلب الإنشاء', async () => {
    renderPage()
    const user = userEvent.setup()
    await user.selectOptions(screen.getByTestId('create-role'), 'central_garage_officer')
    await FILL()
    await user.selectOptions(screen.getByTestId('garage-parent-sector'), 'zaafaraniya')
    await user.click(screen.getByTestId('create-submit'))
    await waitFor(() =>
      expect(mockMutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          role: 'central_garage_officer',
          garage_parent_sector: 'zaafaraniya',
        }),
      ),
    )
  })

  it('يرسل بيانات مسؤول القسم بالشفت الافتراضي والقواطع المختارة', async () => {
    renderPage()
    const user = userEvent.setup()
    await user.selectOptions(screen.getByTestId('create-role'), 'department_manager')
    await FILL()
    await user.click(screen.getByText('أرخيته'))
    await user.click(screen.getByText('الرياض'))
    await user.click(screen.getByTestId('create-submit'))

    await waitFor(() => {
      expect(mockMutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          role: 'department_manager',
          manager_shift: 'morning',
          manager_sectors: [1, 2],
        }),
      )
    })
  })

  it('يعرض قاطعي الكرادة والزعفرانية ومناطقهما الثماني', async () => {
    renderPage()
    await userEvent.selectOptions(screen.getByTestId('create-role'), 'department_manager')
    expect(screen.getByRole('heading', { name: 'قاطع الكرادة' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'قاطع الزعفرانية' })).toBeInTheDocument()
    for (const area of [
      'أرخيته',
      'الرياض',
      'الواثق',
      'الجادرية',
      'السندباد',
      'الزعفرانية',
      'ديالى',
      'الوليد',
    ]) {
      expect(screen.getByText(area)).toBeInTheDocument()
    }
  })

  it('يسمح باختيار جميع القواطع والمناطق الثماني دفعة واحدة', async () => {
    renderPage()
    const user = userEvent.setup()
    await user.selectOptions(screen.getByTestId('create-role'), 'department_manager')
    await FILL()
    await user.click(screen.getByText('اختيار جميع القواطع والمناطق'))
    await user.click(screen.getByTestId('create-submit'))
    await waitFor(() =>
      expect(mockMutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          manager_sectors: [1, 2, 3, 4, 5, 6, 7, 8],
        }),
      ),
    )
  })

  it('يرفض مسؤول قسم بلا مناطق — بلا اتصال وبلا شفت وهمي', async () => {
    renderPage()
    const user = userEvent.setup()
    await user.selectOptions(screen.getByTestId('create-role'), 'department_manager')
    await FILL()
    await user.click(screen.getByTestId('create-submit'))

    await waitFor(() => {
      expect(screen.getByText('اختر منطقة واحدة على الأقل')).toBeInTheDocument()
    })
    expect(mockMutateAsync).not.toHaveBeenCalled()
  })

  it('لا ينتقل بعيداً عند فشل الإنشاء — تبقى الصفحة والبيانات', async () => {
    mockMutateAsync.mockRejectedValueOnce(new Error('EMAIL_TAKEN'))
    renderPage()
    await FILL()
    await userEvent.selectOptions(screen.getByTestId('contractor-manager'), 'm2')
    await userEvent.click(screen.getByTestId('create-submit'))

    await waitFor(() => {
      expect(mockMutateAsync).toHaveBeenCalled()
    })
    expect(mockNavigate).not.toHaveBeenCalled()
    expect(screen.getByLabelText('البريد الإلكتروني')).toHaveValue('new@akram.iq')
  })
})
