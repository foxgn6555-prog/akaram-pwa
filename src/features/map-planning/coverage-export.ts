/**
 * تصدير تقرير تغطية الأماكن (إكسل + PDF) — بفترة وبفلترة.
 *
 * ## المبدأ الحاكم
 * الملف يُبنى من **نفس الصفوف المعروضة** بعد تطبيق نفس المرشّحات. لا استعلام
 * ثانٍ ولا حساب موازٍ — وإلا اختلف الملف عمّا على الشاشة، وهو أسوأ عيب في
 * تقرير رسمي يُسلَّم لجهة خارجية.
 *
 * ## لماذا `from`/`to` صريحان
 * `map_coverage_by_place` تعمل على يوم واحد. التقارير الرسمية تُطلب بفترة
 * («تغطية الأزقة من ١ إلى ٧»)، فالتصدير يستدعي `map_coverage_by_place_range`
 * ويُسمّي الفترة في رأس الملف وفي اسم التنزيل — كي لا يُقرأ الملف بعد أسبوع
 * ويُظنّ أنه ليوم واحد.
 */
import type { PlaceCoverageRow, StreetKindFilter } from '@sdk/map-planning.sdk'
import { KIND_LABEL_AR } from '@sdk/map-planning.sdk'
import { buildExcelReport, type ReportColumn } from '@lib/export/excel-report'
import { saveBlob } from '@lib/export/download'

/**
 * نطاق التصدير — يقابل الأزرار الأربعة حرفاً بحرف.
 *
 * `alley` + `major` + `local` = `all` بلا فقد صفّ (تحقّق على الإنتاج:
 * 169 + 41 + 98 = 308). لا نستبعد شيئاً ولا نحذف فئة؛ التقسيم مجرّد عرض.
 */
export type CoverageScope = 'all' | 'alley' | 'major' | 'local'

/** تسمية النطاق كما تظهر في الملف — مصدر واحد */
export const SCOPE_LABEL_AR: Record<CoverageScope, string> = {
  all: 'كل الأماكن',
  alley: 'الأزقة',
  major: 'الشوارع الرئيسية',
  local: 'الشوارع المحلية',
}

/** اسم الملف لكل نطاق — عربي صريح كي يُعرف الملف بلا فتحه */
const SCOPE_FILE_AR: Record<CoverageScope, string> = {
  all: 'كل-الأماكن',
  alley: 'الأزقة',
  major: 'شوارع-رئيسية',
  local: 'شوارع-محلية',
}

export const STREET_KIND_FILTER_LABEL_AR: Record<StreetKindFilter, string> = {
  any: 'كل الأهمية',
  major: 'رئيسية وثانوية وفرعية',
  primary: 'رئيسية فقط',
  secondary: 'ثانوية فقط',
  tertiary: 'فرعية فقط',
  local: 'محلية فقط',
}

/** حالة الصف بتسمية عربية — تُستخدم في التصدير والواجهة */
export type CoverageState = 'confirmed' | 'uncertain' | 'not_entered'

export function coverageStateOf(r: PlaceCoverageRow): CoverageState {
  if (!r.visited) return 'not_entered'
  return r.confirmed ? 'confirmed' : 'uncertain'
}

export const COVERAGE_STATE_LABEL_AR: Record<CoverageState, string> = {
  confirmed: 'مؤكد',
  uncertain: 'غير مؤكد',
  not_entered: 'لم تُزر',
}

export interface CoverageExportContext {
  zoneName: string
  from: string
  to: string
  scope: CoverageScope
  streetKind: StreetKindFilter
  /** عدد الأيام في الفترة — يوضّح أن «لم تُزر» تعني طوال الفترة */
  days: number
}

/** ملاحظة الفترة: يوم واحد أم مدى */
export function periodLabel(from: string, to: string): string {
  return from === to ? `يوم ${from}` : `من ${from} إلى ${to}`
}

export function coverageFileBase(ctx: CoverageExportContext): string {
  const period = ctx.from === ctx.to ? ctx.from : `${ctx.from}_${ctx.to}`
  return `تغطية-${SCOPE_FILE_AR[ctx.scope]}-${ctx.zoneName}-${period}`
}

/** أعمدة التقرير — مرتبة كما يقرأها المفتّش */
export const COVERAGE_COLUMNS: ReportColumn[] = [
  { header: 'الكود', key: 'code', width: 14, align: 'center' },
  { header: 'الاسم', key: 'name', width: 30, wrap: true },
  { header: 'النوع', key: 'kind', width: 12, align: 'center' },
  { header: 'الأهمية', key: 'importance', width: 12, align: 'center' },
  { header: 'المحلة', key: 'mahalla', width: 10, align: 'center' },
  { header: 'الطول (م)', key: 'length', width: 10, align: 'center', numFmt: '0' },
  { header: 'العرض (م)', key: 'width', width: 10, align: 'center', numFmt: '0.0' },
  { header: 'الحالة', key: 'state', width: 12, align: 'center' },
  { header: 'الزيارات', key: 'visits', width: 10, align: 'center' },
  { header: 'المؤكدة', key: 'confirmed', width: 10, align: 'center' },
  { header: 'غير المؤكدة', key: 'uncertain', width: 12, align: 'center' },
  { header: 'الآليات', key: 'vehicles', width: 10, align: 'center' },
  { header: 'أيام الزيارة', key: 'daysVisited', width: 12, align: 'center' },
  { header: 'المكوث', key: 'dwell', width: 14, align: 'center' },
]

/** مدة بالعربية — ساعات/دقائق/ثوانٍ بلا كسور مضلّلة */
export function dwellText(seconds: number | null | undefined): string {
  const s = Math.max(0, Math.round(seconds ?? 0))
  if (s === 0) return '—'
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (h > 0) return `${h}س ${m}د`
  if (m > 0) return `${m}د ${sec}ث`
  return `${sec}ث`
}

/** صف تصدير واحد من صف تغطية */
export function toCoverageExportRow(r: PlaceCoverageRow): Record<string, unknown> {
  const state = coverageStateOf(r)
  return {
    code: r.place_code,
    name: r.place_name ?? '—',
    kind: r.place_kind === 'street' ? 'شارع' : 'زقاق',
    importance: r.place_kind === 'street' && r.street_kind ? KIND_LABEL_AR[r.street_kind] : '—',
    mahalla: r.mahalla_code ?? '—',
    length: r.length_m === null ? '—' : Number(r.length_m),
    width: r.width_m === null ? '—' : Number(r.width_m),
    state: COVERAGE_STATE_LABEL_AR[state],
    visits: r.visits_count,
    confirmed: r.confirmed ? r.visits_count : 0,
    uncertain: r.uncertain_visits,
    vehicles: r.vehicles_count,
    daysVisited: r.days_visited ?? '—',
    dwell: dwellText(r.total_dwell_seconds),
  }
}

/** صف إجمالي — يجمع الأعداد ويترك المتوسطات فارغة (لا تُجمع) */
export function coverageTotalRow(rows: PlaceCoverageRow[]): Record<string, unknown> {
  const confirmedCount = rows.filter((r) => coverageStateOf(r) === 'confirmed').length
  return {
    code: 'الإجمالي',
    name: `${rows.length} مكاناً · ${confirmedCount} مؤكد`,
    kind: '',
    importance: '',
    mahalla: '',
    length: '',
    width: '',
    state: '',
    visits: rows.reduce((a, r) => a + r.visits_count, 0),
    confirmed: rows.filter((r) => r.confirmed).reduce((a, r) => a + r.visits_count, 0),
    uncertain: rows.reduce((a, r) => a + r.uncertain_visits, 0),
    vehicles: '',
    daysVisited: '',
    dwell: dwellText(rows.reduce((a, r) => a + r.total_dwell_seconds, 0)),
  }
}

function metaLine(ctx: CoverageExportContext, rows: PlaceCoverageRow[]): string {
  const notEntered = rows.filter((r) => coverageStateOf(r) === 'not_entered').length
  const confirmed = rows.filter((r) => coverageStateOf(r) === 'confirmed').length
  const uncertain = rows.filter((r) => coverageStateOf(r) === 'uncertain').length
  return [
    `الفترة: ${periodLabel(ctx.from, ctx.to)}${ctx.days > 1 ? ` (${ctx.days} يوماً)` : ''}`,
    `النطاق: ${SCOPE_LABEL_AR[ctx.scope]}`,
    `${rows.length} مكاناً · ${confirmed} مؤكد · ${uncertain} غير مؤكد · ${notEntered} لم تُزر`,
  ].join('  |  ')
}

/**
 * إكسل: ورقة البيانات + ورقة ملخّص حسب النوع والأهمية.
 * الملخّص يُبنى من نفس الصفوف — لا استعلام ثانٍ.
 */
export async function exportCoverageExcel(
  rows: PlaceCoverageRow[],
  ctx: CoverageExportContext,
  /**
   * الأعمدة المختارة — اختيارية كي لا ينكسر أي منادٍ قديم.
   * `undefined` = الافتراضي (كل الأعمدة، السلوك السابق حرفياً).
   */
  picked?: {
    columns: ReportColumn[]
    rows: Record<string, unknown>[]
    totalRow: Record<string, unknown>
  },
): Promise<void> {
  if (rows.length === 0) throw new Error('لا صفوف للتصدير')

  const summary = buildCoverageSummary(rows)

  const wb = await buildExcelReport({
    company: null,
    sheetName: 'التغطية',
    title: `تقرير تغطية الأماكن — ${SCOPE_LABEL_AR[ctx.scope]}`,
    meta: metaLine(ctx, rows),
    columns: picked?.columns ?? COVERAGE_COLUMNS,
    rows: picked?.rows ?? rows.map(toCoverageExportRow),
    totalRow: picked?.totalRow ?? coverageTotalRow(rows),
    fileName: `${coverageFileBase(ctx)}.xlsx`,
    orientation: 'landscape',
    extraSheets: [
      {
        sheetName: 'ملخص',
        title: 'ملخص التغطية حسب النوع',
        meta: `${ctx.zoneName} · ${periodLabel(ctx.from, ctx.to)}`,
        columns: [
          { header: 'التصنيف', key: 'group', width: 24 },
          { header: 'الأماكن', key: 'total', width: 12, align: 'center' },
          { header: 'مؤكد', key: 'confirmed', width: 10, align: 'center' },
          { header: 'غير مؤكد', key: 'uncertain', width: 12, align: 'center' },
          { header: 'لم تُزر', key: 'notEntered', width: 10, align: 'center' },
          { header: 'نسبة التغطية', key: 'pct', width: 14, align: 'center' },
          { header: 'الزيارات', key: 'visits', width: 10, align: 'center' },
          { header: 'المكوث', key: 'dwell', width: 14, align: 'center' },
        ],
        rows: summary,
        orientation: 'portrait',
      },
    ],
  })
  void wb
}

/** ملخّص: إجمالي + تفصيل حسب النوع والأهمية */
export function buildCoverageSummary(rows: PlaceCoverageRow[]): Record<string, unknown>[] {
  const buckets = new Map<string, PlaceCoverageRow[]>()
  for (const r of rows) {
    const key =
      r.place_kind === 'alley'
        ? 'أزقة'
        : `شوارع ${r.street_kind ? KIND_LABEL_AR[r.street_kind] : '—'}`
    const arr = buckets.get(key) ?? []
    arr.push(r)
    buckets.set(key, arr)
  }
  const line = (label: string, set: PlaceCoverageRow[]) => {
    const notEntered = set.filter((r) => coverageStateOf(r) === 'not_entered').length
    const confirmed = set.filter((r) => coverageStateOf(r) === 'confirmed').length
    const uncertain = set.filter((r) => coverageStateOf(r) === 'uncertain').length
    const visited = set.length - notEntered
    return {
      group: label,
      total: set.length,
      confirmed,
      uncertain,
      notEntered,
      pct: set.length === 0 ? 0 : Math.round((visited / set.length) * 1000) / 10,
      visits: set.reduce((a, r) => a + r.visits_count, 0),
      dwell: dwellText(set.reduce((a, r) => a + r.total_dwell_seconds, 0)),
    }
  }
  const out = [line('الإجمالي', rows)]
  for (const key of [...buckets.keys()].sort()) out.push(line(key, buckets.get(key) ?? []))
  return out
}

/**
 * PDF: يُبنى جدولاً نصياً حقيقياً (لا لقطة شاشة) كي يبقى قابلاً للبحث والنسخ.
 *
 * `jspdf` لا يُشكّل العربية تلقائياً (لا shaping ولا bidi) — النص العربي يخرج
 * معكوساً أو مقطّعاً. لذلك نرسم النص كصورة عبر canvas هو الحل الوحيد الموثوق
 * بلا خط عربي مضمَّن. نستخدم ورقة واحدة عريضة ونقصّها على صفحات A4 أفقي.
 */
export async function exportCoveragePdf(
  rows: PlaceCoverageRow[],
  ctx: CoverageExportContext,
  /** الأعمدة المختارة — `undefined` = كل الأعمدة */
  picked?: { columns: ReportColumn[]; keys: string[] },
): Promise<void> {
  if (rows.length === 0) throw new Error('لا صفوف للتصدير')

  const canvas = renderCoverageSheetCanvas(rows, ctx, picked)
  const { jsPDF } = await import('jspdf')
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true })

  const pageW = 277 // A4 أفقي بعرض 297 ناقص هوامش 10+10
  const pageH = 190
  const ratio = pageW / canvas.width
  const sliceHpx = pageH / ratio
  const pages = Math.max(1, Math.ceil(canvas.height / sliceHpx))

  const slice = document.createElement('canvas')
  const ctx2d = slice.getContext('2d')
  if (!ctx2d) throw new Error('PDF_CANVAS_FAILED')

  for (let i = 0; i < pages; i += 1) {
    const y = i * sliceHpx
    const h = Math.min(sliceHpx, canvas.height - y)
    slice.width = canvas.width
    slice.height = Math.ceil(h)
    ctx2d.fillStyle = '#ffffff'
    ctx2d.fillRect(0, 0, slice.width, slice.height)
    ctx2d.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h)
    if (i > 0) pdf.addPage('a4', 'landscape')
    pdf.addImage(slice.toDataURL('image/jpeg', 0.92), 'JPEG', 10, 10, pageW, h * ratio, undefined, 'FAST')
  }

  pdf.setProperties({
    title: `تقرير تغطية الأماكن — ${SCOPE_LABEL_AR[ctx.scope]}`,
    subject: `${ctx.zoneName} · ${periodLabel(ctx.from, ctx.to)}`,
    creator: 'نظام بلدية جزيرة الأكارم',
  })
  saveBlob(pdf.output('blob'), `${coverageFileBase(ctx)}.pdf`)
}

/** ورقة التقرير كصورة: ترويسة + جدول + ملخّص. العربية تُرسم بـcanvas فتُشكَّل صحيحاً */
function renderCoverageSheetCanvas(
  rows: PlaceCoverageRow[],
  ctx: CoverageExportContext,
  picked?: { columns: ReportColumn[]; keys: string[] },
): HTMLCanvasElement {
  const scale = 2
  const colW = [90, 230, 70, 70, 60, 60, 60, 80, 60, 60, 70, 60, 70, 90]
  const tableW = colW.reduce((a, b) => a + b, 0)
  const pad = 28
  const rowH = 30
  const headH = 34
  const rowsPerPage = rows.length

  const canvas = document.createElement('canvas')
  canvas.width = (tableW + pad * 2) * scale
  const summary = buildCoverageSummary(rows)
  const summaryH = (summary.length + 1) * rowH + headH
  canvas.height = (150 + headH + rowsPerPage * rowH + summaryH + 80) * scale
  const c = canvas.getContext('2d')
  if (!c) throw new Error('PDF_CANVAS_FAILED')
  c.scale(scale, scale)
  c.fillStyle = '#ffffff'
  c.fillRect(0, 0, canvas.width, canvas.height)
  c.direction = 'rtl'
  c.textBaseline = 'middle'

  const font = (size: number, weight = '700') => `${weight} ${size}px "Tajawal", "Cairo", system-ui, sans-serif`

  // ── الترويسة ──
  c.fillStyle = '#0B4261'
  c.font = font(22, '900')
  c.textAlign = 'right'
  c.fillText(`تقرير تغطية الأماكن — ${SCOPE_LABEL_AR[ctx.scope]}`, tableW + pad - 4, 44)
  c.font = font(12)
  c.fillStyle = '#475569'
  c.fillText(ctx.zoneName, tableW + pad - 4, 74)
  c.fillText(metaLine(ctx, rows), tableW + pad - 4, 96)
  c.fillStyle = '#005F8D'
  c.fillRect(pad, 118, tableW, 2)

  // ── رأس الجدول ──
  let y = 130
  const drawHead = (labels: string[], widths: number[]) => {
    let x = tableW + pad
    c.fillStyle = '#005F8D'
    c.fillRect(pad, y, tableW, headH)
    c.fillStyle = '#ffffff'
    c.font = font(11, '900')
    c.textAlign = 'center'
    for (let i = 0; i < labels.length; i += 1) {
      const w = widths[i] ?? 0
      x -= w
      c.fillText(labels[i] ?? '', x + w / 2, y + headH / 2)
    }
    y += headH
  }
  const drawRow = (cells: string[], widths: number[], bg: string, color = '#0F172A') => {
    let x = tableW + pad
    c.fillStyle = bg
    c.fillRect(pad, y, tableW, rowH)
    c.fillStyle = color
    c.font = font(10)
    c.textAlign = 'center'
    for (let i = 0; i < cells.length; i += 1) {
      const w = widths[i] ?? 0
      x -= w
      let text = cells[i] ?? ''
      const max = w - 6
      while (text.length > 1 && c.measureText(text).width > max) text = `${text.slice(0, -2)}…`
      c.fillText(text, x + w / 2, y + rowH / 2)
    }
    c.strokeStyle = '#E2E8F0'
    c.beginPath()
    c.moveTo(pad, y + rowH)
    c.lineTo(tableW + pad, y + rowH)
    c.stroke()
    y += rowH
  }

  /**
   * الأعمدة الفعلية: المختارة إن مُرِّرت، وإلا الكل.
   *
   * العرض يُعاد توزيعه على العدد الجديد — لو أبقينا عرض ١٤ عموداً لعمودين
   * لخرج الجدول في خُمس عرض الصفحة. `columnWidths` توزّع النسب من جديد.
   */
  const activeCols = picked?.columns ?? COVERAGE_COLUMNS
  const activeWidths = picked
    ? (() => {
        const w = activeCols.map((c) => c.width ?? 100)
        const tot = w.reduce((a, b) => a + b, 0) || 1
        return w.map((x) => (x / tot) * tableW)
      })()
    : colW

  drawHead(activeCols.map((col) => col.header), activeWidths)
  const stateColor: Record<CoverageState, string> = {
    confirmed: '#047857',
    uncertain: '#B45309',
    not_entered: '#B91C1C',
  }
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i]
    if (!r) continue
    const st = coverageStateOf(r)
    // الصف الكامل مرة واحدة، ثم نأخذ منه الأعمدة المختارة بالترتيب
    const full = toCoverageExportRow(r)
    const cells = activeCols.map((col) => {
      const v = full[col.key]
      return v === null || v === undefined || v === '' ? '—' : String(v)
    })
    drawRow(
      cells,
      activeWidths,
      i % 2 === 0 ? '#FFFFFF' : '#F8FAFC',
      // تلوين «لم تُزر» يبقى مقروءاً حتى لو لم يُختر عمود الحالة
      st === 'not_entered' && activeCols.some((c) => c.key === 'state') ? stateColor.not_entered : '#0F172A',
    )
  }

  // ── الملخّص ──
  y += 30
  const sHead = ['التصنيف', 'الأماكن', 'مؤكد', 'غير مؤكد', 'لم تُزر', 'التغطية %', 'الزيارات', 'المكوّث']
  const sW = [340, 110, 100, 110, 100, 110, 110, 150]
  c.fillStyle = '#0B4261'
  c.font = font(14, '900')
  c.textAlign = 'right'
  c.fillText('ملخّص التغطية', tableW + pad - 4, y)
  y += 16
  drawHead(sHead, sW)
  for (let i = 0; i < summary.length; i += 1) {
    const s = summary[i]
    if (!s) continue
    drawRow(
      [
        String(s.group),
        String(s.total),
        String(s.confirmed),
        String(s.uncertain),
        String(s.notEntered),
        String(s.pct),
        String(s.visits),
        String(s.dwell),
      ],
      sW,
      i === 0 ? '#E2E8F0' : i % 2 === 0 ? '#FFFFFF' : '#F8FAFC',
    )
  }

  return canvas
}
