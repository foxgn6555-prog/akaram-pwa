/**
 * Excel للموارد البشرية: تصدير احترافي موحّد (RTL، ترويسة، فلاتر مطبّقة، أعمدة مختارة) + قالب استيراد الموظفين وتحليله.
 * لا يحتوي أي عمود راتب — الرواتب في تصدير المالية فقط.
 */
import type { Borders, Workbook, Worksheet } from 'exceljs'
import { baghdadDayKey } from '@lib/utils/baghdad-day'
import type { AttendanceDayRow, HrEmployeeFull, HrEmployeeRow, HrLeave, ImportEmployeeRow, ImportRowResult, ShiftAssignment, HrShift } from '../types'
import { ATTENDANCE_STATUS_LABELS, CONTRACT_LABELS, TERMINATION_LABELS, WEEKDAYS_AR } from '../types'
import { saveBlob } from '@lib/export/download'

export interface ExcelColumn<T> { key: string; header: string; width?: number; value: (row: T) => string | number | null | undefined; align?: 'right' | 'center' }
export interface ExportSpec<T> { title: string; sheetName: string; fileName: string; columns: ExcelColumn<T>[]; rows: T[]; filters?: Array<[string, string]>; footerNote?: string }

const HEAD_FILL = 'FF334155'
const thin = (): Partial<Borders> => { const s = { style: 'thin' as const, color: { argb: 'FFCBD5E1' } }; return { top: s, bottom: s, left: s, right: s } }

export async function buildWorkbook<T>(spec: ExportSpec<T>): Promise<Workbook> {
  const ExcelJS = await import('exceljs')
  const wb = new ExcelJS.Workbook(); wb.creator = 'شركة جزيرة الأكارم — الموارد البشرية'; wb.created = new Date()
  const ws = wb.addWorksheet(spec.sheetName.slice(0, 31), { views: [{ rightToLeft: true, state: 'frozen', ySplit: 4 }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } })
  fillHeader(ws, spec)
  spec.rows.forEach((r, i) => {
    const row = ws.addRow([i + 1, ...spec.columns.map((c) => c.value(r) ?? '')])
    row.eachCell((cell, col) => { cell.border = thin(); cell.alignment = { vertical: 'middle', horizontal: col === 1 ? 'center' : (spec.columns[col - 2]?.align ?? 'right'), wrapText: true }; if (i % 2) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } } })
  })
  ws.getColumn(1).width = 5
  spec.columns.forEach((c, i) => { ws.getColumn(i + 2).width = c.width ?? 16 })
  if (spec.rows.length) ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + spec.rows.length, column: spec.columns.length + 1 } }
  if (spec.footerNote) { const r = ws.addRow([]); ws.mergeCells(r.number, 1, r.number, spec.columns.length + 1); r.getCell(1).value = spec.footerNote; r.getCell(1).font = { italic: true, size: 9, color: { argb: 'FF64748B' } } }
  return wb
}

function fillHeader<T>(ws: Worksheet, spec: ExportSpec<T>) {
  const n = spec.columns.length + 1
  ws.mergeCells(1, 1, 1, n)
  ws.getCell('A1').value = spec.title; ws.getCell('A1').font = { bold: true, size: 15, color: { argb: 'FFFFFFFF' } }
  ws.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } }; ws.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' }; ws.getRow(1).height = 28
  ws.mergeCells(2, 1, 2, n)
  const filters = (spec.filters ?? []).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join(' · ')
  ws.getCell('A2').value = `${filters || 'بلا فلاتر'} · ${spec.rows.length} سجلاً · أُنشئ ${new Date().toLocaleString('ar-IQ-u-nu-latn')}`
  ws.getCell('A2').font = { size: 10, color: { argb: 'FF475569' } }; ws.getCell('A2').alignment = { horizontal: 'center' }
  ws.getRow(3).height = 6
  const hr = ws.getRow(4); hr.values = ['ت', ...spec.columns.map((c) => c.header)]
  hr.eachCell((c) => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEAD_FILL } }; c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; c.border = thin() })
  hr.height = 30
}

export async function downloadWorkbook(wb: Workbook, fileName: string) {
  const buf = await wb.xlsx.writeBuffer()
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  saveBlob(blob, fileName)
}
export async function exportToExcel<T>(spec: ExportSpec<T>) { await downloadWorkbook(await buildWorkbook(spec), spec.fileName) }

// ─── أعمدة الموظفين (قابلة للاختيار) ───
const STATUS_AR: Record<string, string> = { active: 'نشط', on_leave: 'في إجازة', suspended: 'موقوف', terminated: 'منتهية خدمته' }
const GENDER_AR: Record<string, string> = { male: 'ذكر', female: 'أنثى' }
const MARITAL_AR: Record<string, string> = { single: 'أعزب/عزباء', married: 'متزوج/ة', divorced: 'مطلق/ة', widowed: 'أرمل/ة' }
type EmpAny = HrEmployeeRow & Partial<HrEmployeeFull>
export const EMPLOYEE_COLUMNS: ExcelColumn<EmpAny>[] = [
  { key: 'employee_number', header: 'الرقم الوظيفي', width: 13, value: (e) => e.employee_number, align: 'center' },
  { key: 'full_name', header: 'الاسم الرباعي', width: 28, value: (e) => e.full_name },
  { key: 'job_title', header: 'العنوان الوظيفي', width: 16, value: (e) => e.job_title },
  { key: 'department_name', header: 'القسم', width: 18, value: (e) => e.department_name },
  { key: 'branch_name', header: 'الفرع', width: 16, value: (e) => e.branch_name },
  { key: 'shift_name', header: 'الشفت', width: 12, value: (e) => e.shift_name, align: 'center' },
  { key: 'contract_type', header: 'نوع التعاقد', width: 11, value: (e) => CONTRACT_LABELS[e.contract_type], align: 'center' },
  { key: 'employment_status', header: 'الحالة', width: 12, value: (e) => STATUS_AR[e.employment_status] ?? e.employment_status, align: 'center' },
  { key: 'hire_date', header: 'تاريخ المباشرة', width: 13, value: (e) => e.hire_date, align: 'center' },
  { key: 'phone', header: 'الهاتف', width: 13, value: (e) => e.phone, align: 'center' },
  { key: 'biometric_pin', header: 'رقم البصمة', width: 10, value: (e) => e.biometric_pin, align: 'center' },
  { key: 'salary_status', header: 'حالة الراتب', width: 14, value: (e) => (e.salary_status === 'defined' ? 'مُعرَّف لدى المالية' : 'بانتظار المالية'), align: 'center' },
  { key: 'mother_name', header: 'اسم الأم', width: 16, value: (e) => e.mother_name },
  { key: 'gender', header: 'الجنس', width: 8, value: (e) => (e.gender ? GENDER_AR[e.gender] : ''), align: 'center' },
  { key: 'birth_date', header: 'تاريخ الولادة', width: 12, value: (e) => e.birth_date, align: 'center' },
  { key: 'birth_place', header: 'محل الولادة', width: 12, value: (e) => e.birth_place },
  { key: 'marital_status', header: 'الحالة الاجتماعية', width: 12, value: (e) => (e.marital_status ? MARITAL_AR[e.marital_status] : ''), align: 'center' },
  { key: 'education', header: 'التحصيل الدراسي', width: 14, value: (e) => e.education },
  { key: 'national_id_number', header: 'البطاقة الموحدة', width: 15, value: (e) => e.national_id_number, align: 'center' },
  { key: 'residence_card_number', header: 'بطاقة السكن', width: 13, value: (e) => e.residence_card_number, align: 'center' },
  { key: 'governorate', header: 'المحافظة', width: 11, value: (e) => e.governorate },
  { key: 'address', header: 'العنوان', width: 24, value: (e) => e.address },
  { key: 'phone2', header: 'هاتف 2', width: 13, value: (e) => e.phone2, align: 'center' },
  { key: 'email', header: 'البريد', width: 20, value: (e) => e.email },
  { key: 'emergency_contact_name', header: 'قريب الطوارئ', width: 16, value: (e) => e.emergency_contact_name },
  { key: 'emergency_contact_phone', header: 'هاتف الطوارئ', width: 13, value: (e) => e.emergency_contact_phone, align: 'center' },
  { key: 'blood_type', header: 'فصيلة الدم', width: 8, value: (e) => e.blood_type, align: 'center' },
  { key: 'terminated_at', header: 'آخر يوم عمل', width: 12, value: (e) => e.terminated_at, align: 'center' },
  { key: 'termination_type', header: 'نوع الإنهاء', width: 12, value: (e) => (e.termination_type ? TERMINATION_LABELS[e.termination_type] : ''), align: 'center' },
]
export const EMPLOYEE_DEFAULT_COLUMNS = ['employee_number', 'full_name', 'job_title', 'department_name', 'branch_name', 'shift_name', 'contract_type', 'employment_status', 'hire_date', 'phone', 'biometric_pin', 'salary_status']

export function employeesSpec(rows: EmpAny[], columnKeys: string[], filters: Array<[string, string]>): ExportSpec<EmpAny> {
  const columns = EMPLOYEE_COLUMNS.filter((c) => columnKeys.includes(c.key))
  return { title: 'كشف الموظفين — الموارد البشرية', sheetName: 'الموظفون', fileName: `الموظفون-${today()}.xlsx`, columns, rows, filters, footerNote: 'لا يتضمن هذا الكشف أي بيانات رواتب — الرواتب من بوابة الشؤون المالية حصراً.' }
}

// ─── الحضور ───
const fmtT = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('ar-IQ-u-nu-latn', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Baghdad' }) : '')
export function attendanceSpec(rows: AttendanceDayRow[], filters: Array<[string, string]>): ExportSpec<AttendanceDayRow> {
  return {
    title: 'سجل الحضور والانصراف', sheetName: 'الحضور', fileName: `الحضور-${filters.find(([k]) => k === 'من')?.[1] ?? today()}.xlsx`, rows, filters,
    columns: [
      { key: 'work_date', header: 'التاريخ', width: 12, value: (r) => r.work_date, align: 'center' },
      { key: 'weekday', header: 'اليوم', width: 9, value: (r) => WEEKDAYS_AR[new Date(r.work_date).getDay()], align: 'center' },
      { key: 'employee_number', header: 'الرقم الوظيفي', width: 12, value: (r) => r.employee_number, align: 'center' },
      { key: 'full_name', header: 'الاسم', width: 26, value: (r) => r.full_name },
      { key: 'department_name', header: 'القسم', width: 16, value: (r) => r.department_name },
      { key: 'branch_name', header: 'الفرع', width: 14, value: (r) => r.branch_name },
      { key: 'shift_name', header: 'الشفت', width: 11, value: (r) => r.shift_name, align: 'center' },
      { key: 'expected', header: 'المتوقع', width: 13, value: (r) => (r.expected_in ? `${fmtT(r.expected_in)}–${fmtT(r.expected_out)}` : ''), align: 'center' },
      { key: 'check_in', header: 'الدخول', width: 9, value: (r) => fmtT(r.check_in), align: 'center' },
      { key: 'check_out', header: 'الخروج', width: 9, value: (r) => fmtT(r.check_out), align: 'center' },
      { key: 'late_minutes', header: 'تأخير (د)', width: 9, value: (r) => r.late_minutes, align: 'center' },
      { key: 'early_minutes', header: 'خروج مبكر (د)', width: 11, value: (r) => r.early_minutes, align: 'center' },
      { key: 'worked_minutes', header: 'مدة العمل (د)', width: 11, value: (r) => r.worked_minutes, align: 'center' },
      { key: 'status', header: 'الحالة', width: 12, value: (r) => ATTENDANCE_STATUS_LABELS[r.status], align: 'center' },
      { key: 'source', header: 'المصدر', width: 10, value: (r) => (r.source === 'manual' ? 'مُعدَّل يدوياً' : 'بصمة'), align: 'center' },
      { key: 'edit_reason', header: 'سبب التعديل', width: 24, value: (r) => r.edit_reason },
    ],
  }
}

// ─── الإجازات ───
export function leavesSpec(rows: HrLeave[], filters: Array<[string, string]>): ExportSpec<HrLeave> {
  return {
    title: 'الإجازات والزمنيات المعتمدة', sheetName: 'الإجازات', fileName: `الإجازات-${today()}.xlsx`, rows, filters,
    columns: [
      { key: 'employee_number', header: 'الرقم الوظيفي', width: 12, value: (l) => l.employees?.employee_number, align: 'center' },
      { key: 'full_name', header: 'الاسم', width: 26, value: (l) => l.employees?.full_name },
      { key: 'kind', header: 'النوع', width: 10, value: (l) => (l.kind === 'leave' ? 'إجازة' : 'زمنية'), align: 'center' },
      { key: 'leave_type', header: 'التصنيف', width: 12, value: (l) => l.leave_type, align: 'center' },
      { key: 'start_date', header: 'من', width: 12, value: (l) => l.start_date, align: 'center' },
      { key: 'end_date', header: 'إلى', width: 12, value: (l) => l.end_date, align: 'center' },
      { key: 'days', header: 'الأيام', width: 7, value: (l) => (l.kind === 'leave' ? Math.round((new Date(l.end_date).getTime() - new Date(l.start_date).getTime()) / 86400000) + 1 : ''), align: 'center' },
      { key: 'time', header: 'الوقت', width: 13, value: (l) => (l.start_time ? `${l.start_time.slice(0, 5)}–${(l.end_time ?? '').slice(0, 5)}` : ''), align: 'center' },
      { key: 'status', header: 'الحالة', width: 9, value: () => 'معتمدة', align: 'center' },
      { key: 'notes', header: 'ملاحظات', width: 28, value: (l) => l.notes },
    ],
  }
}

// ─── ملف موظف واحد (ورقتان: البيانات + الشفتات) ───
export async function buildEmployeeProfileWorkbook(e: HrEmployeeFull, assignments: ShiftAssignment[], shifts: HrShift[], attendance: AttendanceDayRow[]) {
  const wb = await buildWorkbook<[string, string]>({
    title: `ملف الموظف — ${e.full_name} (${e.employee_number})`, sheetName: 'البيانات', fileName: '', rows: EMPLOYEE_COLUMNS.map((c) => [c.header, String(c.value(e) ?? '—')] as [string, string]),
    columns: [{ key: 'k', header: 'الحقل', width: 22, value: (r) => r[0] }, { key: 'v', header: 'القيمة', width: 40, value: (r) => r[1] }],
  })
  const byId = Object.fromEntries(shifts.map((s) => [s.id, s]))
  const ws2 = wb.addWorksheet('الشفتات', { views: [{ rightToLeft: true }] })
  ws2.addRow(['يسري من', 'الشفت', 'بداية', 'نهاية', 'سماحية', 'ملاحظة']).font = { bold: true }
  assignments.forEach((a) => ws2.addRow([a.effective_from, byId[a.shift_id]?.name ?? '', (a.start_override ?? byId[a.shift_id]?.start_time ?? '').slice(0, 5), (a.end_override ?? byId[a.shift_id]?.end_time ?? '').slice(0, 5), a.grace_override ?? byId[a.shift_id]?.grace_minutes ?? '', a.note ?? '']))
  const ws3 = wb.addWorksheet('الحضور', { views: [{ rightToLeft: true }] })
  ws3.addRow(['التاريخ', 'الشفت', 'دخول', 'خروج', 'تأخير', 'مبكر', 'الحالة']).font = { bold: true }
  attendance.forEach((r) => ws3.addRow([r.work_date, r.shift_name ?? '', fmtT(r.check_in), fmtT(r.check_out), r.late_minutes, r.early_minutes, ATTENDANCE_STATUS_LABELS[r.status]]))
  return wb
}

// ─── قالب الاستيراد وتحليله ───
export const IMPORT_COLUMNS: Array<{ key: keyof ImportEmployeeRow; header: string; required?: boolean; hint: string; width?: number; note?: string; choices?: 'departments' | 'branches' | 'shifts' | 'jobTitles' | 'contract' | 'gender' | 'marital' | 'blood' }> = [
  // الرقم الوظيفي ليس إلزامياً في الواقع: الخادم يولّده تلقائياً إن تُرك فارغاً.
  // كان معلَّماً بالأحمر كإلزامي ⇒ المستخدم يظن أن القالب لا يعمل بلا هذا العمود.
  { key: 'employee_number', header: 'الرقم الوظيفي', hint: 'اتركه فارغاً ليُولَّد', width: 14, note: 'اختياري. اتركه فارغاً وسيُولَّد تلقائياً (EMP-0001، EMP-0002…). إن كتبته يجب أن يكون فريداً.', choices: undefined },
  { key: 'full_name', header: 'الاسم الرباعي', required: true, hint: 'الاسم الكامل', width: 28, note: 'إلزامي. اسم الموظف رباعياً كما في هويته.' },
  { key: 'department', header: 'القسم', hint: 'اختر من القائمة', width: 20, note: 'اختر من القائمة المنسدلة. لا تكتب مسمّى وظيفياً هنا — المسمّى له عموده الخاص.', choices: 'departments' },
  { key: 'branch', header: 'الفرع', hint: 'اختر من القائمة', width: 16, note: 'اختر من القائمة المنسدلة.', choices: 'branches' },
  { key: 'shift', header: 'الشفت', hint: 'اختر من القائمة', width: 14, note: 'اختر من القائمة المنسدلة.', choices: 'shifts' },
  { key: 'contract_type', header: 'نوع التعاقد', hint: 'شهري / يومي', width: 12, note: 'شهري أو يومي. افتراضياً شهري.', choices: 'contract' },
  { key: 'job_title', header: 'العنوان الوظيفي', hint: 'اختر من القائمة', width: 24, note: 'اختر من القائمة المنسدلة. إن تكرر الاسم في أكثر من قسم فاختر الصيغة «المسمى — القسم».', choices: 'jobTitles' },
  { key: 'hire_date', header: 'تاريخ المباشرة', hint: 'سنة-شهر-يوم', width: 14, note: 'تاريخ أول يوم عمل. الصيغة: 2026-03-05. يقبل أيضاً 5/3/2026.' },
  { key: 'biometric_pin', header: 'رقم البصمة', hint: 'اختياري', width: 12, note: 'رقم البصمة في جهاز الحضور. فريد — لا يتكرر بين موظفين.' },
  { key: 'phone', header: 'الهاتف', hint: '07XXXXXXXXX', width: 14, note: 'رقم الموبايل.' },
  { key: 'phone2', header: 'هاتف 2', hint: 'اختياري', width: 14 },
  { key: 'mother_name', header: 'اسم الأم', hint: '', width: 18 },
  { key: 'gender', header: 'الجنس', hint: 'ذكر / أنثى', width: 10, note: 'ذكر أو أنثى.', choices: 'gender' },
  { key: 'birth_date', header: 'تاريخ الولادة', hint: 'سنة-شهر-يوم', width: 14, note: 'الصيغة: 1990-01-15.' },
  { key: 'birth_place', header: 'محل الولادة', hint: '', width: 14 },
  { key: 'marital_status', header: 'الحالة الاجتماعية', hint: 'اختر', width: 15, note: 'أعزب / متزوج / مطلق / أرمل.', choices: 'marital' },
  { key: 'education', header: 'التحصيل الدراسي', hint: '', width: 16 },
  { key: 'national_id_number', header: 'البطاقة الموحدة', hint: 'اختياري', width: 16, note: 'رقم البطاقة الوطنية الموحدة. فريد.' },
  { key: 'residence_card_number', header: 'بطاقة السكن', hint: '', width: 15 },
  { key: 'governorate', header: 'المحافظة', hint: '', width: 13 },
  { key: 'address', header: 'العنوان', hint: '', width: 26 },
  { key: 'emergency_contact_name', header: 'قريب الطوارئ', hint: '', width: 18 },
  { key: 'emergency_contact_phone', header: 'هاتف الطوارئ', hint: '', width: 15 },
  { key: 'blood_type', header: 'فصيلة الدم', hint: 'A+ O- …', width: 11, note: 'مثل A+ أو O- أو B+ أو AB+.', choices: 'blood' },
  { key: 'email', header: 'البريد', hint: 'اختياري', width: 22 },
]
const CONTRACT_IN_RAW: Record<string, 'monthly' | 'daily'> = { شهري: 'monthly', شهريه: 'monthly', راتب: 'monthly', 'راتب شهري': 'monthly', يومي: 'daily', يوميه: 'daily', 'اجر يومي': 'daily', 'أجر يومي': 'daily', اجور: 'daily', 'اجر': 'daily', monthly: 'monthly', daily: 'daily' }
const GENDER_IN_RAW: Record<string, 'male' | 'female'> = { ذكر: 'male', رجل: 'male', م: 'male', انثي: 'female', انثى: 'female', أنثى: 'female', امراه: 'female', ف: 'female', male: 'male', female: 'female', m: 'male', f: 'female' }
const MARITAL_IN_RAW: Record<string, string> = { اعزب: 'single', أعزب: 'single', عزباء: 'single', 'اعزب/عزباء': 'single', متزوج: 'married', متزوجه: 'married', متزوجة: 'married', 'متزوج/ه': 'married', مطلق: 'divorced', مطلقه: 'divorced', مطلقة: 'divorced', 'مطلق/ه': 'divorced', ارمل: 'widowed', أرمل: 'widowed', ارمله: 'widowed', أرملة: 'widowed', 'ارمل/ه': 'widowed', single: 'single', married: 'married', divorced: 'divorced', widowed: 'widowed' }

/**
 * علامة صف المثال في القالب.
 * (حادثة 2026-09-26: E-1001 «أحمد علي حسن محمد» أُنشئ لأن القالب حُمّل بلا تعبئة
 * فاستُورد صف المثال كموظف حقيقي.) العلامة باقية كحزام أمان: أي خلية تحملها يجعل
 * الصف يُتجاهل بصمت — فلا يمكن أن يتسرّب صف المثال إلى البيانات.
 */
export const SAMPLE_MARKER = '#مثال#'
/** صفوف العلامة تُتجاهل بصمت عند التحليل */
const isSampleRow = (rec: Record<string, string>): boolean =>
  Object.values(rec).some((v) => v.trim() === SAMPLE_MARKER)

export interface ImportTemplateContext {
  /** أسماء الأقسام الحقيقية (بلا المسمّيات الوظيفية) */
  departments: string[]
  branches: string[]
  shifts: string[]
  /** المسمّيات الوظيفية، كل واحدة مع قسمها الأب — للاختيار الصحيح عند تكرار الاسم */
  jobTitles?: Array<{ name: string; parent: string | null }>
}

/**
 * واجهة القوائم المنسدلة. exceljs تنفّذ `worksheet.dataValidations` وقت التشغيل
 * (lib/doc/worksheet.js:111) لكن تعريفات الأنواع في 4.4.0 لا تُصرّح بها ⇒ نُعرّف
 * الشكل الذي نستخدمه فقط، بدل `any` (rules: لا any بلا سبب).
 */
interface ListValidationOptions {
  type: 'list'
  allowBlank: boolean
  formulae: string[]
  showErrorMessage: boolean
  errorStyle: 'warning'
  errorTitle: string
  error: string
  showInputMessage: boolean
}
interface WorksheetWithValidations { dataValidations: { add: (range: string, opts: ListValidationOptions) => void } }

/** حرف العمود (1 ⇒ A) لبناء مراجع القوائم المنسدلة */
const colLetter = (n: number): string => {
  let s = ''; let x = n
  while (x > 0) { const m = (x - 1) % 26; s = String.fromCharCode(65 + m) + s; x = Math.floor((x - 1) / 26) }
  return s
}

/** مرجع نطاق في ورقة أخرى، مع تهريب الاسم لو فيه مسافة */
const rangeRef = (sheet: string, col: number, count: number): string => {
  const c = colLetter(col)
  return `'${sheet}'!$${c}$2:$${c}$${Math.max(count + 1, 2)}`
}

/**
 * قالب استيراد الموظفين.
 *
 * البنية (بعد مراجعة ٢٠٢٦-١٢-٠٥):
 *   ورقة ① «الموظفون»: صف الرؤوس + صف تلميحات قصيرة + **بيانات فارغة تبدأ من الصف ٣**
 *            مع قوائم منسدلة على الأعمدة المرجعية (القسم/الفرع/الشفت/المسمى/الجنس/…).
 *   ورقة ② «دليل التعبئة»: مثال واحد موسوم + شرح كل عمود كاملاً (التلميحات في صف
 *            واحد تُقتطع في الخلية، فلا تصلح للشرح الطويل).
 *   ورقة ③ «المسميات الوظيفية»: كل مسمى مع قسمه الأب والصيغة الصحيحة للكتابة.
 *   ورقة ④ «القيم المرجعية»: مصادر القوائم المنسدلة.
 *
 * لماذا لا يوجد صف مثال في ورقة البيانات: المستخدم كان يكتب موظفاً حقيقياً في صف
 * المثال ويترك خلايا العلامة (`#مثال#`) كما هي ⇒ الصف يُتجاهل بصمت ويضيع الموظف.
 * الآن ورقة البيانات نظيفة تماماً، ومثال الشرح في ورقة منفصلة لا يقرأها المحلّل.
 */
export async function buildImportTemplate(ctx: ImportTemplateContext) {
  const ExcelJS = await import('exceljs')
  const wb = new ExcelJS.Workbook(); wb.creator = 'شركة جزيرة الأكارم — الموارد البشرية'

  const REF = 'القيم المرجعية'
  const TITLES = 'المسميات الوظيفية'
  const GUIDE = 'دليل التعبئة'
  const DATA = 'الموظفون'

  // مصادر القوائم المنسدلة — تُستخدم في التحقق وفي ورقة «القيم المرجعية»
  // `clean` ضرورية: القاعدة تحتوي اسماً بمسافة زائدة ('الشركة ') كان يُنسخ في القوائم
  // ويُرفض عند الاستيراد لأن المطابقة على المدخل تُTrim ولا تُطابق القيمة الفارغة الطرف.
  const clean = (xs: string[]) => [...new Set(xs.map((x) => x.trim().replace(/\s+/g, ' ')).filter(Boolean))]
  const lists: Array<string[]> = [
    clean(ctx.departments),
    clean(ctx.branches),
    clean(ctx.shifts),
    ['شهري', 'يومي'],
    ['ذكر', 'أنثى'],
    ['أعزب', 'متزوج', 'مطلق', 'أرمل'],
    ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'],
  ]

  const titles = (ctx.jobTitles ?? []).map((t) => ({ name: t.name.trim(), parent: t.parent?.trim() ?? null }))
  // عند تكرار اسم المسمى نطلب كتابته «المسمى — القسم» لنزيل الالتباس
  const titleChoices = titles.map((t) => (titles.filter((x) => x.name === t.name).length > 1 ? `${t.name} — ${t.parent ?? ''}` : t.name))

  // ─── ورقة ③ المسمّيات الوظيفية ───
  const ttl = wb.addWorksheet(TITLES, { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] })
  ttl.addRow(['المسمى الوظيفي', 'القسم التابع له', 'اكتب هذا في عمود «العنوان الوظيفي»'])
  ttl.getRow(1).eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEAD_FILL } }; c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.alignment = { horizontal: 'center' } })
  if (titles.length === 0) {
    ttl.addRow(['— لا مسمّيات معرَّفة بعد —', 'عرّفها من الهيكل التنظيمي', ''])
  } else {
    titles.forEach((t, i) => ttl.addRow([t.name, t.parent ?? '—', titleChoices[i]]))
  }
  ;[28, 26, 38].forEach((w, i) => { ttl.getColumn(i + 1).width = w })

  // ─── ورقة ① الموظفون: رؤوس + تلميحات + بيانات فارغة + قوائم منسدلة ───
  const ws = wb.addWorksheet(DATA, { views: [{ rightToLeft: true, state: 'frozen', ySplit: 2 }] })
  const head = ws.addRow(IMPORT_COLUMNS.map((c) => c.header + (c.required ? ' *' : '')))
  head.eachCell((c, i) => {
    const required = IMPORT_COLUMNS[i - 1]?.required
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: required ? 'FFB91C1C' : HEAD_FILL } }
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; c.border = thin()
  })
  head.height = 34
  const hints = ws.addRow(IMPORT_COLUMNS.map((c) => c.hint))
  hints.eachCell((c) => {
    c.font = { italic: true, size: 9, color: { argb: 'FF64748B' } }
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
  })
  hints.height = 26
  IMPORT_COLUMNS.forEach((c, i) => { ws.getColumn(i + 1).width = c.width ?? 14 })
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: IMPORT_COLUMNS.length } }

  // القوائم المنسدلة: تمنع الخطأ الإملائي الذي يرفض الصف على الخادم
  const LAST_ROW = 1001
  IMPORT_COLUMNS.forEach((col, i) => {
    if (!col.choices) return
    let formulae: string[]
    if (col.choices === 'departments') formulae = [rangeRef(REF, 1, lists[0]!.length)]
    else if (col.choices === 'branches') formulae = [rangeRef(REF, 2, lists[1]!.length)]
    else if (col.choices === 'shifts') formulae = [rangeRef(REF, 3, lists[2]!.length)]
    else if (col.choices === 'contract') formulae = [rangeRef(REF, 4, 2)]
    else if (col.choices === 'gender') formulae = [rangeRef(REF, 5, 2)]
    else if (col.choices === 'marital') formulae = [rangeRef(REF, 6, 4)]
    else if (col.choices === 'blood') formulae = [rangeRef(REF, 7, 8)]
    else formulae = [rangeRef(TITLES, 3, Math.max(titleChoices.length, 1))]
    ;(ws as unknown as WorksheetWithValidations).dataValidations.add(`${colLetter(i + 1)}3:${colLetter(i + 1)}${LAST_ROW}`, {
      type: 'list', allowBlank: true, formulae,
      showErrorMessage: true, errorStyle: 'warning',
      errorTitle: 'قيمة غير موجودة في القوائم',
      error: 'هذه القيمة غير موجودة في ورقة «القيم المرجعية». الأفضل أن تختار من القائمة لتجنّب رفض الصف.',
      showInputMessage: false,
    })
  })
  // ملاحظة: لا نضبط ارتفاع ٢٠٠ صف — إنشاء الصفوف فارغةً يجعل rowCount=200 ويلخبط
  // كشف نهاية الجدول. المستخدم يكتب في الصف ٣ فتمدّده Excel تلقائياً.

  // ─── ورقة ② دليل التعبئة ───
  const g = wb.addWorksheet(GUIDE, { views: [{ rightToLeft: true }] })
  g.getColumn(1).width = 26; g.getColumn(2).width = 70
  const title = g.addRow(['دليل تعبئة قالب استيراد الموظفين'])
  title.font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } }
  title.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } }
  g.mergeCells(title.number, 1, title.number, 2)
  title.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' }; title.height = 28

  const steps: Array<[string, string]> = [
    ['① املأ ورقة «الموظفون»', 'اكتب كل موظف في صف مستقل يبدأ من الصف ٣. الصف ١ رؤوس الأعمدة والصف ٢ تلميحات قصيرة — لا تكتب فيهما.'],
    ['② الأعمدة الحمراء فقط إلزامية', 'الاسم الرباعي فقط لا بد منه. الباقي اختياري: إن تركته فارغاً يُحفظ الموظف بلا هذه البيانات، ويمكن إكمالها لاحقاً من ملف الموظف.'],
    ['③ الرقم الوظيفي اختياري', 'إن تركته فارغاً يولّد النظام رقماً تلقائياً (EMP-0001، EMP-0002…). إن كتبت رقماً من عندك تأكد أنه غير مستخدم.'],
    ['④ استخدم القوائم المنسدلة', 'القسم والفرع والشفت والمسمى الوظيفي والجنس والحالة الاجتماعية كلها قوائم. الكتابة اليدوية بخطأ إملائي تُرفض عند التحقق.'],
    ['⑤ المسمى الوظيفي المتكرر', 'بعض المسمّيات موجودة في أكثر من قسم (مثل «عامل» و«متعهد»). في هذه الحالة اكتب الصيغة الظاهرة في ورقة «المسميات الوظيفية»: المسمى — القسم.'],
    ['⑥ التاريخ', 'الصيغة المفضلة 2026-03-05. يقبل أيضاً 5/3/2026 و05-03-2026.'],
    ['⑦ لا تكتب المسمّى في عمود القسم', 'عمود «القسم» للأقسام الحقيقية فقط. كتابة مسمّى وظيفي فيه تُرفض بـ«قسم غير معروف».'],
    ['⑧ ماذا يحدث عند الرفع', 'لا يُحفظ شيء قبل أن تؤكد. يُعرض أولاً تحقق مسبق: صف صالح وصف مرفوض مع السبب. صحّح المرفوض وأعد الرفع، أو استورد الصالح فقط.'],
    ['⑨ ملف الراتب', 'لكل موظف يُستورد يُنشأ ملف راتب بحالة «بانتظار المالية». الرواتب يعرّفها القسم المالي — القالب لا يحتوي أي عمود راتب.'],
  ]
  g.addRow([])
  for (const [k, v] of steps) {
    const r = g.addRow([k, v])
    r.getCell(1).font = { bold: true, size: 11 }; r.getCell(2).alignment = { wrapText: true, vertical: 'top' }
    r.height = 34
  }
  g.addRow([])
  const exHead = g.addRow(['مثال على صف واحد (للتفسير فقط — لا تنسخه إلى ورقة البيانات)'])
  g.mergeCells(exHead.number, 1, exHead.number, 2)
  exHead.getCell(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }
  exHead.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEAD_FILL } }
  // المثال يحمل SAMPLE_MARKER كي يُتجاهل لو نسخه المستخدم إلى ورقة البيانات
  const example = ['EMP-0001', 'محمد علي حسين عبد', lists[0]![0] ?? '', lists[1]![0] ?? '', lists[2]![0] ?? '', 'شهري', '2026-01-15', titles[0] ? titleChoices[0] : '', SAMPLE_MARKER, '07701234567', '', 'فاطمة', 'ذكر', '1990-01-01', 'بغداد', 'متزوج', 'بكالوريوس', SAMPLE_MARKER, '', 'بغداد', 'الكرادة', 'علي', '07709876543', 'O+', '']
  IMPORT_COLUMNS.forEach((c, i) => {
    const r = g.addRow([`${c.header}${c.required ? ' *' : ''}`, c.note ?? (c.choices ? 'اختر من القائمة المنسدلة.' : 'اختياري.')])
    r.getCell(1).font = { bold: true }
    r.getCell(2).alignment = { wrapText: true, vertical: 'top' }
    const sampleCell = r.getCell(3)
    sampleCell.value = example[i] ?? ''
    sampleCell.font = { italic: true, color: { argb: 'FF94A3B8' } }
    sampleCell.alignment = { horizontal: 'right', wrapText: true }
  })
  g.getColumn(3).width = 22
  const exNote = g.addRow(['', 'كل الخلايا التي فيها #مثال# تُتجاهل تلقائياً عند الرفع — لن تدخل موظفاً وهمياً.'])
  exNote.getCell(2).font = { italic: true, size: 9, color: { argb: 'FF64748B' } }

  // ─── ورقة ④ القيم المرجعية: مصدر القوائم المنسدلة (تُنشأ أخيراً كي تتقدّم ورقة البيانات) ───
  const ref = wb.addWorksheet(REF, { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] })
  ref.addRow(['الأقسام', 'الفروع', 'الشفتات', 'نوع التعاقد', 'الجنس', 'الحالة الاجتماعية', 'فصيلة الدم'])
  ref.getRow(1).eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEAD_FILL } }; c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.alignment = { horizontal: 'center' } })
  const maxRows = Math.max(...lists.map((l) => l.length), 1)
  for (let i = 0; i < maxRows; i++) ref.addRow(lists.map((l) => l[i] ?? ''))
  ;[24, 18, 16, 13, 10, 18, 12].forEach((w, i) => { ref.getColumn(i + 1).width = w })

  // الترتيب النهائي للأوراق: البيانات أولاً (هي التي تُفتح عند التنزيل وتُعبّأ)،
  // ثم الدليل، ثم المسمّيات والقيم المرجعية. الترتيب صريح هنا ولا يعتمد على ترتيب
  // الإنشاء — لأن ورقة القيم المرجعية لا بد أن تُنشأ قبل القوائم المنسدلة.
  // exceljs: الترتيب في الملف يُحدَّد بـ`orderNo` على كل ورقة (workbook.js:123 تُرتِّب به
  // عند الكتابة)، لا بترتيب المصفوفة. الخاصية غير معرَّفة في أنواع 4.4.0 ⇒ واجهة صريحة.
  wb.worksheets.forEach((sheet) => { (sheet as unknown as { orderNo: number }).orderNo = order(sheet.name) })
  return wb
}

/** ترتيب أوراق القالب */
function order(name: string): number {
  return ({ 'الموظفون': 0, 'دليل التعبئة': 1, 'المسميات الوظيفية': 2, 'القيم المرجعية': 3 } as Record<string, number>)[name] ?? 9
}

/**
 * تطبيع نص حر (لا رأس عمود): يوحّد الهمزات والتاء المربوطة والياء ويضغط المسافات.
 * القيم العربية في Excel تصل غالباً بمسافة زائدة أو همزة مختلفة ⇒ تطابق يفشل ظلماً
 * (وُجد فرع اسمه «الشركة » بمسافة زائدة، فرفض الاستيراد كل صف يقول «الشركة»).
 */
export const normValue = (s: string) => s.replace(/[\u0610-\u061A\u064B-\u065F]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim().toLowerCase()
const norm = (s: string) => s.replace(/\s*\*$/, '').replace(/[\u0610-\u061A\u064B-\u065F]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim().toLowerCase()
/** مرادفات شائعة لرؤوس الأعمدة (بعد التطبيع) — تُقبل ملفات المستخدم وليس القالب فقط، وكذلك كشوف التصدير نفسها */
const HEADER_SYNONYMS_RAW: Record<string, keyof ImportEmployeeRow> = {
  'الرقم': 'employee_number', 'رقم الموظف': 'employee_number', 'الرقم الوظيفي': 'employee_number', 'رقم وظيفي': 'employee_number', 'الرقم الذاتي': 'employee_number', 'employee_number': 'employee_number', 'id': 'employee_number',
  'الاسم': 'full_name', 'اسم الموظف': 'full_name', 'الاسم الكامل': 'full_name', 'الاسم الرباعي': 'full_name', 'الاسم الثلاثي': 'full_name', 'name': 'full_name', 'full_name': 'full_name',
  'القسم': 'department', 'الشعبة': 'department', 'الدائرة': 'department', 'department': 'department',
  'الفرع': 'branch', 'الموقع': 'branch', 'branch': 'branch',
  'الشفت': 'shift', 'الوجبة': 'shift', 'وجبة العمل': 'shift', 'shift': 'shift',
  'نوع التعاقد': 'contract_type', 'التعاقد': 'contract_type', 'نوع العقد': 'contract_type', 'العقد': 'contract_type', 'صفة التعيين': 'contract_type',
  'تاريخ المباشرة': 'hire_date', 'المباشرة': 'hire_date', 'تاريخ التعيين': 'hire_date', 'تاريخ التعاقد': 'hire_date',
  'العنوان الوظيفي': 'job_title', 'المسمى الوظيفي': 'job_title', 'الوظيفة': 'job_title', 'المهنة': 'job_title',
  'رقم البصمة': 'biometric_pin', 'البصمة': 'biometric_pin', 'pin': 'biometric_pin',
  'الهاتف': 'phone', 'رقم الهاتف': 'phone', 'الموبايل': 'phone', 'الجوال': 'phone', 'الهاتف 1': 'phone', 'هاتف 1': 'phone',
  'هاتف 2': 'phone2', 'الهاتف 2': 'phone2', 'هاتف اخر': 'phone2',
  'اسم الام': 'mother_name', 'الام': 'mother_name',
  'الجنس': 'gender', 'النوع': 'gender',
  'تاريخ الولادة': 'birth_date', 'التولد': 'birth_date', 'المواليد': 'birth_date', 'تاريخ الميلاد': 'birth_date',
  'محل الولادة': 'birth_place', 'مكان الولادة': 'birth_place',
  'الحالة الاجتماعية': 'marital_status', 'الحالة الزوجية': 'marital_status',
  'التحصيل الدراسي': 'education', 'التحصيل': 'education', 'الشهادة': 'education',
  'البطاقة الموحدة': 'national_id_number', 'رقم البطاقة الموحدة': 'national_id_number', 'الموحدة': 'national_id_number', 'رقم الهوية': 'national_id_number',
  'بطاقة السكن': 'residence_card_number', 'رقم بطاقة السكن': 'residence_card_number', 'السكن': 'residence_card_number',
  'المحافظة': 'governorate',
  'العنوان': 'address', 'عنوان السكن': 'address', 'محل السكن': 'address',
  'قريب الطوارئ': 'emergency_contact_name', 'اسم قريب الطوارئ': 'emergency_contact_name', 'شخص للطوارئ': 'emergency_contact_name',
  'هاتف الطوارئ': 'emergency_contact_phone', 'رقم الطوارئ': 'emergency_contact_phone',
  'فصيلة الدم': 'blood_type', 'فصيله الدم': 'blood_type', 'زمرة الدم': 'blood_type',
  'البريد': 'email', 'البريد الالكتروني': 'email', 'الايميل': 'email', 'email': 'email',
}
const normKeys = <V,>(o: Record<string, V>): Record<string, V> => Object.fromEntries(Object.entries(o).map(([k, v]) => [norm(k), v]))
const HEADER_SYNONYMS = normKeys(HEADER_SYNONYMS_RAW)
const CONTRACT_IN = normKeys(CONTRACT_IN_RAW); const GENDER_IN = normKeys(GENDER_IN_RAW); const MARITAL_IN = normKeys(MARITAL_IN_RAW)
/** رؤوس كشوف التصدير التي لا تقابلها حقول استيراد — تُتجاهل بصمت */
const IGNORED_HEADERS = new Set(['ت', '#', 'الحالة', 'حالة الراتب', 'اخر يوم عمل', 'نوع الانهاء', 'الحالة الوظيفية'].map(norm))
const cellText = (v: unknown): string => {
  if (v == null) return ''
  if (v instanceof Date) return `${v.getUTCFullYear()}-${String(v.getUTCMonth() + 1).padStart(2, '0')}-${String(v.getUTCDate()).padStart(2, '0')}`
  if (typeof v === 'object') { const o = v as { text?: string; result?: unknown; richText?: Array<{ text: string }> }; if (o.richText) return o.richText.map((t) => t.text).join(''); if (o.text != null) return String(o.text); if (o.result != null) return cellText(o.result) }
  return String(v).trim()
}
const matchHeader = (h: string): keyof ImportEmployeeRow | null => {
  const n = norm(h); if (!n) return null
  const exact = IMPORT_COLUMNS.find((x) => norm(x.header) === n || x.key === n)
  return exact?.key ?? HEADER_SYNONYMS[n] ?? null
}
/** يطبّع التاريخ من صيغ شائعة (2026-03-05 · 5/3/2026 · 05-03-2026 · 2026/03/05 · رقم تسلسلي Excel) إلى YYYY-MM-DD أو null إن تعذّر */
export function normalizeDate(v: string): string | null {
  const t = v.trim(); if (!t) return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t
  let m = t.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/); if (m) return `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`
  m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); if (m) return `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`
  if (/^\d{5}$/.test(t)) { const d = new Date(Date.UTC(1899, 11, 30) + Number(t) * 86400000); return d.toISOString().slice(0, 10) }
  return null
}
export interface ParsedImport {
  rows: ImportEmployeeRow[]
  /** رؤوس لم نتعرف عليها (بلا تكرار) */
  unknownHeaders: string[]
  /** الأعمدة الإلزامية غير الموجودة (الاسم فقط إلزامي؛ الرقم الوظيفي يمكن توليده) */
  missingRequired: string[]
  /** الأعمدة التي تعرّفنا عليها ورقم صف الرؤوس */
  mapped: Array<{ header: string; key: keyof ImportEmployeeRow }>
  headerRow: number
  /** صفوف تُجوهلت لأنها بلا اسم */
  skippedEmpty: number
  hasEmployeeNumber: boolean
  localErrors: Array<{ row: number; errors: string[] }>
}

/**
 * يحلّل ملف Excel إلى صفوف استيراد بمرونة: يكتشف صف الرؤوس تلقائياً (حتى لو سبقه عنوان مدمج كما في كشوف التصدير)،
 * يقبل مرادفات الرؤوس، يسحب ما هو موجود فقط (الأعمدة الناقصة أو الفارغة ليست مشكلة)، ويطبّع القيم العربية والتواريخ.
 */
export async function parseImportFile(file: Blob | ArrayBuffer | Uint8Array): Promise<ParsedImport> {
  const ExcelJS = await import('exceljs')
  const wb = new ExcelJS.Workbook()
  const buf = file instanceof Blob ? await file.arrayBuffer() : file
  await wb.xlsx.load(buf as ArrayBuffer)
  const base: ParsedImport = { rows: [], unknownHeaders: [], missingRequired: ['الاسم'], mapped: [], headerRow: 0, skippedEmpty: 0, hasEmployeeNumber: false, localErrors: [] }
  if (wb.worksheets.length === 0) return base
  // ① اكتشاف ورقة البيانات وصف الرؤوس: نفحص **كل** الأوراق، في كل ورقة أول 15 صفاً،
  // ونختار الصف الذي يطابق أكبر عدد من الرؤوس المعروفة (ويتضمن الاسم).
  // فحص الورقة الأولى وحدها كان يخفق حين يسبق ورقة البيانات ورقة مرجعية (القالب
  // الرسمي نفسه صار يبدأ بورقة «القيم المرجعية» كي تعمل القوائم المنسدلة).
  // عند التعادل تُقدَّم ورقة البيانات المعروفة، ثم الورقة الأسبق.
  let ws = wb.worksheets[0]!
  let best = { row: 0, score: 0, map: [] as Array<keyof ImportEmployeeRow | null>, headers: [] as string[] }
  for (const sheet of wb.worksheets) {
    const preferred = sheet.name === 'الموظفون' || sheet.name.toLowerCase() === 'employees' ? 1 : 0
    for (let rn = 1; rn <= Math.min(15, sheet.rowCount); rn++) {
      const row = sheet.getRow(rn); const map: Array<keyof ImportEmployeeRow | null> = []; const headers: string[] = []; let score = 0
      row.eachCell({ includeEmpty: true }, (c, col) => { const h = cellText(c.value); headers[col] = h; const k = matchHeader(h); map[col] = k; if (k) score++ })
      if (score > best.score && map.includes('full_name')) { best = { row: rn, score, map, headers }; ws = sheet }
      else if (score === best.score && score > 0 && preferred && ws.name !== 'الموظفون') { best = { row: rn, score, map, headers }; ws = sheet }
    }
  }
  if (!best.row) return base
  const { map, headers } = best
  const seenKeys = new Set<string>(); const mapped: ParsedImport['mapped'] = []; const unknown = new Set<string>()
  headers.forEach((h, col) => {
    const k = map[col]
    if (k) { if (seenKeys.has(k)) map[col] = null; else { seenKeys.add(k); mapped.push({ header: h, key: k }) } }
    else if (h && !IGNORED_HEADERS.has(norm(h))) unknown.add(h)
  })
  const hasNumber = seenKeys.has('employee_number')
  const rows: ImportEmployeeRow[] = []; const localErrors: ParsedImport['localErrors'] = []; let skipped = 0
  ws.eachRow((row, rn) => {
    if (rn <= best.row) return
    const rec: Record<string, string> = {}
    row.eachCell({ includeEmpty: false }, (c, col) => { const k = map[col]; if (k) { const t = cellText(c.value); if (t) rec[k] = t } })
    if (Object.keys(rec).length === 0) return
    const vals = Object.values(rec); if (vals.length >= 3 && new Set(vals).size === 1) return // صف مدمج (عنوان/تذييل) تتكرر قيمته في كل الخلايا
    if (rn === best.row + 1 && Object.entries(rec).every(([k, v]) => IMPORT_COLUMNS.find((c) => c.key === k)?.hint === v)) return // صف تلميحات القالب
    if (isSampleRow(rec)) return // صف مثال القالب — ليس بيانات
    if (!rec.full_name) { skipped++; return }
    const errs: string[] = []
    if (rec.contract_type) { const v = CONTRACT_IN[norm(rec.contract_type)]; if (v) rec.contract_type = v; else errs.push('HR_CONTRACT_INVALID') }
    if (rec.gender) { const v = GENDER_IN[norm(rec.gender)]; if (v) rec.gender = v; else errs.push('HR_GENDER_INVALID') }
    if (rec.marital_status) { const v = MARITAL_IN[norm(rec.marital_status)]; if (v) rec.marital_status = v; else errs.push('HR_MARITAL_INVALID') }
    for (const k of ['hire_date', 'birth_date'] as const) if (rec[k]) { const d = normalizeDate(rec[k]); if (d) rec[k] = d; else errs.push('HR_DATE_INVALID') }
    if (errs.length) localErrors.push({ row: rows.length + 1, errors: errs })
    rows.push(rec as unknown as ImportEmployeeRow)
  })
  return { rows, unknownHeaders: [...unknown], missingRequired: [], mapped, headerRow: best.row, skippedEmpty: skipped, hasEmployeeNumber: hasNumber, localErrors }
}

/** يولّد أرقاماً وظيفية للصفوف التي بلا رقم: بادئة + عدّاد يبدأ بعد أكبر رقم مستخدم بالبادئة نفسها */
export function assignEmployeeNumbers(rows: ImportEmployeeRow[], prefix: string, existing: string[]): ImportEmployeeRow[] {
  const p = prefix.trim() || 'EMP-'
  const used = new Set(existing)
  let counter = existing.filter((n) => n.startsWith(p)).reduce((m, n) => Math.max(m, Number(n.slice(p.length)) || 0), 0)
  return rows.map((r) => {
    if (r.employee_number?.trim()) { used.add(r.employee_number.trim()); return r }
    let next: string; do { counter += 1; next = `${p}${String(counter).padStart(4, '0')}` } while (used.has(next))
    used.add(next); return { ...r, employee_number: next }
  })
}

/** تقرير نتائج الاستيراد (لتنزيله بعد التنفيذ): صف لكل سجل مع الحالة والأخطاء بالعربية */
export function importReportSpec(results: ImportRowResult[], translate: (code: string) => string): ExportSpec<ImportRowResult> {
  return {
    title: 'تقرير استيراد الموظفين', sheetName: 'النتائج', fileName: `تقرير-الاستيراد-${today()}.xlsx`, rows: results,
    columns: [
      { key: 'row', header: 'رقم الصف', width: 8, value: (r) => r.row, align: 'center' },
      { key: 'employee_number', header: 'الرقم الوظيفي', width: 13, value: (r) => r.employee_number, align: 'center' },
      { key: 'full_name', header: 'الاسم', width: 26, value: (r) => r.full_name },
      { key: 'ok', header: 'النتيجة', width: 10, value: (r) => (r.ok ? 'تم' : 'مرفوض'), align: 'center' },
      { key: 'errors', header: 'الأخطاء', width: 60, value: (r) => r.errors.map(translate).join(' · ') },
    ],
  }
}

const today = () => baghdadDayKey()
