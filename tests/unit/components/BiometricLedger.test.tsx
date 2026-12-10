/** بوابة الموارد البشرية · دفتر البصمة: الفلاتر + الإحصاءات + غير المطابَقين + الربط + اشتقاق الحضور */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
/*
 * اليوم بيوم بغداد لا بيوم UTC — نفس مصدر الحقيقة الذي يستخدمه التطبيق
 * (`baghdadDayKey`). بلا هذا، تفشل هذه الاختبارات بين 21:00 و24:00 UTC
 * لأن بغداد (UTC+3) تكون قد دخلت اليوم التالي: الاختبار يحسب 12/10
 * والشاشة تعرض 12/11 ⇒ فشل كاذب لا علاقة له بالكود. رُصد فعلياً في CI
 * الساعة 23:30 UTC (02:30 بغداد).
 */
const baghdadToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baghdad' }).format(new Date())

import { MemoryRouter } from 'react-router'
import userEvent from '@testing-library/user-event'

const mockPunches = vi.fn()
const mockLink = vi.fn()
const mockDerive = vi.fn()
const mockEmployees = vi.fn()
const lastFilters: { value?: unknown } = {}

vi.mock('@features/integrations', async () => {
  const types = await import('@features/integrations/types')
  return {
    BIOMETRIC_MODE_LABELS: types.BIOMETRIC_MODE_LABELS,
    useDevices: () => ({ data: [
      { id: 'd1', serial_number: 'ZK-001', name: 'بصمة المدخل', mode: 'adms_push' },
      { id: 'd2', serial_number: 'API-01', name: 'تطبيق البصمة', mode: 'app_api_pull' },
    ] }),
    useBiometricPunches: (filters: unknown) => { lastFilters.value = filters; return mockPunches() },
    useLinkBiometricPin: () => ({ mutate: mockLink, isPending: false }),
    useDeriveAttendance: () => ({ mutate: mockDerive, isPending: false }),
  }
})
vi.mock('@features/hr', () => ({ useHrEmployees: (f: unknown) => { lastEmployeeFilters.value = f; return mockEmployees() } }))
const lastEmployeeFilters: { value?: unknown } = {}
const EMPLOYEES = [
  { id: 'e1', full_name: 'أحمد علي', employee_number: '7001', biometric_pin: '7001' },
  { id: 'e2', full_name: 'سارة حسن', employee_number: '7002', biometric_pin: null },
]

import BiometricLedger from '@portals/hr/pages/Biometric/BiometricLedger'

const PUNCHES = [
  { id: 'p1', device_serial: 'ZK-001', pin: '7001', employee_id: 'e1', employee_name: 'أحمد علي', employee_number: '7001',
    punched_at: '2026-09-24T05:02:00Z', direction: 'in', person_name: null, method: 'adms_push' },
  { id: 'p2', device_serial: 'ZK-001', pin: '7001', employee_id: 'e1', employee_name: 'أحمد علي', employee_number: '7001',
    punched_at: '2026-09-24T12:31:00Z', direction: 'out', person_name: null, method: 'adms_push' },
  { id: 'p3', device_serial: 'API-01', pin: '9999', employee_id: null, employee_name: null, employee_number: null,
    punched_at: '2026-09-24T05:11:00Z', direction: 'in', person_name: 'مجهول', method: 'app_api_pull', device_user_name: null },
  { id: 'p5', device_serial: 'ZK-001', pin: '8102', employee_id: null, employee_name: null, employee_number: null,
    punched_at: '2026-09-24T05:15:00Z', direction: 'in', person_name: null, method: 'adms_push', device_user_name: 'سارة حسن' },
  { id: 'p4', device_serial: 'API-01', pin: '555', employee_id: 'e2', employee_name: 'سارة حسن', employee_number: '7002',
    punched_at: '2026-09-24T05:20:00Z', direction: 'unknown', person_name: null, method: 'lan_pull' },
]

describe('BiometricLedger — دفتر البصمة (HR)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockPunches.mockReturnValue({ data: PUNCHES, isLoading: false })
    mockEmployees.mockReturnValue({ data: EMPLOYEES, isLoading: false, error: null })
  })

  it('يعرض الإحصاءات المشتقة من البصمات المعروضة', () => {
    render(<MemoryRouter><BiometricLedger /></MemoryRouter>)
    expect(screen.getByTestId('ledger-stat-total')).toHaveTextContent('5')
    expect(screen.getByTestId('ledger-stat-people')).toHaveTextContent('4')
    expect(screen.getByTestId('ledger-stat-in')).toHaveTextContent('3')
    expect(screen.getByTestId('ledger-stat-out')).toHaveTextContent('1')
    expect(screen.getByTestId('ledger-stat-unmatched')).toHaveTextContent('2')
  })

  it('يعرض كل بصمة بالاتجاه والموظف والطريقة ويميّز غير المطابَق', () => {
    render(<MemoryRouter><BiometricLedger /></MemoryRouter>)
    const table = screen.getByTestId('ledger-table')
    expect(within(table).getByTestId('punch-row-p1')).toHaveTextContent('دخول')
    expect(within(table).getByTestId('punch-row-p1')).toHaveTextContent('أحمد علي')
    expect(within(table).getByTestId('punch-row-p2')).toHaveTextContent('خروج')
    expect(within(table).getByTestId('punch-row-p4')).toHaveTextContent('غير محدد')
    expect(within(table).getByTestId('punch-row-p4')).toHaveTextContent('شبكة داخلية')
    expect(within(table).getByTestId('punch-unmatched-p3')).toHaveTextContent('غير مطابَق · مجهول')
    expect(within(table).queryByTestId('punch-link-p1')).not.toBeInTheDocument()
    expect(within(table).getByTestId('punch-link-p3')).toBeInTheDocument()
  })

  it('الفلاتر تُمرَّر إلى الاستعلام (اليوم افتراضياً، PIN، المصدر، غير المطابَقين فقط)', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter><BiometricLedger /></MemoryRouter>)
    const today = baghdadToday()
    expect(lastFilters.value).toMatchObject({ from: today, to: today, pin: null, deviceId: null, unmatchedOnly: false })
    await user.type(screen.getByTestId('ledger-pin'), '7001')
    await user.selectOptions(screen.getByTestId('ledger-device'), 'd2')
    await user.click(screen.getByTestId('ledger-unmatched-only'))
    expect(lastFilters.value).toMatchObject({ pin: '7001', deviceId: 'd2', unmatchedOnly: true })
  })

  it('ربط PIN غير مطابَق بموظف يستدعي الربط بالقيم الصحيحة', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter><BiometricLedger /></MemoryRouter>)
    await user.click(screen.getByTestId('punch-link-p3'))
    const form = screen.getByTestId('link-form-9999')
    expect(within(form).getByTestId('link-save')).toBeDisabled()
    expect(lastEmployeeFilters.value).toMatchObject({ status: 'active' })
    expect(within(form).getByTestId('link-employee')).toHaveTextContent('له رقم بصمة 7001')
    await user.selectOptions(within(form).getByTestId('link-employee'), 'e2')
    await user.click(within(form).getByTestId('link-save'))
    expect(mockLink).toHaveBeenCalledWith({ pin: '9999', employeeId: 'e2' }, expect.anything())
  })

  it('اشتقاق الحضور يستدعي الدالة بالتاريخ المختار', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter><BiometricLedger /></MemoryRouter>)
    const date = screen.getByTestId('derive-date') as HTMLInputElement
    await user.clear(date)
    await user.type(date, '2026-09-20')
    await user.click(screen.getByTestId('derive-run'))
    expect(mockDerive).toHaveBeenCalledWith('2026-09-20')
  })

  it('اسم المستخدم كما سجّله الجهاز (OPERLOG) يظهر لغير المطابَق ويُقترح في نموذج الربط', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter><BiometricLedger /></MemoryRouter>)
    const row = screen.getByTestId('punch-unmatched-p5')
    expect(row).toHaveTextContent('غير مطابَق · سارة حسن')
    expect(row).toHaveTextContent('اسمه على الجهاز')
    await user.click(screen.getByTestId('punch-link-p5'))
    const form = screen.getByTestId('link-form-8102')
    expect(within(form).getByTestId('link-search')).toHaveValue('سارة حسن')
    expect(form).toHaveTextContent('«سارة حسن» على الجهاز')
  })

  it('حالة فارغة عند غياب البصمات', () => {
    mockPunches.mockReturnValue({ data: [], isLoading: false })
    render(<MemoryRouter><BiometricLedger /></MemoryRouter>)
    expect(screen.getByText('لا بصمات في هذا النطاق')).toBeInTheDocument()
  })

  it('عند عدم وجود موظفين في النظام يظهر تنبيه واضح مع رابط إضافة الموظف بدل قائمة فارغة صامتة', async () => {
    mockEmployees.mockReturnValue({ data: [], isLoading: false, error: null })
    const user = userEvent.setup()
    render(<MemoryRouter><BiometricLedger /></MemoryRouter>)
    await user.click(screen.getByTestId('punch-link-p3'))
    const form = screen.getByTestId('link-form-9999')
    // الاسم من الجهاز يُقترح في البحث → رسالة «لا موظف بهذا الاسم»؛ بعد مسح البحث → «لا يوجد موظفون» مع رابط الإضافة
    expect(within(form).getByTestId('link-no-employees')).toHaveTextContent('لا موظف بهذا الاسم')
    await user.clear(within(form).getByTestId('link-search'))
    const hint = within(form).getByTestId('link-no-employees')
    expect(hint).toHaveTextContent('لا يوجد موظفون مسجّلون بعد')
    expect(within(hint).getByRole('link')).toHaveAttribute('href', '/hr/employees')
    expect(within(form).getByTestId('link-save')).toBeDisabled()
  })

  it('00175: الوصول بـ ?pin= من وحدة غير المطابقين يعبّئ فلتر PIN مسبقاً', () => {
    render(<MemoryRouter initialEntries={['/hr/biometric?pin=901']}><BiometricLedger /></MemoryRouter>)
    expect(screen.getByTestId('ledger-pin')).toHaveValue('901')
  })
})
