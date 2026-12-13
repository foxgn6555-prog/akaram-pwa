import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  driverOptions: [
    { employeeId: 'e0000000-0000-0000-0000-000000000009', fullName: 'حسن كريم', employeeNumber: 'EMP-9', jobTitle: 'سائق', departmentName: 'الآليات', hasBiometric: false, employmentStatus: 'active', assignedVehicles: [] },
    { employeeId: 'e0000000-0000-0000-0000-000000000001', fullName: 'علي حسن', employeeNumber: 'EMP-1', jobTitle: 'سائق', departmentName: 'الآليات', hasBiometric: true, employmentStatus: 'active', assignedVehicles: ['DB-100'] },
  ],
  createMutate: vi.fn(),
  saveExternalDriver: vi.fn(),
  updateMutate: vi.fn(),
  assignMutate: vi.fn(),
  archiveMutate: vi.fn(),
  restoreMutate: vi.fn(),
  vehicleFilter: vi.fn(),
  vehicleIdParam: vi.fn(),
  vehicleIdParam2: vi.fn(),
  recordDeparture: vi.fn(),
  recordReturn: vi.fn(),
  areas: [
    { id: 1, name: 'أرخيته', parentSector: 'karrada', sort: 1 },
    { id: 2, name: 'الرياض', parentSector: 'karrada', sort: 2 },
    { id: 3, name: 'الواثق', parentSector: 'karrada', sort: 3 },
    { id: 4, name: 'الجادرية', parentSector: 'karrada', sort: 4 },
    { id: 5, name: 'السندباد', parentSector: 'zaafaraniya', sort: 5 },
    { id: 6, name: 'الزعفرانية', parentSector: 'zaafaraniya', sort: 6 },
    { id: 7, name: 'ديالى', parentSector: 'zaafaraniya', sort: 7 },
    { id: 8, name: 'الوليد', parentSector: 'zaafaraniya', sort: 8 },
  ],
  vehicle: {
    id: 'v1',
    vehicleName: 'كابسة نفايات',
    dbNumber: 'DB-100',
    plateNumber: 'بغداد 123',
    chassisNumber: 'CH-100',
    vehicleCategory: 'compactor_large',
    ownershipType: 'owned',
    lessorName: null,
    rentalContractNo: null,
    rentalStartDate: null,
    rentalEndDate: null,
    modelYear: 2024,
    vehicleColor: 'أبيض',
    specifications: 'سعة كبيرة',
    imagePath: 'u/v.jpg',
    imageUrl: 'https://img/v.jpg',
    shift: 'morning',
    driverName: 'علي حسن',
    driverEmployeeId: 'e0000000-0000-0000-0000-000000000001',
    driverEmployeeNumber: 'EMP-1',
    driverHasBiometric: true,
    sectorId: 1,
    areaName: 'أرخيته',
    parentSector: 'karrada',
    createdAt: '2026-09-08T08:00:00Z',
    updatedAt: '2026-09-08T08:00:00Z',
    archivedAt: null,
  },
  departure: {
    id: 'd1',
    vehicleId: 'v1',
    driverName: 'علي حسن',
    shift: 'morning',
    sectorId: 1,
    departedAt: '2026-09-08T07:30:00Z',
    arrivedAt: '2026-09-08T08:00:00Z',
    siteDepartedAt: '2026-09-08T15:00:00Z',
    returnedAt: null,
    recipientManagerId: 'm1',
    recipientManagerName: 'مسؤول أرخيته',
    arrivalNotes: null,
    siteDepartureNotes: null,
    notes: null,
    vehicleName: 'كابسة نفايات',
    dbNumber: 'DB-100',
    imagePath: 'u/v.jpg',
    areaName: 'أرخيته',
    parentSector: 'karrada',
  },
  departures: [] as Array<Record<string, unknown>>,
}))

vi.mock('@features/station-fleet/hooks', () => ({
  useStationExternalDrivers: () => ({ data: [{ id: 'ab000000-0000-0000-0000-000000000001', full_name: 'كرار المتعهد', phone: null, contractor_name: 'متعهد النقل السريع', contractor_user_id: 'c-1', license_no: null, notes: null, active: true, vehicles: [] }], isLoading: false }),
  useContractorOptions: () => ({ data: [{ user_id: 'c-1', full_name: 'متعهد النقل السريع', sector_id: 1, area_name: 'الكرادة', parent_sector: 'zaafaraniya', is_active: true, drivers_count: 1 }], isLoading: false }),
  useSaveExternalDriver: () => ({ mutate: h.saveExternalDriver, isPending: false }),
}))
vi.mock('@features/central-garage/hooks', () => ({
  useGarageAreas: () => ({ data: h.areas, isLoading: false }),
  useFleetDriverOptions: (search: string) => ({
    data: search.trim().length >= 2 ? h.driverOptions.filter((o) => o.fullName.includes(search.trim())) : [],
    isLoading: false,
  }),
  useGarageVehicles: (filter: unknown) => {
    h.vehicleFilter(filter)
    return { data: { rows: [h.vehicle], totalCount: 1 }, isLoading: false, isError: false }
  },
  useCreateGarageVehicle: () => ({ mutate: h.createMutate, isPending: false, isError: false }),
  useUpdateGarageVehicle: () => ({ mutate: h.updateMutate, isPending: false, isError: false }),
  useRestoreGarageVehicle: () => ({ mutate: h.restoreMutate, isPending: false, isError: false }),
  // 00412: خارج الخدمة — يحرّر السائق بلا أرشفة
  useSetGarageOutOfService: () => ({ mutate: h.archiveMutate, isPending: false, isError: false }),
  useReturnGarageToService: () => ({ mutate: h.restoreMutate, isPending: false, isError: false }),
  useAssignGarageDriver: () => ({ mutate: h.assignMutate, isPending: false }),
  useArchiveGarageVehicle: () => ({ mutate: h.archiveMutate, isPending: false }),
  useGarageFleetFilters: () => ({
    data: [
      { kind: 'category', value: 'dump', label: 'قلّاب', itemCount: 40, sectorId: null, shift: null },
      { kind: 'ownership', value: 'owned', label: 'ملك', itemCount: 63, sectorId: null, shift: null },
      { kind: 'ownership', value: 'rented', label: 'مؤجرة', itemCount: 26, sectorId: null, shift: null },
      { kind: 'sector', value: '8', label: 'الوليد', itemCount: 12, sectorId: 8, shift: null },
      { kind: 'shift', value: 'morning', label: 'صباحي', itemCount: 30, sectorId: null, shift: 'morning' },
      { kind: 'driver', value: 'd-1', label: 'علي', itemCount: 1, sectorId: null, shift: null },
    ],
    isLoading: false,
  }),
  useGarageDriversOverview: () => ({ data: [], isLoading: false }),
  useFleetExport: () => ({ mutate: vi.fn(), isPending: false }),
  useFleetImport: () => ({ mutate: vi.fn(), isPending: false }),
  useGarageVehicle: (id: string) => {
    h.vehicleIdParam(id)
    return { data: h.vehicle, isLoading: false, isError: false }
  },
  useEndGarageShiftAssignment: () => ({ mutate: vi.fn(), isPending: false }),
  useGarageAssignments: () => ({
    data: [
      {
        id: 'a1',
        vehicleId: 'v1',
        driverName: 'علي حسن',
        shift: 'morning',
        sectorId: 1,
        startsAt: '2026-09-08T08:00:00Z',
        endsAt: null,
        changeReason: null,
      },
    ],
    isLoading: false,
  }),
  useGarageVehicleMovements: () => ({
    data: [
      {
        id: 'm1',
        tankId: 't1',
        vehicleId: 'v1',
        movementType: 'vehicle_fill',
        quantity: -40,
        quantityBefore: 200,
        quantityAfter: 160,
        fuelType: 'hydraulic',
        unit: 'gallon',
        tankName: 'خزان الهيدروليك',
        nextRefillDate: '2026-09-20',
        notes: null,
        actorId: 'u1',
        createdAt: '2026-09-08T09:00:00Z',
      },
    ],
    isLoading: false,
  }),
  useGarageDepartures: () => ({ data: h.departures, isLoading: false }),
  useGarageDepartureDays: () => ({ data: [] }),
  useGarageDeparturesForDay: () => ({ data: h.departures, isLoading: false }),
  useRecordGarageDeparture: () => ({ mutate: h.recordDeparture, isPending: false }),
  useRecordGarageReturn: () => ({ mutate: h.recordReturn, isPending: false }),
  useGarageDispatchRecipients: () => ({ data: [] }),
  useGarageShiftAssignments: () => ({
    data: [
      {
        id: 'a1',
        vehicleId: 'v1',
        shift: 'morning',
        driverName: 'علي حسن',
        sectorId: 1,
        areaName: 'أرخيته',
        parentSector: 'karrada',
        startsAt: 'now',
        endsAt: null,
        changeReason: null,
      },
    ],
    refetch: vi.fn(),
  }),
  useGarageShiftDispatchRecipients: () => ({
    data: [{ userId: 'm1', managerName: 'مسؤول أرخيته', shift: 'morning', sectors: [1], resolution: 'direct', pickRank: 1 }],
  }),
  useRecordGarageShiftDeparture: () => ({ mutate: h.recordDeparture, isPending: false }),
  useSetGarageShiftAssignment: () => ({ mutate: h.assignMutate, isPending: false }),
}))

import VehiclesDatabasePage from '@portals/central-garage/pages/VehiclesDatabasePage'
import DriversDispatchPage from '@portals/central-garage/pages/DriversDispatchPage'
import VehicleDetailPage from '@portals/central-garage/pages/VehicleDetailPage'

beforeEach(() => {
  h.createMutate.mockReset()
  h.updateMutate.mockReset()
  h.assignMutate.mockReset()
  h.archiveMutate.mockReset()
  h.restoreMutate.mockReset()
  h.vehicleFilter.mockClear()
  h.vehicleIdParam.mockClear()
  h.recordDeparture.mockReset()
  h.recordReturn.mockReset()
  h.departures = []
  Object.defineProperty(URL, 'createObjectURL', {
    value: vi.fn(() => 'blob:preview'),
    configurable: true,
  })
  Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true })
})
const renderPage = (node: React.ReactNode, path = '/') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="*" element={node} />
      </Routes>
    </MemoryRouter>,
  )
/** يعرض صفحة التفاصيل عبر المسار الحقيقي المعتمد بارامتر vehicleId — يكشف أي اختلال في اسم البارامتر. */
const renderDetail = (managementMode = false) =>
  render(
    <MemoryRouter initialEntries={['/central-garage/vehicles-database/v1']}>
      <Routes>
        <Route
          path="/central-garage/vehicles-database/:vehicleId"
          element={<VehicleDetailPage managementMode={managementMode} />}
        />
      </Routes>
    </MemoryRouter>,
  )

describe('قاعدة بيانات آليات الكراج', () => {
  it('يعرض الآلية كتذكرة ملونة بالمعلومات الأساسية ورابط التفاصيل', () => {
    renderPage(<VehiclesDatabasePage />)
    expect(screen.getByTestId('vehicle-card-v1')).toBeInTheDocument()
    expect(screen.getByText('كابسة نفايات')).toBeInTheDocument()
    expect(screen.getByText('علي حسن')).toBeInTheDocument()
    expect(screen.getByText(/قاطع الكرادة/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /كابسة نفايات/ })).toHaveAttribute(
      'href',
      '/central-garage/vehicles-database/v1',
    )
  })

  it('يعرض قاعدة الكراج للقراءة فقط دون زر إضافة', () => {
    renderPage(<VehiclesDatabasePage />)
    expect(screen.getByText(/البيانات الأساسية للقراءة فقط/)).toBeInTheDocument()
    expect(screen.queryByTestId('open-add-vehicle')).not.toBeInTheDocument()
  })

  // 00377/00378: حقول التأجير (المؤجر/العقد/التواريخ) أُزيلت بطلب المستخدم — الملكية وحدها تكفي
  it('تدعم غرفة العمليات تصنيف الآلية والملكية، والمؤجرة تفتح سائق المتعهد بلا حقول تأجير', () => {
    renderPage(<VehiclesDatabasePage managementMode />)
    expect(screen.getByText('كابسة كبيرة')).toBeInTheDocument()
    expect(screen.getByText('آلية ذاتية')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('open-add-vehicle'))
    fireEvent.change(screen.getByTestId('vehicle-category'), { target: { value: 'tanker' } })
    fireEvent.change(screen.getByTestId('vehicle-ownership'), { target: { value: 'rented' } })
    // الملكية المؤجرة تُثبّت نوع السائق على «سائق متعهد» وتُظهر اختياره من السجل
    expect(screen.getByTestId('vehicle-ext-driver-select')).toBeInTheDocument()
    // لا حقول تأجير إطلاقاً: لا اسم مؤجر ولا رقم عقد ولا تواريخ
    expect(screen.queryByTestId('vehicle-lessor')).toBeNull()
    expect(screen.queryByTestId('vehicle-contract')).toBeNull()
    expect(screen.queryByTestId('vehicle-rental-start')).toBeNull()
    expect(screen.queryByTestId('vehicle-rental-end')).toBeNull()
  })

  it('يوفر البحث وفلاتر المنطقة والشفت دون عرض قائمة فوضوية', async () => {
    renderPage(<VehiclesDatabasePage />)
    fireEvent.change(screen.getByTestId('vehicle-search'), { target: { value: 'DB-100' } })
    fireEvent.change(screen.getByTestId('vehicle-area-filter'), { target: { value: '1' } })
    fireEvent.change(screen.getByTestId('vehicle-shift-filter'), { target: { value: 'night' } })
    await waitFor(() =>
      expect(h.vehicleFilter).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: 'DB-100', sectorId: 1, shift: 'night', pageSize: 24 }),
      ),
    )
  })

  it('تتحقق غرفة العمليات من الحقول الإلزامية (الصورة اختيارية) ثم ترسل الصورة والقاطع والشفت والسائق كموظف', async () => {
    renderPage(<VehiclesDatabasePage managementMode />)
    fireEvent.click(screen.getByTestId('open-add-vehicle'))
    fireEvent.click(screen.getByTestId('vehicle-submit'))
    expect(screen.getByText('اسم السيارة مطلوب')).toBeInTheDocument()
    // الصورة اختيارية بطلب المستخدم — لا رسالة إلزام
    expect(screen.queryByText('صورة الآلية مطلوبة')).toBeNull()
    expect(screen.getByText('اختر السائق من قائمة الموظفين')).toBeInTheDocument()
    // لا حقل اسم حر: السائق يُختار من موظفي HR فقط
    expect(screen.queryByTestId('vehicle-driver')).not.toBeNull()
    fireEvent.change(screen.getByTestId('vehicle-driver-search'), { target: { value: 'غير موجود' } })
    expect(await screen.findByTestId('vehicle-driver-empty')).toHaveTextContent('يقود آليات الشركة')
    fireEvent.change(screen.getByTestId('vehicle-driver-search'), { target: { value: 'حسن كريم' } })
    const option = await screen.findByTestId('vehicle-driver-option-EMP-9')
    expect(option).toHaveTextContent('بلا بصمة')
    fireEvent.click(option)
    expect(screen.getByTestId('vehicle-driver-selected')).toHaveTextContent('حسن كريم · EMP-9')
    fireEvent.change(screen.getByTestId('vehicle-name'), { target: { value: 'كابسة جديدة' } })
    fireEvent.change(screen.getByTestId('vehicle-db'), { target: { value: 'DB-200' } })
    fireEvent.change(screen.getByTestId('vehicle-plate'), { target: { value: 'بغداد 200' } })
    fireEvent.change(screen.getByTestId('vehicle-chassis'), { target: { value: 'CH-200' } })
    fireEvent.change(screen.getByTestId('vehicle-shift'), { target: { value: 'night' } })
    fireEvent.change(screen.getByTestId('vehicle-area'), { target: { value: '8' } })
    const file = new File(['x'], 'vehicle.png', { type: 'image/png' })
    fireEvent.change(screen.getByTestId('vehicle-image'), { target: { files: [file] } })
    fireEvent.click(screen.getByTestId('vehicle-submit'))
    expect(h.createMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        vehicleName: 'كابسة جديدة',
        dbNumber: 'DB-200',
        shift: 'night',
        sectorId: 8,
        driverEmployeeId: 'e0000000-0000-0000-0000-000000000009',
        driverExternalId: null,
        image: file,
      }),
      expect.objectContaining({ onSuccess: expect.any(Function) }),
    )
  })

  it('00375: سائق متعهد من السجل عند إضافة الآلية، مع إضافة سريعة مرتبطة بحساب متعهد', async () => {
    renderPage(<VehiclesDatabasePage managementMode />)
    fireEvent.click(screen.getByTestId('open-add-vehicle'))
    // 00377: الملكية المؤجرة تحدّد نوع السائق تلقائياً «متعهد» — لا أزرار تبديل يدوية
    fireEvent.change(screen.getByTestId('vehicle-ownership'), { target: { value: 'rented' } })
    expect(screen.queryByTestId('vehicle-driver-search')).toBeNull()
    fireEvent.click(screen.getByTestId('vehicle-submit'))
    expect(screen.getByTestId('vehicle-ext-driver-error')).toHaveTextContent('اختر سائق المتعهد')
    // إضافة سريعة: المتعهد قائمة حسابات لا نص حر
    fireEvent.click(screen.getByTestId('vehicle-ext-driver-add'))
    expect(screen.getByTestId('vehicle-ext-driver-contractor').tagName).toBe('SELECT')
    fireEvent.change(screen.getByTestId('vehicle-ext-driver-name'), { target: { value: 'سائق جديد' } })
    fireEvent.click(screen.getByTestId('vehicle-ext-driver-save'))
    expect(h.saveExternalDriver).not.toHaveBeenCalled()
    fireEvent.change(screen.getByTestId('vehicle-ext-driver-contractor'), { target: { value: 'c-1' } })
    fireEvent.click(screen.getByTestId('vehicle-ext-driver-save'))
    expect(h.saveExternalDriver).toHaveBeenCalledWith(expect.objectContaining({ fullName: 'سائق جديد', contractorUserId: 'c-1', active: true }), expect.anything())
    // الاختيار من السجل وإرسال الآلية بسائق متعهد (بلا موظف)
    fireEvent.change(screen.getByTestId('vehicle-ext-driver-select'), { target: { value: 'ab000000-0000-0000-0000-000000000001' } })
    expect(screen.getByTestId('vehicle-ext-driver-selected')).toHaveTextContent('كرار المتعهد · متعهد النقل السريع')
    fireEvent.change(screen.getByTestId('vehicle-name'), { target: { value: 'قلاب متعهد' } })
    fireEvent.change(screen.getByTestId('vehicle-db'), { target: { value: 'DB-201' } })
    fireEvent.change(screen.getByTestId('vehicle-plate'), { target: { value: 'بغداد 201' } })
    fireEvent.change(screen.getByTestId('vehicle-chassis'), { target: { value: 'CH-201' } })
    fireEvent.change(screen.getByTestId('vehicle-area'), { target: { value: '8' } })
    fireEvent.change(screen.getByTestId('vehicle-image'), { target: { files: [new File(['x'], 'v.png', { type: 'image/png' })] } })
    fireEvent.click(screen.getByTestId('vehicle-submit'))
    expect(h.createMutate).toHaveBeenCalledWith(
      expect.objectContaining({ dbNumber: 'DB-201', driverEmployeeId: null, driverExternalId: 'ab000000-0000-0000-0000-000000000001' }),
      expect.anything(),
    )
  })

  it('00377: سائق احتياطي للشفت الرئيسي + سائق شفت آخر عند الإضافة يُرسلان في drivers، ويُرفض الاحتياطي بلا سائق', async () => {
    renderPage(<VehiclesDatabasePage managementMode />)
    fireEvent.click(screen.getByTestId('open-add-vehicle'))
    fireEvent.change(screen.getByTestId('vehicle-driver-search'), { target: { value: 'علي حسن' } })
    fireEvent.click(await screen.findByTestId('vehicle-driver-option-EMP-1'))
    fireEvent.change(screen.getByTestId('vehicle-name'), { target: { value: 'كابسة بسائقين' } })
    fireEvent.change(screen.getByTestId('vehicle-db'), { target: { value: 'DB-301' } })
    fireEvent.change(screen.getByTestId('vehicle-plate'), { target: { value: 'بغداد 301' } })
    fireEvent.change(screen.getByTestId('vehicle-chassis'), { target: { value: 'CH-301' } })
    fireEvent.change(screen.getByTestId('vehicle-area'), { target: { value: '8' } })
    fireEvent.change(screen.getByTestId('vehicle-image'), { target: { files: [new File(['x'], 'v.png', { type: 'image/png' })] } })
    // احتياطي بلا سائق ⇒ رسالة ولا إرسال
    fireEvent.click(screen.getByTestId('add-backup-driver'))
    fireEvent.click(screen.getByTestId('vehicle-submit'))
    expect(screen.getByTestId('extra-driver-error-0')).toHaveTextContent('اختر السائق من قائمة الموظفين')
    expect(h.createMutate).not.toHaveBeenCalled()
    // الاحتياطي من سجل المتعهدين + سائق ليلي موظف
    fireEvent.click(screen.getByTestId('extra-driver-kind-external-0'))
    fireEvent.change(screen.getByTestId('extra-ext-driver-0-select'), { target: { value: 'ab000000-0000-0000-0000-000000000001' } })
    fireEvent.click(screen.getByTestId('add-shift-driver'))
    fireEvent.change(screen.getByTestId('extra-driver-shift-1'), { target: { value: 'night' } })
    fireEvent.change(screen.getByTestId('extra-driver-1-search'), { target: { value: 'حسن كريم' } })
    fireEvent.click(await screen.findByTestId('extra-driver-1-option-EMP-9'))
    fireEvent.click(screen.getByTestId('vehicle-submit'))
    expect(h.createMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        dbNumber: 'DB-301',
        driverEmployeeId: 'e0000000-0000-0000-0000-000000000001',
        drivers: [
          { shift: 'morning', role: 'primary', driverEmployeeId: 'e0000000-0000-0000-0000-000000000001', driverExternalId: null, sectorId: 8 },
          { shift: 'morning', role: 'backup', driverEmployeeId: null, driverExternalId: 'ab000000-0000-0000-0000-000000000001', sectorId: 8 },
          { shift: 'night', role: 'primary', driverEmployeeId: 'e0000000-0000-0000-0000-000000000009', driverExternalId: null, sectorId: 8 },
        ],
      }),
      expect.anything(),
    )
  })
})

describe('انطلاقية السائقين وتفاصيل الآلية', () => {
  it('تعرض للكراج الانطلاقية الحالية دون أدوات تعديل السائق والشفت والموقع', () => {
    renderPage(<DriversDispatchPage />)
    expect(screen.getByTestId('dispatch-row-v1')).toHaveTextContent('علي حسن')
    expect(screen.getByTestId('dispatch-row-v1')).toHaveTextContent('DB-100')
    expect(screen.queryByTestId('change-assignment-v1')).not.toBeInTheDocument()
    expect(
      screen.getByText(/تُدار بيانات السائقين والشفتات والمواقع حصراً من غرفة العمليات/),
    ).toBeInTheDocument()
  })

  it('بدون انطلاقات: يعرض «لم تسجل انطلاقاً» وزر تسجيل انطلاق من الكراج', () => {
    renderPage(<DriversDispatchPage />)
    expect(screen.getByTestId('departure-state-pending')).toBeInTheDocument()
    expect(screen.getByText('لم تنطلق بعد')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('depart-v1'))
    expect(screen.queryByTestId('departure-recipient')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('confirm-departure'))
    expect(h.recordDeparture).toHaveBeenCalledWith(
      { vehicleId: 'v1', shift: 'morning', notes: undefined, driverRole: 'primary' },
      expect.any(Object),
    )
  })

  it('انطلاقة مفتوحة: يظهر «في الميدان» وزر تسجيل عودة إلى الكراج', () => {
    h.departures = [h.departure]
    renderPage(<DriversDispatchPage />)
    expect(screen.getByTestId('departure-state-field')).toBeInTheDocument()
    expect(screen.getByTestId('dispatch-row-v1')).toHaveTextContent('في الطريق إلى الكراج')
    expect(screen.queryByTestId('depart-v1')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('return-v1'))
    expect(h.recordReturn).toHaveBeenCalledWith({ departureId: 'd1' })
    expect(screen.queryByTestId('change-assignment-v1')).not.toBeInTheDocument()
  })

  it('انطلاقة مغلقة اليوم: يعرض «عادت إلى الكراج» مع زر انطلاق جديد', () => {
    h.departures = [{ ...h.departure, returnedAt: '2026-09-08T15:30:00Z' }]
    renderPage(<DriversDispatchPage />)
    expect(screen.getByTestId('departure-state-returned')).toBeInTheDocument()
    expect(screen.getByTestId('depart-v1')).toBeInTheDocument()
  })

  it('يقفل تغيير الإسناد والأرشفة في صفحة التفاصيل أثناء وجود الآلية في الميدان', () => {
    h.departures = [h.departure]
    renderDetail(true)
    expect(screen.getByText(/الآلية في الميدان الآن/)).toBeInTheDocument()
    expect(screen.getByTestId('detail-change-assignment')).toBeDisabled()
    expect(screen.getByTestId('open-archive-vehicle')).toBeDisabled()
  })

  it('يعرض الصورة وشارة DB في بطاقة الآلية', () => {
    renderPage(<VehiclesDatabasePage />)
    expect(screen.getByTestId('vehicle-card-v1')).toHaveTextContent('DB-100')
    expect(screen.getByTestId('vehicle-card-v1').querySelector('img')).not.toBeNull()
  })

  it('20261205001100: آلية مستوردة بمسار صورة وهمي تُفتح تفاصيلها بدل رسالة «تعذر العثور»', () => {
    // الجذر المقيس: صور الاستيراد تحمل المسار الوهمي `import/no-photo` الذي لا وجود
    // له في التخزين. طلب `createSignedUrl` له كان يفشل فيُسقط `vehicle.data`
    // كاملاً، فتظهر رسالة «تعذر العثور على الآلية المطلوبة» رغم سلامة السطر.
    h.vehicle = { ...h.vehicle, imagePath: 'import/no-photo' }
    delete (h.vehicle as { imageUrl?: string }).imageUrl
    renderDetail()
    expect(screen.getByTestId('vehicle-detail-page')).toBeInTheDocument()
    expect(screen.queryByText('تعذر العثور على الآلية المطلوبة.')).toBeNull()
  })

  it('يمرر بارامتر المسار vehicleId إلى استعلام التفاصيل (عقد المسار ↔ الصفحة)', () => {
    renderDetail()
    expect(h.vehicleIdParam).toHaveBeenCalledWith('v1')
    expect(screen.getByTestId('vehicle-detail-page')).toBeInTheDocument()
  })

  it('تعرض صفحة التفاصيل والسجل والموعد التالي للتعبئة', () => {
    renderPage(<VehicleDetailPage />, '/central-garage/vehicles-database/v1')
    expect(screen.getByTestId('vehicle-detail-page')).toHaveTextContent('CH-100')
    expect(screen.getByTestId('vehicle-detail-page')).toHaveTextContent('سجل الانطلاقية')
    expect(screen.getByTestId('vehicle-detail-page')).toHaveTextContent('2026-09-20')
    expect(screen.getByTestId('vehicle-detail-page')).toHaveTextContent('غالون')
    expect(screen.getByTestId('vehicle-detail-page')).toHaveTextContent('خزان الهيدروليك')
    expect(screen.getByText('الحالي')).toBeInTheDocument()
  })

  it('يعرض تفاصيل الآلية للكراج دون أزرار تعديل أو أرشفة أو تغيير إسناد', () => {
    renderDetail()
    expect(screen.getByText('بيانات الآلية للقراءة فقط')).toBeInTheDocument()
    expect(screen.queryByTestId('open-edit-vehicle')).not.toBeInTheDocument()
    expect(screen.queryByTestId('open-archive-vehicle')).not.toBeInTheDocument()
    expect(screen.queryByTestId('detail-change-assignment')).not.toBeInTheDocument()
  })

  it('تغيير السائق من غرفة العمليات: سجل قديم بلا رابط يُعلَّم، والاختيار من موظفي HR فقط ويُرسل بهوية الموظف', async () => {
    const linked = h.vehicle
    h.vehicle = { ...linked, driverEmployeeId: null, driverEmployeeNumber: null, driverHasBiometric: null } as unknown as typeof linked
    renderPage(<VehicleDetailPage managementMode />, '/ops-room/vehicles-database/v1')
    expect(screen.getByTestId('driver-unlinked')).toHaveTextContent('غير مرتبط بموظف')
    fireEvent.click(screen.getByTestId('detail-change-assignment'))
    expect(screen.getByTestId('assignment-driver-unlinked')).toHaveTextContent('علي حسن')
    fireEvent.click(screen.getByTestId('assignment-submit'))
    expect(screen.getByText('اختر السائق من قائمة الموظفين')).toBeInTheDocument()
    expect(h.assignMutate).not.toHaveBeenCalled()
    fireEvent.change(screen.getByTestId('assignment-driver-search'), { target: { value: 'علي حسن' } })
    const option = await screen.findByTestId('assignment-driver-option-EMP-1')
    expect(option).toHaveTextContent('DB-100')
    expect(option).toHaveTextContent('بصمة')
    fireEvent.click(option)
    fireEvent.change(screen.getByTestId('assignment-reason'), { target: { value: 'ربط السجل القديم' } })
    fireEvent.click(screen.getByTestId('assignment-submit'))
    expect(h.assignMutate).toHaveBeenCalledWith(
      expect.objectContaining({ vehicleId: 'v1', driverEmployeeId: 'e0000000-0000-0000-0000-000000000001', shift: 'morning', sectorId: 1, reason: 'ربط السجل القديم' }),
      expect.any(Object),
    )
    h.vehicle = linked
  })

  it('تعدل غرفة العمليات بيانات الآلية الأساسية دون تغيير الإسناد التاريخي', () => {
    renderPage(<VehicleDetailPage managementMode />, '/ops-room/vehicles-database/v1')
    fireEvent.click(screen.getByTestId('open-edit-vehicle'))
    expect(screen.getByTestId('edit-vehicle-db')).toHaveValue('DB-100')
    fireEvent.change(screen.getByTestId('edit-vehicle-name'), { target: { value: 'كابسة محدثة' } })
    fireEvent.change(screen.getByTestId('edit-vehicle-db'), { target: { value: 'DB-101' } })
    fireEvent.click(screen.getByTestId('edit-vehicle-submit'))
    expect(h.updateMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'v1',
        vehicleName: 'كابسة محدثة',
        dbNumber: 'DB-101',
        plateNumber: 'بغداد 123',
        chassisNumber: 'CH-100',
      }),
      expect.objectContaining({ onSuccess: expect.any(Function) }),
    )
  })

  it('لا تسمح غرفة العمليات بالأرشفة بلا سبب كاف وترسل السبب عند اكتماله', () => {
    renderPage(<VehicleDetailPage managementMode />, '/ops-room/vehicles-database/v1')
    fireEvent.click(screen.getByTestId('open-archive-vehicle'))
    expect(screen.getByTestId('archive-submit')).toBeDisabled()
    fireEvent.change(screen.getByTestId('archive-reason'), {
      target: { value: 'خروج الآلية من الخدمة' },
    })
    expect(screen.getByTestId('archive-submit')).toBeEnabled()
    fireEvent.click(screen.getByTestId('archive-submit'))
    expect(h.archiveMutate).toHaveBeenCalledWith(
      { vehicleId: 'v1', reason: 'خروج الآلية من الخدمة' },
      expect.objectContaining({ onSuccess: expect.any(Function) }),
    )
  })
})
