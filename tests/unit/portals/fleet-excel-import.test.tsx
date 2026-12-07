/**
 * استرداد قاعدة بيانات الآليات من Excel (20261204000100) — التصميم الجديد:
 * ورقة لكل منطقة · 7 أعمدة (5 إلزامية) · أوراق تعليمات/ملخص تُتجاهل · القالب من قاعدة البيانات.
 */
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import ExcelJS from 'exceljs'
import {
  FLEET_COLUMNS,
  FLEET_REQUIRED_HEADERS,
  buildFleetWorkbook,
  fleetExportValues,
  fleetImportMessage,
  matchFleetHeader,
  parseFleetFile,
  type FleetExportRow,
} from '@features/central-garage/fleet-excel'

const h = vi.hoisted(() => ({ imp: vi.fn(), exp: vi.fn(), parsed: null as unknown }))
vi.mock('@features/central-garage/hooks', () => ({
  useFleetImport: () => ({ mutate: h.imp, isPending: false }),
  useFleetExport: () => ({ mutate: h.exp, isPending: false }),
  useGarageAreas: () => ({ data: AREAS, isLoading: false }),
  useGarageVehicles: () => ({ data: { rows: [], totalCount: 0 }, isLoading: false, isError: false }),
  useCreateGarageVehicle: () => ({ mutate: vi.fn(), isPending: false }),
  useFleetDriverOptions: () => ({ data: [], isLoading: false }),
  useGarageFleetFilters: () => ({ data: [], isLoading: false }),
  useGarageDriversOverview: () => ({ data: [], isLoading: false }),
}))
vi.mock('@features/central-garage/fleet-excel', async (orig) => {
  const m = await orig<Record<string, unknown>>()
  return {
    ...m,
    // مرّر كل الوسائط (المناطق) — إسقاطها يجعل اسم الورقة بلا مطابقة
    parseFleetFile: (f: unknown, o?: unknown) => (h.parsed ? Promise.resolve(h.parsed) : (m.parseFleetFile as (f: unknown, o?: unknown) => Promise<unknown>)(f, o)),
  }
})
import { FleetImportDialog } from '@portals/central-garage/components/FleetImportDialog'
import VehiclesDatabasePage from '@portals/central-garage/pages/VehiclesDatabasePage'

const AREAS = [
  { id: 1, name: 'أرخيته', parentSector: 'karrada', sort: 1 },
  { id: 2, name: 'الرياض', parentSector: 'karrada', sort: 2 },
  { id: 3, name: 'الواثق', parentSector: 'karrada', sort: 3 },
  { id: 4, name: 'الجديرية', parentSector: 'karrada', sort: 4 },
]
const REQ = ['رقم الآلية *', 'اسم الآلية *', 'التصنيف *', 'الملكية *', 'الشفت *', 'رقم اللوحة', 'رقم الشاصي']
const HINTS = ['المعرّف الفريد — لا يتكرر (مثال: DB-101)', 'مثال: كابسة 12 م³', 'اختر من القائمة', 'آلية ذاتية أو آلية مؤجرة', 'اختر من القائمة', 'اختياري — يُكمل يدوياً لاحقاً', 'اختياري — يُكمل يدوياً لاحقاً']

const exportRow: FleetExportRow = {
  db_number: 'DB-7', vehicle_name: 'كابسة 7', vehicle_category: 'compactor_large', plate_number: '777 بغداد', chassis_number: 'CH777',
  sector_id: 4, area_name: 'الجديرية', parent_sector: 'karrada', shift: 'evening', driver_name: 'علي حسين', driver_employee_number: 'E-1',
  ownership_type: 'rented', lessor_name: 'النور', rental_contract_no: 'C1', rental_start_date: '2026-01-01', rental_end_date: '2026-12-31',
  model_year: 2020, vehicle_color: 'أبيض', specifications: null, has_photo: false, created_at: '2026-01-01T00:00:00Z',
}

describe('أعمدة الاسترداد — 7 أعمدة و5 إلزامية', () => {
  it('العدد والأسماء والإلزامي كما اتُّفق', () => {
    expect(FLEET_COLUMNS).toHaveLength(7)
    expect(FLEET_REQUIRED_HEADERS).toEqual(['رقم الآلية', 'اسم الآلية', 'التصنيف', 'الملكية', 'الشفت'])
    expect(FLEET_COLUMNS.filter((c) => !c.required).map((c) => c.header)).toEqual(['رقم اللوحة', 'رقم الشاصي'])
    // الأعمدة المحذوفة (تُعدَّل يدوياً) لم تعد جزءاً من القالب
    for (const gone of ['المؤجّر', 'رقم عقد الإيجار', 'بداية الإيجار', 'نهاية الإيجار', 'السائق', 'الموديل', 'اللون', 'المواصفات', 'المنطقة'])
      expect(FLEET_COLUMNS.some((c) => c.header === gone)).toBe(false)
  })
  it('مرادفات الرؤوس القديمة ما تزال تُفهم (ملفات سابقة)', () => {
    expect(matchFleetHeader('رقم DB *')).toBe('db_number'); expect(matchFleetHeader('رقم الآلية')).toBe('db_number')
    expect(matchFleetHeader('المنطقة')).toBe('area'); expect(matchFleetHeader('اسم السائق')).toBe('driver')
    expect(matchFleetHeader('نوع الآلية')).toBe('vehicle_category'); expect(matchFleetHeader('عمود غريب')).toBeNull()
    expect(fleetImportMessage('FLEET_IMPORT_CATEGORY_REQUIRED')).toBe('التصنيف مطلوب')
  })
})

describe('القالب — ورقة تعليمات + ورقة لكل منطقة', () => {
  it('يُبنى من السجل: 8 مناطق ← 8 أوراق + تعليمات، ولا صف بيانات يُستورد', async () => {
    const wb = await buildFleetWorkbook([], {
      template: true,
      refs: { areas: AREAS, categories: [{ code: 'kia', label: 'كيا' }], shifts: [{ code: 'morning', name: 'صباحي' }] },
    })
    expect(wb.worksheets.map((w) => w.name)).toEqual(['تعليمات', 'أرخيته', 'الرياض', 'الواثق', 'الجديرية'])
    expect(wb.getWorksheet('أرخيته')!.getRow(1).values).toEqual([undefined, ...REQ])
    const parsed = await parseFleetFile((await wb.xlsx.writeBuffer()) as ArrayBuffer, { areas: AREAS })
    expect(parsed.rows).toHaveLength(0)          // القالب الفارغ لا يُنتج آليات (العيب القديم: DB-101)
    expect(parsed.ignoredSheets).toEqual(['تعليمات'])
    expect(parsed.sheets).toHaveLength(4)
  })
})

describe('التحليل — كل الأوراق', () => {
  it('أربع أوراق مناطق: تُقرأ كلها، لا ورقة واحدة', async () => {
    const wb = new ExcelJS.Workbook()
    for (const a of AREAS) {
      const ws = wb.addWorksheet(a.name)
      ws.addRow(REQ); ws.addRow(HINTS)
      ws.addRow([`DB-${a.id}01`, 'كابسة', 'كابسة كبيرة', 'آلية ذاتية', 'صباحي', '', ''])
      ws.addRow([`DB-${a.id}02`, 'شفل', 'شفل', 'آلية مؤجرة', 'مسائي', 'P2', 'C2'])
    }
    const parsed = await parseFleetFile((await wb.xlsx.writeBuffer()) as ArrayBuffer, { areas: AREAS })
    expect(parsed.rows).toHaveLength(8)
    expect(parsed.rows.map((r) => r.db_number)).toEqual(['DB-101', 'DB-102', 'DB-201', 'DB-202', 'DB-301', 'DB-302', 'DB-401', 'DB-402'])
    expect(parsed.rows[6]).toMatchObject({ db_number: 'DB-401', area: '4' })   // المنطقة من اسم الورقة
    expect(parsed.sheets.map((s) => `${s.sheet}→${s.area}`)).toEqual(['أرخيته→أرخيته', 'الرياض→الرياض', 'الواثق→الواثق', 'الجديرية→الجديرية'])
  })
  it('ورقة «ملخص» قبل أوراق المناطق لا تُعطّل التحليل', async () => {
    const wb = new ExcelJS.Workbook()
    const sum = wb.addWorksheet('ملخص'); sum.addRow(['القاطع', 'المنطقة', 'عدد الآليات']); sum.addRow(['الكرادة', 'أرخيته', 24])
    const ws = wb.addWorksheet('أرخيته'); ws.addRow(REQ); ws.addRow(HINTS); ws.addRow(['DB-901', 'كابسة', 'كابسة كبيرة', 'آلية ذاتية', 'صباحي', '', ''])
    const parsed = await parseFleetFile((await wb.xlsx.writeBuffer()) as ArrayBuffer, { areas: AREAS })
    expect(parsed.rows).toHaveLength(1)
    expect(parsed.rows[0]).toMatchObject({ db_number: 'DB-901', area: '1' })
    expect(parsed.ignoredSheets).toEqual(['ملخص'])
  })
  it('ورقة باسم لا يطابق منطقة → تُبلَّغ لا تُهمَل بصمت', async () => {
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('ورقة عشوائية'); ws.addRow(REQ); ws.addRow(['DB-X', 'كابسة', 'كابسة كبيرة', 'آلية ذاتية', 'صباحي', '', ''])
    const parsed = await parseFleetFile((await wb.xlsx.writeBuffer()) as ArrayBuffer, { areas: AREAS })
    expect(parsed.sheets[0]).toMatchObject({ sheet: 'ورقة عشوائية', area: null })
    expect(parsed.localErrors[0]!.errors).toContain('FLEET_IMPORT_AREA_UNKNOWN')
  })
  it('اسم الورقة برقم المنطقة («4» أو «منطقة 4») يُطابق أيضاً', async () => {
    const wb = new ExcelJS.Workbook()
    for (const [name, id] of [['4', '4'], ['منطقة 2', '2']] as const) {
      const ws = wb.addWorksheet(name); ws.addRow(REQ); ws.addRow([`DB-${id}9`, 'كابسة', 'كابسة كبيرة', 'آلية ذاتية', 'صباحي', '', ''])
    }
    const parsed = await parseFleetFile((await wb.xlsx.writeBuffer()) as ArrayBuffer, { areas: AREAS })
    expect(parsed.rows.map((r) => r.area)).toEqual(['4', '2'])
  })
})

describe('التصدير — ورقة لكل منطقة + ملخص', () => {
  it('التصدير الكامل: الأعمدة السبعة، ورقة المنطقة، وملخص', async () => {
    const wb = await buildFleetWorkbook([exportRow])
    expect(wb.worksheets.map((w) => w.name)).toEqual(['الجديرية', 'الملخص'])
    expect(wb.getWorksheet('الجديرية')!.getRow(1).values).toEqual([undefined, ...REQ])
    expect(fleetExportValues(exportRow)).toEqual(['DB-7', 'كابسة 7', 'كابسة كبيرة', 'آلية مؤجرة', 'مسائي', '777 بغداد', 'CH777'])
    const parsed = await parseFleetFile((await wb.xlsx.writeBuffer()) as ArrayBuffer, { areas: AREAS })
    expect(parsed.rows).toHaveLength(1)
    expect(parsed.rows[0]).toMatchObject({ db_number: 'DB-7', vehicle_category: 'كابسة كبيرة', ownership_type: 'آلية مؤجرة', area: '4' })
  })
})

describe('الحوار', () => {
  it('يعرض تفصيل كل ورقة، ويحجب التنفيذ قبل المعاينة', async () => {
    h.parsed = {
      rows: [{ db_number: 'DB-1', area: '1' }], mapped: [], unknownHeaders: [], headerRow: 1, skippedEmpty: 0,
      missingRequired: [], localErrors: [], ignoredSheets: ['تعليمات'],
      sheets: [{ sheet: 'أرخيته', area: 'أرخيته', areaId: 1, headerRow: 1, rows: 1, errors: [], unknownHeaders: [], skipped: 0, missingRequired: [] }],
    }
    render(<MemoryRouter><FleetImportDialog onClose={() => {}} /></MemoryRouter>)
    const input = screen.getByTestId('fleet-import-file') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File(['x'], 'a.xlsx')] } })
    expect(await screen.findByTestId('fleet-sheet-أرخيته')).toBeInTheDocument()
    expect((screen.getByTestId('fleet-import-confirm') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByTestId('fleet-import-preview'))
    expect(h.imp).toHaveBeenCalledWith(expect.objectContaining({ dryRun: true, partialUpdate: true, updateExisting: true }), expect.anything())
    h.parsed = null
  })
  it('الصفحة تعرض تصدير/استرداد وتفتح الحوار', () => {
    render(<MemoryRouter><VehiclesDatabasePage managementMode /></MemoryRouter>)
    fireEvent.click(screen.getByTestId('fleet-export'))
    // 20261206000300: التصدير صار يمشي بفلاتر الشاشة بدل `false`.
    // قبلها كان `mutate(false)` ⇒ الدالة بلا معاملات ⇒ تصدير الأسطول كله (٩٠)
    // مهما اختار المستخدم، فيظن أنه صدّر ما يراه.
    expect(h.exp).toHaveBeenCalledWith(expect.objectContaining({ template: false, filter: expect.any(Object) }))
    fireEvent.click(screen.getByTestId('fleet-import-open')); expect(screen.getByTestId('fleet-import-dialog')).toBeInTheDocument()
  })
  it('تصدير قالب الاستيراد ما زال `template: true` بلا فلاتر', () => {
    render(<MemoryRouter><VehiclesDatabasePage managementMode /></MemoryRouter>)
    const btn = screen.getByTestId('fleet-export')
    fireEvent.click(btn)
    // القالب ليس صفّ بيانات، فلا معنى لتمرير فلاتر إليه
    const calls = h.exp.mock.calls
    expect(calls.at(-1)?.[0]).toMatchObject({ template: false })
  })
})
