import type { Row, Workbook, Worksheet } from 'exceljs'
import type {
  MapPlanAssignment,
  MapPlanDailyItem,
  MapPlanDailyResult,
  MapPlanTemplateDraft,
  MapPlanUnplannedPlace,
} from '@sdk/map-plans.sdk'
import type { PlanPeriodMetrics } from './plan-metrics'
import { planOutcomePresentation } from './plan-detail'
import { saveBlob } from '@lib/export/download'

export interface PlanDailyExportRow {
  day: string
  result: MapPlanDailyResult | null
}

export interface MapPlanResultsExport {
  assignment: MapPlanAssignment
  from: string
  to: string
  period: PlanPeriodMetrics
  dailyRows: PlanDailyExportRow[]
  detailResult: MapPlanDailyResult | null
  dailyItems: MapPlanDailyItem[]
  unplannedPlaces: MapPlanUnplannedPlace[]
}

const nf = new Intl.NumberFormat('ar-IQ-u-nu-latn')
const pct = (value: number | null | undefined) =>
  value == null
    ? '—'
    : `${new Intl.NumberFormat('ar-IQ-u-nu-latn', { maximumFractionDigits: 1 }).format(value)}٪`
const n = (value: number | null | undefined) => (value == null ? '—' : nf.format(value))
const dayState = (result: MapPlanDailyResult | null) =>
  result
    ? result.state === 'complete'
      ? 'مكتمل'
      : `غير مكتمل${result.incompleteReason ? ` · ${result.incompleteReason}` : ''}`
    : 'لا توجد لقطة'
const kindLabel = (kind: 'street' | 'alley') => (kind === 'street' ? 'شارع' : 'زقاق')
const statusLabel = (status: MapPlanAssignment['status']) =>
  status === 'active' ? 'مفعّل' : 'ملغى'
const assigneeTypeLabel = (type: MapPlanAssignment['assigneeType']) =>
  type === 'vehicle' ? 'آلية' : type === 'employee_driver' ? 'سائق موظف' : 'سائق متعهد'
const driverNamesForPeriod = (rows: PlanDailyExportRow[]) =>
  [
    ...new Set(rows.flatMap(({ result }) => result?.driverNamesSnapshot ?? []).filter(Boolean)),
  ].join('، ') || 'لا توجد أسماء سائقين مثبتة في لقطات الأيام'
const assigneeContext = (assignment: MapPlanAssignment, drivers: string) => ({
  vehicle: assignment.assigneeType === 'vehicle' ? assignment.assigneeName : '—',
  driver: assignment.assigneeType === 'vehicle' ? drivers : assignment.assigneeName,
})

function styleHeader(row: Row) {
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B4F8A' } }
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
  })
}

function addTableSheet(
  workbook: Workbook,
  name: string,
  title: string,
  headers: string[],
  rows: unknown[][],
  widths: number[],
): Worksheet {
  const sheet = workbook.addWorksheet(name, {
    views: [{ rightToLeft: true, state: 'frozen', ySplit: 3 }],
  })
  sheet.addRow([title])
  sheet.mergeCells(1, 1, 1, headers.length)
  sheet.getRow(1).font = { bold: true, size: 14, color: { argb: 'FF0B3D6B' } }
  sheet.addRow([
    `شركة جزيرة الأكارم · أُنشئ ${new Date().toLocaleString('en-GB', { timeZone: 'Asia/Baghdad', hour12: false })}`,
  ])
  sheet.mergeCells(2, 1, 2, headers.length)
  sheet.getRow(2).font = { italic: true, size: 9, color: { argb: 'FF64748B' } }
  const header = sheet.addRow(headers)
  styleHeader(header)
  rows.forEach((values, index) => {
    const row = sheet.addRow(values)
    if (index % 2 === 1) {
      row.eachCell((cell) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } }
      })
    }
    row.eachCell((cell) => {
      cell.alignment = { vertical: 'top', wrapText: true }
    })
  })
  widths.forEach((width, index) => {
    sheet.getColumn(index + 1).width = width
  })
  if (rows.length)
    sheet.autoFilter = {
      from: { row: 3, column: 1 },
      to: { row: rows.length + 3, column: headers.length },
    }
  return sheet
}

async function downloadWorkbook(workbook: Workbook, filename: string) {
  const buffer = await workbook.xlsx.writeBuffer()
  saveBlob(
    new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    filename,
  )
}

function resultSummaryRows(report: MapPlanResultsExport): unknown[][] {
  const { assignment, period } = report
  const drivers = driverNamesForPeriod(report.dailyRows)
  const assignees = assigneeContext(assignment, drivers)
  return [
    ['القالب', assignment.templateName],
    ['الخطة المختارة', assignment.planName],
    ['إصدار القالب', n(assignment.versionNo)],
    ['رقم التفعيل', assignment.assignmentId],
    ['نوع الإسناد', assigneeTypeLabel(assignment.assigneeType)],
    ['الآلية المسندة', assignees.vehicle],
    ['السائق المسند / المثبت في الأيام', assignees.driver],
    ['حالة التفعيل', statusLabel(assignment.status)],
    ['مدة التفعيل', `${assignment.startsOn} — ${assignment.endsOn}`],
    ['سبب الإلغاء', assignment.cancelReason ?? '—'],
    ['فترة التقرير', `${report.from} — ${report.to}`],
    ['الأيام المتوقعة', n(period.expectedDays)],
    ['الأيام المكتملة', n(period.completeDays)],
    ['الأيام غير المكتملة', n(period.incompleteDays)],
    ['الأيام بلا لقطة', n(period.missingDays)],
    ['إجمالي فرص الأماكن المكتملة', n(period.plannedOpportunities)],
    ['الزيارات المؤكدة', n(period.confirmedOpportunities)],
    ['الزيارات غير المؤكدة', n(period.uncertainOpportunities)],
    ['أماكن بلا زيارة مؤكدة', n(period.missedOpportunities)],
    ['الالتزام الموزون', pct(period.weightedCompliancePct)],
    ['متوسط الالتزام اليومي', pct(period.averageDailyCompliancePct)],
    ['نسبة زيارة المكان بأي حالة', pct(period.anyVisitPct)],
    ['أماكن غير مدرجة ضمن التفعيلات', n(report.unplannedPlaces.length)],
    [
      'ملاحظة النطاق',
      'تفاصيل الزيارات مقتصرة على عناصر الخطة المختارة. لا تُدرج زيارات GPS خارج الخطة في الملف.',
    ],
  ]
}

function dailyRowsForExcel(rows: PlanDailyExportRow[], assignment: MapPlanAssignment) {
  return rows.map(({ day, result }) => {
    const driverNames = result?.driverNamesSnapshot.join('، ') || '—'
    return [
      day,
      dayState(result),
      result ? n(result.plannedItems) : '—',
      result?.state === 'complete' ? n(result.confirmedItems) : '—',
      result?.state === 'complete' ? n(result.uncertainItems) : '—',
      result?.state === 'complete' ? n(result.missedItems) : '—',
      result?.state === 'complete' ? pct(result.compliancePct) : '—',
      result?.state === 'complete' ? pct(result.anyVisitPct) : '—',
      result?.assigneeNameSnapshot ?? assignment.assigneeName,
      result?.vehicleDbSnapshot ?? assignment.vehicleDb ?? '—',
      driverNames,
    ]
  })
}

function detailRowsForExcel(report: MapPlanResultsExport) {
  const context = assigneeContext(
    report.assignment,
    report.detailResult?.driverNamesSnapshot.join('، ') || '—',
  )
  return report.dailyItems.map((item) => [
    report.detailResult?.targetDay ?? '—',
    report.assignment.templateName,
    report.assignment.planName,
    report.detailResult?.assigneeNameSnapshot ?? report.assignment.assigneeName,
    context.vehicle,
    item.zoneCode,
    item.zoneName,
    item.mahallaCode ?? '—',
    kindLabel(item.placeKind),
    item.placeCode,
    item.placeName ?? '—',
    planOutcomePresentation(item.outcome, report.detailResult?.state ?? 'incomplete').label,
    n(item.visitsCount),
    n(item.confirmedVisits),
    item.dwellSeconds == null ? '—' : `${n(Math.round(item.dwellSeconds / 60))} د`,
    item.exceptionReason ?? '—',
  ])
}

function unplannedRowsForExcel(rows: MapPlanUnplannedPlace[]) {
  return rows.map((place) => [
    place.zoneCode,
    place.zoneName,
    kindLabel(place.placeKind),
    place.placeCode,
    place.placeName ?? '—',
    place.mahallaCode ?? '—',
    place.streetKind ?? '—',
  ])
}

export async function exportMapPlanResultsExcel(report: MapPlanResultsExport): Promise<void> {
  const ExcelJS = await import('exceljs')
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'شركة جزيرة الأكارم — غرفة العمليات'
  workbook.created = new Date()
  addTableSheet(
    workbook,
    'ملخص الفترة',
    `نتائج التفعيل — ${report.assignment.templateName} — ${report.assignment.planName}`,
    ['البند', 'القيمة'],
    resultSummaryRows(report),
    [34, 72],
  )
  addTableSheet(
    workbook,
    'الأداء اليومي',
    `الأداء اليومي · ${report.assignment.assigneeName} · ${report.from} — ${report.to}`,
    [
      'اليوم',
      'حالة اللقطة',
      'المخطط',
      'المؤكد',
      'غير المؤكد',
      'لم تُزر',
      'الالتزام',
      'زيارة بأي حالة',
      'المسند في اللقطة',
      'رقم DB',
      'السائقون المثبتون',
    ],
    dailyRowsForExcel(report.dailyRows, report.assignment),
    [14, 34, 12, 12, 14, 12, 12, 16, 28, 12, 35],
  )
  addTableSheet(
    workbook,
    'تفاصيل الخطة',
    `تفاصيل يوم ${report.detailResult?.targetDay ?? 'غير محدد'} · كل صف هنا من الخطة المختارة فقط`,
    [
      'اليوم',
      'القالب',
      'الخطة',
      'المسند في اليوم',
      'الآلية',
      'الزون',
      'اسم الزون',
      'المحلة',
      'النوع',
      'الكود',
      'المكان',
      'حالة المكان',
      'الزيارات ضمن الخطة',
      'المؤكدة',
      'المكوث',
      'استثناء موثق',
    ],
    detailRowsForExcel(report),
    [14, 24, 24, 28, 24, 14, 24, 12, 12, 16, 30, 28, 18, 14, 14, 34],
  )
  addTableSheet(
    workbook,
    'أماكن غير مدرجة',
    `مخزون الخريطة غير المدرج ضمن أي خطة مفعّلة · ${report.from} — ${report.to} · بلا بيانات زيارات`,
    ['كود الزون', 'الزون', 'النوع', 'الكود', 'اسم المكان', 'المحلة', 'نوع الشارع'],
    unplannedRowsForExcel(report.unplannedPlaces),
    [14, 24, 12, 18, 32, 14, 18],
  )
  await downloadWorkbook(workbook, `نتائج-خطط-الشركة-${report.from}_${report.to}.xlsx`)
}

function templateActivationRows(assignments: MapPlanAssignment[]) {
  return assignments.map((assignment) => [
    assignment.planName,
    assignment.versionNo,
    assigneeTypeLabel(assignment.assigneeType),
    assignment.assigneeType === 'vehicle' ? assignment.assigneeName : '—',
    assignment.assigneeType === 'vehicle'
      ? 'تُعرض أسماء السائقين في نتائج اليوم'
      : assignment.assigneeName,
    assignment.assigneeName,
    assignment.startsOn,
    assignment.endsOn,
    statusLabel(assignment.status),
    assignment.vehicleDb ?? '—',
    assignment.itemCount,
    assignment.cancelReason ?? '—',
  ])
}

function templateLocationRows(template: MapPlanTemplateDraft) {
  return template.plans.flatMap((plan) =>
    plan.items.map((item) => [
      plan.planOrder,
      plan.name,
      item.zone_code,
      item.zone_name,
      kindLabel(item.place_kind),
      item.place_code,
      item.place_name ?? '—',
      item.mahalla_code ?? '—',
      item.street_kind ?? '—',
    ]),
  )
}

export async function exportMapPlanTemplateExcel(
  template: MapPlanTemplateDraft,
  assignments: MapPlanAssignment[],
): Promise<void> {
  const ExcelJS = await import('exceljs')
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'شركة جزيرة الأكارم — غرفة العمليات'
  workbook.created = new Date()
  addTableSheet(
    workbook,
    'تعريف القالب',
    `القالب الكامل — ${template.name}`,
    ['البند', 'القيمة'],
    [
      ['اسم القالب', template.name],
      ['الوصف', template.description ?? '—'],
      ['رقم الإصدار', template.versionNo],
      ['عدد الخطط', template.plans.length],
      ['إجمالي الأماكن', template.itemCount],
      ['ملاحظة', 'كل تفعيل يرتبط بخطة واحدة؛ تفاصيل الآليات والسائقين وفتراتها في ورقة التفعيلات.'],
    ],
    [30, 80],
  )
  addTableSheet(
    workbook,
    'الخطط والأماكن',
    `الخطط والأماكن · ${template.name} · إصدار ${template.versionNo}`,
    [
      'ترتيب الخطة',
      'الخطة',
      'كود الزون',
      'الزون',
      'النوع',
      'كود المكان',
      'اسم المكان',
      'المحلة',
      'نوع الشارع',
    ],
    templateLocationRows(template),
    [14, 26, 14, 24, 12, 18, 32, 14, 18],
  )
  addTableSheet(
    workbook,
    'التفعيلات',
    `التفعيلات المرتبطة بالقالب — ${template.name}`,
    [
      'الخطة',
      'الإصدار',
      'نوع الإسناد',
      'الآلية',
      'السائق',
      'المسند',
      'من',
      'إلى',
      'الحالة',
      'رقم DB',
      'عدد الأماكن',
      'سبب الإلغاء',
    ],
    templateActivationRows(assignments),
    [24, 10, 18, 26, 34, 28, 14, 14, 14, 14, 14, 30],
  )
  await downloadWorkbook(workbook, `قالب-خطط-الشركة-${template.templateId}.xlsx`)
}

interface PdfColumn {
  label: string
  weight?: number
}
interface PdfSection {
  title: string
  columns: PdfColumn[]
  rows: unknown[][]
}

function chunk<T>(rows: T[], size: number): T[][] {
  if (!rows.length) return [[]]
  const chunks: T[][] = []
  for (let index = 0; index < rows.length; index += size)
    chunks.push(rows.slice(index, index + size))
  return chunks
}

function drawPdfPage(
  title: string,
  subtitles: string[],
  section: PdfSection,
  rows: unknown[][],
  pageNo: number,
  pageCount: number,
) {
  const canvas = document.createElement('canvas')
  canvas.width = 1120
  canvas.height = 790
  const context = canvas.getContext('2d')
  if (!context) throw new Error('MAP_PLAN_PDF_CANVAS_FAILED')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.direction = 'rtl'
  context.textBaseline = 'middle'
  const font = (size: number, weight = '700') =>
    `${weight} ${size}px "Tajawal", "Cairo", system-ui, sans-serif`
  context.textAlign = 'right'
  context.fillStyle = '#0b3d6b'
  context.font = font(24, '900')
  context.fillText(title, 1080, 44)
  context.font = font(12)
  context.fillStyle = '#475569'
  subtitles.slice(0, 3).forEach((line, index) => context.fillText(line, 1080, 74 + index * 22))
  context.fillStyle = '#c9a227'
  context.fillRect(38, 144, 1044, 3)
  context.fillStyle = '#0b4f8a'
  context.font = font(16, '900')
  context.fillText(section.title, 1080, 172)

  const tableX = 40
  const tableW = 1040
  const headerY = 196
  const rowHeight = Math.min(26, Math.floor(520 / Math.max(rows.length, 1)))
  const headerHeight = 34
  const weights = section.columns.map((column) => column.weight ?? 1)
  const totalWeight = weights.reduce((sum, value) => sum + value, 0) || 1
  const widths = weights.map((weight) => (weight / totalWeight) * tableW)
  context.fillStyle = '#0b4f8a'
  context.fillRect(tableX, headerY, tableW, headerHeight)
  context.fillStyle = '#ffffff'
  context.font = font(11, '900')
  context.textAlign = 'center'
  let x = tableX + tableW
  section.columns.forEach((column, index) => {
    const width = widths[index] ?? 0
    x -= width
    context.fillText(column.label, x + width / 2, headerY + headerHeight / 2)
  })
  rows.slice(0, 21).forEach((row, rowIndex) => {
    const y = headerY + headerHeight + rowIndex * rowHeight
    context.fillStyle = rowIndex % 2 === 0 ? '#ffffff' : '#f8fafc'
    context.fillRect(tableX, y, tableW, rowHeight)
    context.fillStyle = '#0f172a'
    context.font = font(10)
    context.textAlign = 'center'
    let cellX = tableX + tableW
    section.columns.forEach((_, columnIndex) => {
      const width = widths[columnIndex] ?? 0
      cellX -= width
      const raw = row[columnIndex]
      let text = raw == null || raw === '' ? '—' : String(raw)
      const maxWidth = Math.max(8, width - 8)
      while (text.length > 1 && context.measureText(text).width > maxWidth)
        text = `${text.slice(0, -2)}…`
      context.fillText(text, cellX + width / 2, y + rowHeight / 2)
    })
    context.strokeStyle = '#e2e8f0'
    context.beginPath()
    context.moveTo(tableX, y + rowHeight)
    context.lineTo(tableX + tableW, y + rowHeight)
    context.stroke()
  })
  context.fillStyle = '#64748b'
  context.font = font(10)
  context.textAlign = 'left'
  context.fillText(`صفحة ${pageNo} من ${pageCount}`, 40, 760)
  context.textAlign = 'right'
  context.fillText('شركة جزيرة الأكارم — غرفة العمليات', 1080, 760)
  return canvas
}

async function exportPdf(
  title: string,
  subtitles: string[],
  sections: PdfSection[],
  filename: string,
) {
  const { jsPDF } = await import('jspdf')
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true })
  const pages = sections.flatMap((section) =>
    chunk(section.rows, 21).map((rows) => ({ section, rows })),
  )
  pages.forEach(({ section, rows }, index) => {
    const canvas = drawPdfPage(title, subtitles, section, rows, index + 1, pages.length)
    if (index > 0) pdf.addPage('a4', 'landscape')
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 10, 10, 277, 190, undefined, 'FAST')
  })
  pdf.setProperties({ title, creator: 'نظام بلدية جزيرة الأكارم' })
  saveBlob(pdf.output('blob'), filename)
}

export async function exportMapPlanResultsPdf(report: MapPlanResultsExport): Promise<void> {
  const { assignment, period } = report
  const drivers = driverNamesForPeriod(report.dailyRows)
  const assignees = assigneeContext(assignment, drivers)
  const dailySection: PdfSection = {
    title: 'الأداء اليومي ضمن فترة التقرير',
    columns: [
      { label: 'اليوم' },
      { label: 'الحالة', weight: 2 },
      { label: 'المخطط' },
      { label: 'المؤكد' },
      { label: 'غير المؤكد' },
      { label: 'لم تُزر' },
      { label: 'الالتزام' },
      { label: 'المسند', weight: 2 },
      { label: 'السائقون', weight: 2 },
    ],
    rows: report.dailyRows.map(({ day, result }) => [
      day,
      dayState(result),
      result ? n(result.plannedItems) : '—',
      result?.state === 'complete' ? n(result.confirmedItems) : '—',
      result?.state === 'complete' ? n(result.uncertainItems) : '—',
      result?.state === 'complete' ? n(result.missedItems) : '—',
      result?.state === 'complete' ? pct(result.compliancePct) : '—',
      result?.assigneeNameSnapshot ?? assignment.assigneeName,
      result?.driverNamesSnapshot.join('، ') || '—',
    ]),
  }
  const details: PdfSection = {
    title: `تفاصيل عناصر الخطة${report.detailResult ? ` · ${report.detailResult.targetDay}` : ''}`,
    columns: [
      { label: 'الزون', weight: 2 },
      { label: 'المحلة' },
      { label: 'النوع' },
      { label: 'الكود' },
      { label: 'المكان', weight: 2 },
      { label: 'الحالة', weight: 2 },
      { label: 'الزيارات' },
      { label: 'المكوث' },
      { label: 'الاستثناء', weight: 2 },
    ],
    rows: report.dailyItems.map((item) => [
      `${item.zoneCode} · ${item.zoneName}`,
      item.mahallaCode ?? '—',
      kindLabel(item.placeKind),
      item.placeCode,
      item.placeName ?? '—',
      planOutcomePresentation(item.outcome, report.detailResult?.state ?? 'incomplete').label,
      n(item.visitsCount),
      item.dwellSeconds == null ? '—' : `${n(Math.round(item.dwellSeconds / 60))} د`,
      item.exceptionReason ?? '—',
    ]),
  }
  const unplanned: PdfSection = {
    title: 'مخزون الخريطة غير المدرج ضمن أي خطة مفعّلة — دون بيانات زيارات',
    columns: [
      { label: 'الزون', weight: 2 },
      { label: 'النوع' },
      { label: 'الكود' },
      { label: 'المكان', weight: 2 },
      { label: 'المحلة' },
      { label: 'نوع الشارع' },
    ],
    rows: report.unplannedPlaces.map((place) => [
      `${place.zoneCode} · ${place.zoneName}`,
      kindLabel(place.placeKind),
      place.placeCode,
      place.placeName ?? '—',
      place.mahallaCode ?? '—',
      place.streetKind ?? '—',
    ]),
  }
  const summary: PdfSection = {
    title: 'بيانات التفعيل ومؤشرات الفترة',
    columns: [
      { label: 'البند', weight: 1 },
      { label: 'القيمة', weight: 3 },
    ],
    rows: [
      ['القالب', assignment.templateName],
      ['الخطة', assignment.planName],
      ['إصدار القالب', n(assignment.versionNo)],
      ['فترة التفعيل', `${assignment.startsOn} — ${assignment.endsOn}`],
      ['نوع الإسناد', assigneeTypeLabel(assignment.assigneeType)],
      ['الآلية', assignees.vehicle],
      ['السائق', assignees.driver],
      ['فترة التقرير', `${report.from} — ${report.to}`],
      ['الأيام المتوقعة / المكتملة', `${n(period.expectedDays)} / ${n(period.completeDays)}`],
      ['الالتزام الموزون', pct(period.weightedCompliancePct)],
      ['متوسط الالتزام اليومي', pct(period.averageDailyCompliancePct)],
      [
        'أماكن مؤكدة / غير مؤكدة / لم تُزر',
        `${n(period.confirmedOpportunities)} / ${n(period.uncertainOpportunities)} / ${n(period.missedOpportunities)}`,
      ],
      ['أماكن غير مدرجة', n(report.unplannedPlaces.length)],
      ['نطاق GPS', 'تفاصيل الزيارات محصورة بعناصر الخطة؛ لا تُعرض ولا تُصدّر زيارات خارج الخطة.'],
    ],
  }
  await exportPdf(
    `نتائج خطة الشركة — ${assignment.templateName} — ${assignment.planName}`,
    [
      `الآلية: ${assignees.vehicle} · السائق: ${assignees.driver}`,
      `فترة التقرير: ${report.from} — ${report.to}`,
    ],
    [summary, dailySection, details, unplanned],
    `نتائج-خطط-الشركة-${report.from}_${report.to}.pdf`,
  )
}

export async function exportMapPlanTemplatePdf(
  template: MapPlanTemplateDraft,
  assignments: MapPlanAssignment[],
): Promise<void> {
  const locationSection: PdfSection = {
    title: 'كل الخطط والأماكن التابعة للقالب',
    columns: [
      { label: 'ترتيب' },
      { label: 'الخطة', weight: 2 },
      { label: 'الزون' },
      { label: 'اسم الزون', weight: 2 },
      { label: 'النوع' },
      { label: 'الكود' },
      { label: 'اسم المكان', weight: 2 },
      { label: 'المحلة' },
    ],
    rows: template.plans.flatMap((plan) =>
      plan.items.map((item) => [
        n(plan.planOrder),
        plan.name,
        item.zone_code,
        item.zone_name,
        kindLabel(item.place_kind),
        item.place_code,
        item.place_name ?? '—',
        item.mahalla_code ?? '—',
      ]),
    ),
  }
  const assignmentSection: PdfSection = {
    title: 'التفعيلات والآليات والسائقون المرتبطون',
    columns: [
      { label: 'الخطة', weight: 2 },
      { label: 'النوع' },
      { label: 'الآلية', weight: 2 },
      { label: 'السائق', weight: 2 },
      { label: 'من' },
      { label: 'إلى' },
      { label: 'الحالة' },
      { label: 'DB' },
    ],
    rows: assignments.map((assignment) => [
      assignment.planName,
      assigneeTypeLabel(assignment.assigneeType),
      assignment.assigneeType === 'vehicle' ? assignment.assigneeName : '—',
      assignment.assigneeType === 'vehicle'
        ? 'السائقون مثبتون في نتائج الأيام'
        : assignment.assigneeName,
      assignment.startsOn,
      assignment.endsOn,
      statusLabel(assignment.status),
      assignment.vehicleDb ?? '—',
    ]),
  }
  const summarySection: PdfSection = {
    title: 'تعريف القالب',
    columns: [{ label: 'البند' }, { label: 'القيمة', weight: 3 }],
    rows: [
      ['اسم القالب', template.name],
      ['الوصف', template.description ?? '—'],
      ['الإصدار', n(template.versionNo)],
      ['عدد الخطط', n(template.plans.length)],
      ['إجمالي الأماكن', n(template.itemCount)],
      [
        'ملاحظة',
        'كل تفعيل مرتبط بخطة واحدة، والورقتان التاليتان تحتويان المواقع والتفعيلات كاملة.',
      ],
    ],
  }
  await exportPdf(
    `القالب الكامل — ${template.name}`,
    [
      `الإصدار ${template.versionNo} · ${n(template.plans.length)} خطة · ${n(template.itemCount)} مكان`,
      'شركة جزيرة الأكارم — غرفة العمليات',
    ],
    [summarySection, locationSection, assignmentSection],
    `قالب-خطط-الشركة-${template.templateId}.pdf`,
  )
}
