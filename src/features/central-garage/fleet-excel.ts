import { PARENT_SECTOR_LABELS_LIVE } from '@sdk/sectors.sdk'
/**
 * قاعدة بيانات الآليات ⇄ Excel — استرداد متعدد الأوراق (20261204000100)
 * ───────────────────────────────────────────────────────────────────────
 * • ورقة لكل منطقة: اسم الورقة = المنطقة (لا عمود منطقة). أوراق «تعليمات/ملخص» تُتجاهل.
 * • 7 أعمدة فقط: رقم DB* · اسم الآلية* · التصنيف* · الملكية* · الشفت* · اللوحة · الشاصي
 *   (* إلزامي) — الباقي (المؤجّر، العقد، التواريخ، السائق، الموديل، اللون، الملاحظات) يُكمَل يدوياً.
 * • القوائم المنسدلة في القالب تُبنى من قاعدة البيانات (المناطق/التصنيفات/الشفتات) لا من ثوابت.
 * • التصنيف والشفت يُترجمان رمزاً↔عربياً، والتحقق النهائي في قاعدة البيانات (fleet_vehicles_import).
 */
import type { Workbook } from 'exceljs'

export interface FleetExportRow {
  db_number: string; vehicle_name: string; vehicle_category: string; plate_number: string; chassis_number: string; sector_id: number; area_name: string; parent_sector: string; shift: string
  driver_name: string; driver_employee_number: string | null; ownership_type: string; lessor_name: string | null; rental_contract_no: string | null; rental_start_date: string | null; rental_end_date: string | null
  model_year: number | null; vehicle_color: string | null; specifications: string | null; has_photo: boolean; created_at: string
}
export interface FleetImportRow {
  db_number: string; vehicle_name?: string; vehicle_category?: string; plate_number?: string; chassis_number?: string; area?: string; shift?: string
  driver?: string; driver_employee_number?: string; ownership_type?: string; lessor_name?: string; rental_contract_no?: string; rental_start_date?: string; rental_end_date?: string
  model_year?: string; vehicle_color?: string; specifications?: string
}
export interface FleetImportResultRow { row: number; sheet?: string; db_number: string | null; vehicle_name: string | null; area: string | null; driver: string | null; driver_linked: boolean; action: 'inserted' | 'updated' | 'skipped'; ok: boolean; id: string | null; errors: string[]; warnings: string[] }
export interface FleetImportResult { dry_run: boolean; total: number; inserted: number; updated: number; skipped: number; failed: number; rows: FleetImportResultRow[] }

/** مرجع لبناء القالب: المناطق والتصنيفات والشفتات من قاعدة البيانات */
export interface FleetTemplateRefs {
  areas?: ReadonlyArray<{ id: number; name: string; parentSector?: string }>
  categories?: ReadonlyArray<{ code: string; label: string }>
  shifts?: ReadonlyArray<{ code: string; name: string }>
}

/** أوراق لا تُقرأ أبداً (تعليمات، ملخص، عقود الإيجار) */
export const SKIP_SHEETS = new Set(['تعليمات', 'ملخص', 'الملخص', 'عقود الايجار', 'عقود الإيجار', 'ورقة1', 'sheet1'])

/**
 * أعمدة ورقة المنطقة — 7 فقط.
 * `required` يعني: الصف يُرفض إن كان فارغاً (لا توليد ولا «أخرى» صامتة).
 */
export const FLEET_COLUMNS: Array<{ key: keyof FleetImportRow; header: string; required?: boolean; hint: string; width: number; list?: 'areas' | 'categories' | 'shifts' }> = [
  { key: 'db_number', header: 'رقم الآلية', required: true, hint: 'المعرّف الفريد — لا يتكرر (مثال: DB-101)', width: 14 },
  { key: 'vehicle_name', header: 'اسم الآلية', required: true, hint: 'مثال: كابسة 12 م³', width: 22 },
  { key: 'vehicle_category', header: 'التصنيف', required: true, hint: 'اختر من القائمة', width: 20, list: 'categories' },
  { key: 'ownership_type', header: 'الملكية', required: true, hint: 'آلية ذاتية أو آلية مؤجرة', width: 14 },
  { key: 'shift', header: 'الشفت', required: true, hint: 'اختر من القائمة', width: 16, list: 'shifts' },
  { key: 'plate_number', header: 'رقم اللوحة', hint: 'اختياري — يُكمل يدوياً لاحقاً', width: 16 },
  { key: 'chassis_number', header: 'رقم الشاصي', hint: 'اختياري — يُكمل يدوياً لاحقاً', width: 20 },
]
export const FLEET_OPTIONAL_HEADERS = FLEET_COLUMNS.filter((c) => !c.required).map((c) => c.header)
export const FLEET_REQUIRED_HEADERS = FLEET_COLUMNS.filter((c) => c.required).map((c) => c.header)

const CATEGORY_AR: Record<string, string> = {
  compactor_small: 'كابسة صغيرة', compactor_medium: 'كابسة وسط', compactor_large: 'كابسة كبيرة',
  kia: 'كيا', canter: 'كنتر', tak: 'تك', six: 'سكس', nasafa: 'نسافة', container_carrier: 'ناقلة حاويات مكبسية',
  truck: 'كميون', shovel: 'شفل', tipper: 'قلاب', tanker: 'تنكر', sweeper: 'كناسة', strat: 'استرات', other: 'أخرى',
}
import { shiftLabel, type ShiftOption } from '@sdk/hr-shifts.sdk'
const OWN_AR: Record<string, string> = { owned: 'آلية ذاتية', rented: 'آلية مؤجرة' }
const OWN_CODES: Record<string, string> = { owned: 'آلية ذاتية', rented: 'آلية مؤجرة' }
const PARENT_AR: Record<string, string> = PARENT_SECTOR_LABELS_LIVE
export const categoryLabel = (code: string) => CATEGORY_AR[code] ?? code
export const ownershipLabel = (code: string) => OWN_AR[code] ?? code
export const FLEET_OWNERSHIP_OPTIONS = [OWN_CODES.owned!, OWN_CODES.rented!]

export const FLEET_IMPORT_MESSAGES: Record<string, string> = {
  FLEET_IMPORT_DB_REQUIRED: 'رقم الآلية مفقود', FLEET_IMPORT_DUP_IN_FILE: 'رقم الآلية مكرر في الملف',
  FLEET_IMPORT_AREA_UNKNOWN: 'المنطقة غير معروفة (اسم الورقة يجب أن يطابق منطقة)',
  FLEET_IMPORT_SHIFT_INVALID: 'الشفت غير معروف — اختر شفتاً من القائمة', FLEET_IMPORT_SHIFT_REQUIRED: 'الشفت مطلوب',
  FLEET_IMPORT_CATEGORY_REQUIRED: 'التصنيف مطلوب', FLEET_IMPORT_CATEGORY_UNKNOWN: 'التصنيف غير معروف — اختر من القائمة',
  FLEET_IMPORT_NAME_REQUIRED: 'اسم الآلية مطلوب', FLEET_IMPORT_OWNERSHIP_REQUIRED: 'الملكية مطلوبة (آلية ذاتية / آلية مؤجرة)',
  FLEET_IMPORT_OWNERSHIP_INVALID: 'الملكية غير صالحة (ذاتية/مؤجرة)',
  GARAGE_LESSOR_REQUIRED: 'اسم المؤجّر إلزامي للآلية المؤجرة',
  FLEET_IMPORT_LESSOR_PLACEHOLDER: 'مؤجّر غير محدد — يُكمل يدوياً من صفحة الآلية',
  FLEET_IMPORT_DATE_INVALID: 'تاريخ إيجار غير صالح', FLEET_IMPORT_YEAR_INVALID: 'سنة الموديل غير صالحة',
  FLEET_IMPORT_DB_ARCHIVED: 'رقم الآلية يعود لآلية مؤرشفة — استرجعها من الأرشيف أولاً',
  GARAGE_VEHICLE_IDENTIFIER_DUPLICATE: 'اللوحة أو الشاصي مستخدم لآلية أخرى',
  FLEET_IMPORT_EMPTY: 'الملف بلا صفوف', FLEET_IMPORT_TOO_LARGE: 'الملف أكبر من 3000 صف',
  FLEET_IMPORT_NAME_GENERATED: 'اسم الآلية وُلّد من التصنيف ورقمها',
  FLEET_IMPORT_PLATE_PLACEHOLDER: 'بلا لوحة — وُضعت قيمة مؤقتة، أكملها لاحقاً',
  FLEET_IMPORT_CHASSIS_PLACEHOLDER: 'بلا شاصي — وُضعت قيمة مؤقتة، أكملها لاحقاً',
  FLEET_IMPORT_DRIVER_MISSING: 'بلا سائق — يُسند لاحقاً من صفحة الآلية',
  FLEET_IMPORT_DRIVER_NOT_LINKED: 'السائق غير موجود في الموارد البشرية — حُفظ الاسم نصاً',
  FLEET_IMPORT_PHOTO_MISSING: 'بلا صورة — أضفها لاحقاً من صفحة الآلية',
  FLEET_IMPORT_EXISTS_SKIPPED: 'موجود مسبقاً — تُجوهل (التحديث معطّل)',
  FLEET_IMPORT_VEHICLE_IN_FIELD: 'الآلية في الميدان — لم يُغيَّر السائق ولا الشفت',
}
export const fleetImportMessage = (code: string) => FLEET_IMPORT_MESSAGES[code] ?? code

const HEAD_FILL = 'FF083344'
const REQUIRED_FILL = 'FFB91C1C'
const thin = () => { const s = { style: 'thin' as const, color: { argb: 'FFCBD5E1' } }; return { top: s, bottom: s, left: s, right: s } }
/** اسم ورقة صالح: ≤31 حرفاً، بلا \ / ? * [ ] : */
const safeSheetName = (raw: string, used: Set<string>) => {
  const base = raw.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 28) || 'ورقة'
  let name = base; let i = 2
  while (used.has(name)) name = `${base.slice(0, 26)} ${i++}`
  used.add(name); return name
}

/** صفوف التصدير → قيم الأعمدة السبعة */
export function fleetExportValues(r: FleetExportRow, shifts?: readonly Pick<ShiftOption, 'code' | 'name'>[] | null): string[] {
  return [r.db_number, r.vehicle_name, categoryLabel(r.vehicle_category), ownershipLabel(r.ownership_type), shiftLabel(r.shift, shifts), r.plate_number, r.chassis_number]
}

/**
 * بناء الملف: قالب فارغ (ورقة تعليمات + ورقة لكل منطقة) أو تصدير كامل (ورقة لكل منطقة + ملخص).
 * القوائم المنسدلة تُبنى من `refs` الواردة من قاعدة البيانات.
 */
export async function buildFleetWorkbook(
  rows: FleetExportRow[],
  opts: { template?: boolean; shifts?: readonly Pick<ShiftOption, 'code' | 'name'>[] | null; refs?: FleetTemplateRefs } = {},
): Promise<Workbook> {
  const ExcelJS = await import('exceljs')
  const wb = new ExcelJS.Workbook(); wb.creator = 'شركة جزيرة الأكارم — غرفة العمليات'; wb.created = new Date()
  const used = new Set<string>()
  const shifts = opts.shifts ?? opts.refs?.shifts ?? null
  const categories = opts.refs?.categories ?? Object.entries(CATEGORY_AR).map(([code, label]) => ({ code, label }))
  const areas = opts.refs?.areas ?? []
  const listShifts = (shifts ?? []).map((s) => s.name)

  // ── ورقة تعليمات (لا تُقرأ عند الاستيراد) ──
  if (opts.template) {
    const g = wb.addWorksheet(safeSheetName('تعليمات', used), { views: [{ rightToLeft: true }], pageSetup: { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } })
    const lines: Array<[string, boolean]> = [
      ['كيفية الاسترداد من Excel', true],
      ['', false],
      ['١. ورقة لكل منطقة — اسم الورقة هو المنطقة، لا تكتب عمود منطقة داخل الورقة.', false],
      ['٢. الصف الأول في كل ورقة هو الرؤوس — لا تحذفه ولا تغيّر أسماءه.', false],
      ['٣. الأعمدة ذات العلامة (*) إلزامية؛ الصف ينقصه عمود إلزامي يُرفض كاملاً.', false],
      ['٤. أعمدة اختيارية: رقم اللوحة، رقم الشاصي — تُكمل يدوياً من المنصة لاحقاً.', false],
      ['٥. ما ليس في هذا الملف (المؤجّر، العقد، التواريخ، السائق، الموديل، اللون، الملاحظات) يُكمل يدوياً.', false],
      ['٦. ورقة «الملخص» تُولَّد عند التصدير فقط، ولا تُقرأ عند الاستيراد.', false],
      ['٧. لا تكرّر رقم الآلية في الملف — الصف المكرر يُرفض.', false],
      ['', false],
      ['الأعمدة', true],
      ...FLEET_COLUMNS.map((c) => [`${c.header}${c.required ? ' *' : ''} — ${c.hint}`, false] as [string, boolean]),
      ['', false],
      ['التصنيفات المعتمدة', true],
      ...categories.map((c) => [c.label, false] as [string, boolean]),
      ['', false],
      ['الشفتات المعتمدة', true],
      ...(listShifts.length ? listShifts.map((s) => [s, false] as [string, boolean]) : [['(تُقرأ من قائمة الموارد البشرية)', false] as [string, boolean]]),
      ['', false],
      ['المناطق', true],
      ...(areas.length ? areas.map((a) => [a.name, false] as [string, boolean]) : [['(تُقرأ من سجل المناطق)', false] as [string, boolean]]),
    ]
    lines.forEach(([text, bold]) => { const row = g.addRow([text]); row.getCell(1).font = { bold, size: bold ? 12 : 10, color: { argb: bold ? 'FF0F172A' : 'FF475569' } } })
    g.getColumn(1).width = 78
  }

  // ── أوراق المناطق ──
  const byArea = new Map<string, FleetExportRow[]>()
  rows.forEach((r) => { const k = String(r.sector_id); byArea.set(k, [...(byArea.get(k) ?? []), r]) })

  const buildAreaSheet = (areaName: string, areaRows: FleetExportRow[]) => {
    const ws = wb.addWorksheet(safeSheetName(areaName, used), { views: [{ rightToLeft: true, state: 'frozen', ySplit: 2 }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } })
    const head = ws.addRow(FLEET_COLUMNS.map((c) => c.header + (c.required ? ' *' : '')))
    head.height = 26
    head.eachCell((c, i) => {
      const col = FLEET_COLUMNS[i - 1]
      c.font = { bold: true, color: { argb: 'FFFFFFFF' } }
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: col?.required ? REQUIRED_FILL : HEAD_FILL } }
      c.alignment = { horizontal: 'center', vertical: 'middle' }; c.border = thin()
    })
    const hints = ws.addRow(FLEET_COLUMNS.map((c) => c.hint))
    hints.eachCell((c) => { c.font = { italic: true, size: 9, color: { argb: 'FF64748B' } }; c.alignment = { wrapText: true, vertical: 'top' } })
    hints.height = 30
    FLEET_COLUMNS.forEach((c, i) => { ws.getColumn(i + 1).width = c.width })

    // قوائم منسدلة حقيقية (تُفعّل على 1000 صف)
    const listFor = (kind?: 'areas' | 'categories' | 'shifts') =>
      kind === 'categories' ? categories.map((c) => c.label) : kind === 'shifts' ? listShifts : []
    FLEET_COLUMNS.forEach((c, idx) => {
      const values = c.key === 'ownership_type' ? FLEET_OWNERSHIP_OPTIONS : listFor(c.list)
      if (!values.length) return
      const col = String.fromCharCode(65 + idx)
      ;(ws as unknown as { dataValidations: { add: (r: string, v: unknown) => void } }).dataValidations.add(`${col}3:${col}1000`, {
        type: 'list', allowBlank: !c.required, formulae: [`"${values.join(',')}"`], showErrorMessage: true,
        errorTitle: 'قيمة غير معتمدة', error: 'اختر من القائمة المنسدلة', showInputMessage: true, promptTitle: c.header, prompt: c.hint,
      })
    })
    // لا عمود منطقة (اسم الورقة هو المنطقة) ولا خلية توثيق جانبية — كانت تلوّث صف الرؤوس
    areaRows.forEach((r, i) => {
      const row = ws.addRow(fleetExportValues(r, shifts))
      row.eachCell((c) => { c.border = thin(); c.alignment = { vertical: 'middle', horizontal: 'center' }; if (i % 2) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } } })
    })
    if (areaRows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(2, 1 + areaRows.length), column: FLEET_COLUMNS.length } }
    return ws
  }

  const template = opts.template ?? false
  if (template) {
    // قالب فارغ: ورقة لكل منطقة من السجل (أو ورقة واحدة إن لم يصل السجل)
    if (areas.length) areas.forEach((a) => buildAreaSheet(a.name, []))
    else buildAreaSheet('الآليات', [])
  } else {
    // تصدير: منطقة لكل ورقة حسب البيانات
    const sorted = [...byArea.entries()].sort((a, b) => Number(a[0]) - Number(b[0]))
    sorted.forEach(([, areaRows]) => {
      const first = areaRows[0]!
      buildAreaSheet(`${first.area_name}`, areaRows)
    })
    if (!rows.length) buildAreaSheet('الآليات', [])
    // ملخص (يُصدَّر فقط)
    const sum = wb.addWorksheet('الملخص', { views: [{ rightToLeft: true }] })
    sum.addRow(['القاطع', 'المنطقة', 'عدد الآليات']).font = { bold: true }
    const groups = new Map<string, number>()
    rows.forEach((r) => { const k = `${PARENT_AR[r.parent_sector] ?? r.parent_sector}|${r.area_name}`; groups.set(k, (groups.get(k) ?? 0) + 1) })
    ;[...groups.entries()].forEach(([k, n]) => { const [p, a] = k.split('|'); sum.addRow([p, a, n]) })
    sum.addRow(['الإجمالي', '', rows.length]).font = { bold: true }
    ;[16, 22, 12].forEach((w, i) => { sum.getColumn(i + 1).width = w })
  }
  return wb
}

export async function downloadWorkbook(wb: Workbook, fileName: string) {
  const buf = await wb.xlsx.writeBuffer()
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = fileName; a.click(); URL.revokeObjectURL(url)
}

// ─── التحليل ───
const norm = (s: string) => s.replace(/\s*\*$/, '').replace(/[\u0610-\u061A\u064B-\u065F]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim().toLowerCase()
const SYNONYMS_RAW: Record<string, keyof FleetImportRow> = {
  'رقم الاليه': 'db_number', 'رقم الآلية': 'db_number', 'رقم db': 'db_number', 'db': 'db_number', 'db number': 'db_number', 'db_number': 'db_number', 'الرقم': 'db_number', 'رقم دي بي': 'db_number', 'دي بي': 'db_number', 'رقم الدائره': 'db_number', 'رقم الدائرة': 'db_number',
  'اسم الاليه': 'vehicle_name', 'اسم الآلية': 'vehicle_name', 'الاليه': 'vehicle_name', 'الاسم': 'vehicle_name', 'name': 'vehicle_name', 'vehicle': 'vehicle_name', 'vehicle_name': 'vehicle_name',
  'التصنيف': 'vehicle_category', 'النوع': 'vehicle_category', 'نوع الاليه': 'vehicle_category', 'الصنف': 'vehicle_category', 'category': 'vehicle_category', 'type': 'vehicle_category',
  'رقم اللوحه': 'plate_number', 'اللوحه': 'plate_number', 'رقم السياره': 'plate_number', 'plate': 'plate_number', 'plate_number': 'plate_number',
  'رقم الشاصي': 'chassis_number', 'الشاصي': 'chassis_number', 'الشاسيه': 'chassis_number', 'رقم الشاسيه': 'chassis_number', 'chassis': 'chassis_number', 'vin': 'chassis_number',
  'المنطقه': 'area', 'رقم المنطقه': 'area', 'القاطع': 'area', 'القاطع والمنطقه': 'area', 'area': 'area', 'sector': 'area', 'sector_id': 'area',
  'الشفت': 'shift', 'الوجبه': 'shift', 'shift': 'shift',
  'السائق': 'driver', 'اسم السائق': 'driver', 'driver': 'driver', 'driver_name': 'driver',
  'الرقم الوظيفي للسائق': 'driver_employee_number', 'رقم السائق': 'driver_employee_number', 'الرقم الوظيفي': 'driver_employee_number', 'رقم بصمه السائق': 'driver_employee_number', 'driver_employee_number': 'driver_employee_number',
  'الملكيه': 'ownership_type', 'نوع الملكيه': 'ownership_type', 'ownership': 'ownership_type', 'ownership_type': 'ownership_type',
  'المؤجر': 'lessor_name', 'الموجر': 'lessor_name', 'اسم المؤجر': 'lessor_name', 'شركه الايجار': 'lessor_name', 'lessor': 'lessor_name',
  'رقم عقد الايجار': 'rental_contract_no', 'رقم العقد': 'rental_contract_no', 'العقد': 'rental_contract_no',
  'بدايه الايجار': 'rental_start_date', 'بدايه العقد': 'rental_start_date', 'من': 'rental_start_date',
  'نهايه الايجار': 'rental_end_date', 'نهايه العقد': 'rental_end_date', 'الى': 'rental_end_date',
  'الموديل': 'model_year', 'سنه الصنع': 'model_year', 'سنه الموديل': 'model_year', 'model': 'model_year', 'year': 'model_year',
  'اللون': 'vehicle_color', 'لون الاليه': 'vehicle_color', 'color': 'vehicle_color',
  'المواصفات': 'specifications', 'ملاحظات': 'specifications', 'الملاحظات': 'specifications', 'notes': 'specifications',
}
const SYNONYMS = Object.fromEntries(Object.entries(SYNONYMS_RAW).map(([k, v]) => [norm(k), v])) as Record<string, keyof FleetImportRow>
const IGNORED = new Set(['ت', '#', 'الحاله', 'صوره', 'تاريخ الاضافه'].map(norm))
const cellText = (v: unknown): string => {
  if (v == null) return ''
  if (v instanceof Date) return `${v.getUTCFullYear()}-${String(v.getUTCMonth() + 1).padStart(2, '0')}-${String(v.getUTCDate()).padStart(2, '0')}`
  if (typeof v === 'object') { const o = v as { text?: string; result?: unknown; richText?: Array<{ text: string }> }; if (o.richText) return o.richText.map((t) => t.text).join(''); if (o.text != null) return String(o.text); if (o.result != null) return cellText(o.result) }
  return String(v).trim()
}
export const matchFleetHeader = (h: string): keyof FleetImportRow | null => {
  const n = norm(h); if (!n) return null
  return FLEET_COLUMNS.find((c) => norm(c.header) === n || c.key === n)?.key ?? SYNONYMS[n] ?? null
}
export function normalizeDate(v: string): string | null {
  const t = v.trim(); if (!t) return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t
  let m = t.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/); if (m) return `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`
  m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); if (m) return `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`
  if (/^\d{5}$/.test(t)) return new Date(Date.UTC(1899, 11, 30) + Number(t) * 86400000).toISOString().slice(0, 10)
  return null
}
/** «4 - القاطع الرابع» (صيغة تصديرنا) → «4» */
const areaValue = (v: string) => { const m = v.match(/^\s*(\d+)\s*[-–]/); return m ? m[1]! : v }

export interface ParsedSheetInfo { sheet: string; area: string | null; areaId: number | null; headerRow: number; rows: number; errors: Array<{ row: number; errors: string[] }>; unknownHeaders: string[]; skipped: number; missingRequired: string[] }
export interface ParsedFleetImport {
  rows: FleetImportRow[]
  mapped: Array<{ header: string; key: keyof FleetImportRow }>
  unknownHeaders: string[]
  headerRow: number
  skippedEmpty: number
  missingRequired: string[]
  localErrors: Array<{ row: number; errors: string[] }>
  /** تفصيل لكل ورقة قُرئت — يُعرض في الحوار ليعرف المستخدم مصير كل ورقة */
  sheets: ParsedSheetInfo[]
  /** أوراق تُجوهلت (تعليمات/ملخص) */
  ignoredSheets: string[]
}

/** يطابق اسم الورقة بمنطقة من السجل: بالاسم أو برقمها «1» أو «منطقة 1» */
function resolveAreaByName(sheetName: string, areas: ReadonlyArray<{ id: number; name: string }>): { id: number; name: string } | null {
  const raw = sheetName.trim()
  const n = norm(raw)
  const fromNum = norm(raw).replace(/^(منطقه|المنطقه|قاطع|القاطع)\s*/, '')
  if (/^\d+$/.test(fromNum)) { const a = areas.find((x) => String(x.id) === fromNum); if (a) return a }
  const direct = areas.find((a) => norm(a.name) === n)
  if (direct) return direct
  const loose = areas.find((a) => norm(a.name) === fromNum)
  return loose ?? null
}

export async function parseFleetFile(
  file: Blob | ArrayBuffer | Uint8Array,
  opts: { areas?: ReadonlyArray<{ id: number; name: string }> } = {},
): Promise<ParsedFleetImport> {
  const ExcelJS = await import('exceljs')
  const wb = new ExcelJS.Workbook()
  const buf = file instanceof Blob ? await file.arrayBuffer() : file
  await wb.xlsx.load(buf as ArrayBuffer)
  const areas = opts.areas ?? []
  const base: ParsedFleetImport = { rows: [], mapped: [], unknownHeaders: [], headerRow: 0, skippedEmpty: 0, missingRequired: [], localErrors: [], sheets: [], ignoredSheets: [] }
  if (!wb.worksheets.length) return base

  const rows: FleetImportRow[] = []
  const localErrors: ParsedFleetImport['localErrors'] = []
  const sheets: ParsedSheetInfo[] = []
  const ignoredSheets: string[] = []
  const unknownAll = new Set<string>()
  let mappedFirst: ParsedFleetImport['mapped'] = []
  let headerRowFirst = 0
  let missingRequiredFirst: string[] = []
  let skippedTotal = 0

  for (const ws of wb.worksheets) {
    const sheetName = ws.name
    if (SKIP_SHEETS.has(norm(sheetName))) { ignoredSheets.push(sheetName); continue }
    if (!ws.rowCount) continue

    // اكتشاف صف الرؤوس داخل أول 15 صفاً
    let best = { row: 0, score: 0, map: [] as Array<keyof FleetImportRow | null>, headers: [] as string[] }
    for (let rn = 1; rn <= Math.min(15, ws.rowCount); rn++) {
      const row = ws.getRow(rn); const map: Array<keyof FleetImportRow | null> = []; const headers: string[] = []; let score = 0
      row.eachCell({ includeEmpty: true }, (c, col) => { const h = cellText(c.value); headers[col] = h; const k = matchFleetHeader(h); map[col] = k; if (k) score++ })
      if (score > best.score && map.includes('db_number')) best = { row: rn, score, map, headers }
    }
    if (!best.row) continue   // ورقة بلا رؤوس مفهومة → تُتجاهل (لا تُوقف الملف)

    const seenKeys = new Set<string>(); const mapped: ParsedFleetImport['mapped'] = []; const unknown = new Set<string>()
    best.headers.forEach((h, col) => {
      const k = best.map[col]
      if (k) { if (seenKeys.has(k)) best.map[col] = null; else { seenKeys.add(k); mapped.push({ header: h, key: k }) } }
      else if (h && !IGNORED.has(norm(h))) unknown.add(h)
    })
    unknown.forEach((u) => unknownAll.add(u))

    // المنطقة: اسم الورقة أولاً، ثم رقم في خاصية الورقة، ثم عمود «المنطقة» إن وُجد
    const areaFromSheet = resolveAreaByName(sheetName, areas)
    const areaId = areaFromSheet?.id ?? null
    const areaName = areaFromSheet?.name ?? null

    const sheetRowsStart = rows.length
    const sheetErrors: Array<{ row: number; errors: string[] }> = []
    let sheetSkipped = 0

    ws.eachRow((row, rn) => {
      if (rn <= best.row) return
      const rec: Record<string, string> = {}
      row.eachCell({ includeEmpty: false }, (c, col) => { const k = best.map[col]; if (k) { const t = cellText(c.value); if (t) rec[k] = t } })
      if (Object.keys(rec).length === 0) return
      // صف التلميحات (يأتي مباشرة بعد الرؤوس في قالبنا) — يُتجاهل إن طابق نصف خلاياه تلميحاتها
      if (rn === best.row + 1) {
        const cells = Object.entries(rec)
        const hits = cells.filter(([k, v]) => {
          const col = FLEET_COLUMNS.find((c) => c.key === k)
          return col != null && (col.hint === v || norm(col.hint).startsWith(norm(v)))
        }).length
        if (cells.length > 0 && hits >= Math.max(2, Math.ceil(cells.length / 2))) return
      }
      if (!rec.db_number) { sheetSkipped++; return }
      // المنطقة: من الورقة (تتغلب) وإلا ما في الصف
      if (areaId != null) rec.area = String(areaId)
      else if (rec.area) rec.area = areaValue(rec.area)
      const errs: string[] = []
      for (const k of ['rental_start_date', 'rental_end_date'] as const) if (rec[k]) { const d = normalizeDate(rec[k]!); if (d) rec[k] = d; else errs.push('FLEET_IMPORT_DATE_INVALID') }
      if (!rec.area) errs.push('FLEET_IMPORT_AREA_UNKNOWN')
      if (errs.length) { sheetErrors.push({ row: rows.length + 1, errors: errs }); localErrors.push({ row: rows.length + 1, errors: errs }) }
      rows.push(rec as unknown as FleetImportRow)
    })

    skippedTotal += sheetSkipped
    sheets.push({
      sheet: sheetName, area: areaName, areaId, headerRow: best.row,
      rows: rows.length - sheetRowsStart,
      errors: sheetErrors, unknownHeaders: [...unknown], skipped: sheetSkipped,
      missingRequired: FLEET_COLUMNS.filter((c) => c.required && !seenKeys.has(c.key)).map((c) => c.header),
    })
    if (!mappedFirst.length) { mappedFirst = mapped; headerRowFirst = best.row; missingRequiredFirst = sheets[sheets.length - 1]!.missingRequired }
  }

  return {
    rows, mapped: mappedFirst, unknownHeaders: [...unknownAll], headerRow: headerRowFirst,
    skippedEmpty: skippedTotal, missingRequired: missingRequiredFirst, localErrors,
    sheets, ignoredSheets,
  }
}
