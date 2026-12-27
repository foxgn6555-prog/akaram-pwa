/**
 * تصدير أي جدول إلى PDF — محرّك واحد يخدم كل صفحات التخطيط الجغرافي.
 *
 * ## لماذا canvas لا نص
 * `jspdf` لا يُشكّل العربية: لا `shaping` (ربط الحروف) ولا `bidi` (اتجاه).
 * كتابة النص عبر `doc.text()` تُخرج «ةزقألا» مقطّعة ومعكوسة. الحلّان الممكنان:
 *  ① تضمين خط عربي TTF + محرّك تشكيل ⇒ +٢٠٠ كيلوبايت في الحزمة، وتشكيل ناقص
 *  ② رسم الجدول على canvas بمحرّك المتصفّح الذي يُشكّل العربية صحيحاً
 *
 * اخترنا ②: المتصفّح يملك الخطوط والتشكيل أصلاً، والمخرَج صورة عالية الدقّة
 * (scale=2). الثمن: النص غير قابل للبحث. مقايضة واعية — والبديل ملف مشوّه.
 *
 * ## لماذا وحدة واحدة لكل الأنواع
 * ثمانية أنواع تصدير × صفحتان = ١٦ موضعاً لو كُتب لكل واحد محرّكه. التعريف
 * الواحد يضمن أن «ورقة الشركة» و«ملخّص الآليات» يخرجان بنفس الترويسة والتنسيق،
 * ويجعل إصلاح أي عيب تنسيقياً إصلاحاً واحداً لا ستة عشر.
 */
import { saveBlob } from '@lib/export/download'

export interface PdfColumn {
  header: string
  key: string
  /** عرض نسبي — يُوزَّع على عرض الورقة */
  width?: number
  align?: 'left' | 'center' | 'right'
}

export interface PdfTableOptions {
  title: string
  /** سطر معلومات تحت العنوان: الزون · التاريخ · عدد الصفوف */
  meta?: string
  columns: PdfColumn[]
  rows: Record<string, unknown>[]
  /** صف إجمالي يُرسم بلون أغمق في الذيل */
  totalRow?: Record<string, unknown>
  fileName: string
  /** لون الترويسة — يطابق لون علامة الصفحة */
  accent?: string
  /** تسمية الجهة أسفل العنوان (تُترك فارغة للتقارير الرسمية) */
  company?: string | null
  /** عدد الصفوف لكل صفحة عند التقارير الكبيرة؛ يعيد رسم العنوان ورأس الجدول لكل صفحة. */
  rowsPerPage?: number
}

/** الألوان — مطابقة لهوية الشاشة كي لا يبدو الملف من نظام آخر */
const C = {
  ink: '#0F172A',
  muted: '#64748B',
  line: '#E2E8F0',
  alt: '#F8FAFC',
  total: '#E2E8F0',
  white: '#FFFFFF',
  danger: '#B91C1C',
  ok: '#047857',
  warn: '#B45309',
}

const FONT = (px: number, weight = '700') =>
  `${weight} ${px}px "Tajawal", "Cairo", "Segoe UI", system-ui, sans-serif`

/** النص كما سيُعرض — الأرقام والأوقات تُحسم هنا لا في الرسم */
export const cellText = (v: unknown): string => {
  if (v === null || v === undefined || v === '') return '—'
  return String(v)
}

/**
 * موضع النص أفقياً بحسب المحاذاة.
 * نقيّة: خطأ بمقدار نصف عمود يُخرج الأرقام في العمود المجاور.
 */
export function textAnchor(
  align: 'left' | 'center' | 'right' | undefined,
  x: number,
  w: number,
): { textAlign: CanvasTextAlign; tx: number } {
  if (align === 'right') return { textAlign: 'right', tx: x + w - 4 }
  if (align === 'left') return { textAlign: 'left', tx: x + 4 }
  return { textAlign: 'center', tx: x + w / 2 }
}

/**
 * قصر النص على عرض الخلية بإضافة «…».
 * نقيّة: بلا هذا القصر يخرج النص فوق العمود المجاور أو يُقصّ في المنتصف.
 */
export function ellipsize(text: string, maxWidth: number, measure: (t: string) => number): string {
  let out = text
  while (out.length > 1 && measure(out) > maxWidth) out = `${out.slice(0, -2)}…`
  return out
}

/**
 * توزيع عرض الأعمدة على عرض الورقة.
 *
 * نقيّة وقابلة للاختبار: نسبة خاطئة تُخرج جدولاً منكمشاً في نصف الصفحة
 * أو أعمدة تُقصّ خارجها. لا تعتمد على canvas، فتُختبر بلا متصفّح.
 */
export function columnWidths(columns: readonly { width?: number }[], tableW = 1180): number[] {
  const weights = columns.map((c) => c.width ?? 100)
  const totalWeight = weights.reduce((a, b) => a + b, 0)
  if (totalWeight === 0) return columns.map(() => tableW / Math.max(1, columns.length))
  return weights.map((w) => (w / totalWeight) * tableW)
}

/**
 * تقطيع الورقة الطويلة إلى صفحات A4 أفقية.
 * نقيّة أيضاً: عدد الصفحات الخاطئ يعني صفحة أخيرة فارغة أو صفوفاً مفقودة.
 */
export function pageSlices(
  canvasHeight: number,
  canvasWidth: number,
  pageW = 277,
  pageH = 190,
): { y0: number; h: number }[] {
  const ratio = pageW / canvasWidth
  const sliceHpx = pageH / ratio
  const pages = Math.max(1, Math.ceil(canvasHeight / sliceHpx))
  const out: { y0: number; h: number }[] = []
  for (let i = 0; i < pages; i += 1) {
    const y0 = i * sliceHpx
    out.push({ y0, h: Math.min(sliceHpx, canvasHeight - y0) })
  }
  return out
}

/** Split long reports into bounded canvases so large result sets cannot exceed browser canvas limits. */
export function chunkRows<Row>(rows: readonly Row[], rowsPerPage: number): Row[][] {
  const size = Number.isFinite(rowsPerPage) ? Math.max(1, Math.floor(rowsPerPage)) : 1
  const chunks: Row[][] = []
  for (let offset = 0; offset < rows.length; offset += size) {
    chunks.push(rows.slice(offset, offset + size))
  }
  return chunks
}

/**
 * يرسم الجدول على canvas بعرض ثابت منطقي (أعمدة نسبية) وارتفاع تلقائي.
 * لماذا canvas واحد ثم تقطيع؟ لو رسمنا صفحة بصفحة لانكسر تجميد رأس الجدول
 * وتكرّر الترويسة بأحجام مختلفة. الرسم مرة ثم التقطيع يضمن تنسيقاً موحّداً.
 */
function renderTableCanvas(opts: PdfTableOptions): HTMLCanvasElement {
  const scale = 2
  const pad = 28
  const rowH = 30
  const headH = 34
  const titleH = 118
  const summaryH = opts.totalRow ? rowH : 0
  const footerH = 46

  // الأعمدة النسبية ⇒ بكسل — الدالة النقيّة القابلة للاختبار
  const tableW = 1180
  const colW = columnWidths(opts.columns, tableW)

  const canvas = document.createElement('canvas')
  canvas.width = (tableW + pad * 2) * scale
  canvas.height = (titleH + headH + opts.rows.length * rowH + summaryH + footerH) * scale

  const c = canvas.getContext('2d')
  if (!c) throw new Error('PDF_CANVAS_FAILED')
  c.scale(scale, scale)
  c.fillStyle = C.white
  c.fillRect(0, 0, canvas.width, canvas.height)
  c.direction = 'rtl'
  c.textBaseline = 'middle'

  const accent = opts.accent ?? '#005F8D'

  // ── الترويسة ──
  if (opts.company) {
    c.fillStyle = accent
    c.font = FONT(13, '900')
    c.textAlign = 'right'
    c.fillText(opts.company, tableW + pad - 4, 30)
  }
  c.fillStyle = accent
  c.font = FONT(21, '900')
  c.textAlign = 'right'
  c.fillText(opts.title, tableW + pad - 4, opts.company ? 58 : 44)

  if (opts.meta) {
    c.fillStyle = C.muted
    c.font = FONT(11.5)
    c.fillText(opts.meta, tableW + pad - 4, opts.company ? 84 : 72)
  }
  c.fillStyle = accent
  c.fillRect(pad, titleH - 14, tableW, 2)

  // ── رأس الجدول ──
  let y = titleH
  const drawHead = () => {
    let x = tableW + pad
    c.fillStyle = accent
    c.fillRect(pad, y, tableW, headH)
    c.fillStyle = C.white
    c.font = FONT(11, '900')
    c.textAlign = 'center'
    opts.columns.forEach((col, i) => {
      const w = colW[i] ?? 0
      x -= w
      const text = ellipsize(col.header, w - 8, (t) => c.measureText(t).width)
      c.fillText(text, x + w / 2, y + headH / 2)
    })
    y += headH
  }

  /**
   * صف واحد. `danger` و`ok` اختياريان: نُلوّن الخلية حين تكون دلالتها
   * «لم تُزر» أو «مؤكد» — نفس اصطلاح الشاشة. التلوين لا يُخترع هنا،
   * بل يُمرَّر عبر `key` معروف في الصف.
   */
  const drawRow = (row: Record<string, unknown>, bg: string, opts2: { colorKey?: string } = {}) => {
    let x = tableW + pad
    if (bg !== C.white) {
      c.fillStyle = bg
      c.fillRect(pad, y, tableW, rowH)
    }
    opts.columns.forEach((col, i) => {
      const w = colW[i] ?? 0
      x -= w
      const raw = row[col.key]
      let text = cellText(raw)
      let color = C.ink
      if (opts2.colorKey && col.key === opts2.colorKey) {
        if (text === 'لم تُزر' || text === 'لم تُدخل') color = C.danger
        else if (text === 'مؤكد') color = C.ok
        else if (text === 'غير مؤكد') color = C.warn
      }
      c.fillStyle = color
      c.font = FONT(10)
      const anchor = textAnchor(col.align, x, w)
      c.textAlign = anchor.textAlign
      text = ellipsize(text, w - 8, (t) => c.measureText(t).width)
      c.fillText(text, anchor.tx, y + rowH / 2)
    })
    // خط فاصل رقيق — بدونه يذوب الصفان المتشابهان
    c.strokeStyle = C.line
    c.beginPath()
    c.moveTo(pad, y + rowH)
    c.lineTo(tableW + pad, y + rowH)
    c.stroke()
    y += rowH
  }

  drawHead()
  opts.rows.forEach((row, i) => {
    drawRow(row, i % 2 === 0 ? C.white : C.alt)
  })

  // ── صف الإجمالي ──
  if (opts.totalRow) drawRow(opts.totalRow, C.total)

  // ── التذييل: يُذكر أن الملف آلي فيُعرف أنه ليس توقيعاً ──
  c.fillStyle = C.muted
  c.font = FONT(9.5, '400')
  c.textAlign = 'right'
  /**
   * ⚠ `ar-IQ` تُنتج أرقاماً هندية-عربية (٠١٢٣) وتكسر عقد المنصة: كل الأرقام
   * لاتينية في الشاشة والتقارير. اللاحقة `-u-nu-latn` تفرض الأرقام اللاتينية
   * مع بقاء الشهر/اليوم بالعربية.
   */
  const stamp = new Date().toLocaleString('ar-IQ-u-nu-latn', {
    timeZone: 'Asia/Baghdad',
    dateStyle: 'short',
    timeStyle: 'short',
  })
  c.fillText(`أُنشئ آلياً — ${stamp} · ${opts.rows.length} صفّاً`, tableW + pad - 4, y + 24)

  return canvas
}

/** One bounded, self-contained page: Arabic shaping stays in canvas without allocating one giant report canvas. */
function renderPagedTableCanvas(
  opts: PdfTableOptions,
  pageRows: readonly Record<string, unknown>[],
  rowOffset: number,
  pageIndex: number,
  pageCount: number,
): HTMLCanvasElement {
  const scale = 2
  const pad = 28
  const rowH = 30
  const headH = 34
  const titleH = 118
  const footerH = 46
  const isLastPage = pageIndex === pageCount - 1
  const totalRow = isLastPage ? opts.totalRow : undefined
  const summaryH = totalRow ? rowH : 0
  const tableW = 1180
  const colW = columnWidths(opts.columns, tableW)
  const canvas = document.createElement('canvas')
  canvas.width = (tableW + pad * 2) * scale
  canvas.height = (titleH + headH + pageRows.length * rowH + summaryH + footerH) * scale

  const c = canvas.getContext('2d')
  if (!c) throw new Error('PDF_CANVAS_FAILED')
  c.scale(scale, scale)
  c.fillStyle = C.white
  c.fillRect(0, 0, canvas.width, canvas.height)
  c.direction = 'rtl'
  c.textBaseline = 'middle'

  const accent = opts.accent ?? '#005F8D'
  if (opts.company) {
    c.fillStyle = accent
    c.font = FONT(13, '900')
    c.textAlign = 'right'
    c.fillText(opts.company, tableW + pad - 4, 30)
  }
  c.fillStyle = accent
  c.font = FONT(21, '900')
  c.textAlign = 'right'
  c.fillText(opts.title, tableW + pad - 4, opts.company ? 58 : 44)
  if (opts.meta) {
    c.fillStyle = C.muted
    c.font = FONT(11.5)
    c.fillText(opts.meta, tableW + pad - 4, opts.company ? 84 : 72)
  }
  c.fillStyle = accent
  c.fillRect(pad, titleH - 14, tableW, 2)

  let y = titleH
  c.fillStyle = accent
  c.fillRect(pad, y, tableW, headH)
  c.fillStyle = C.white
  c.font = FONT(11, '900')
  c.textAlign = 'center'
  let x = tableW + pad
  opts.columns.forEach((column, index) => {
    const width = colW[index] ?? 0
    x -= width
    const text = ellipsize(column.header, width - 8, (value) => c.measureText(value).width)
    c.fillText(text, x + width / 2, y + headH / 2)
  })
  y += headH

  const drawRow = (row: Record<string, unknown>, background: string) => {
    let columnX = tableW + pad
    if (background !== C.white) {
      c.fillStyle = background
      c.fillRect(pad, y, tableW, rowH)
    }
    opts.columns.forEach((column, index) => {
      const width = colW[index] ?? 0
      columnX -= width
      const anchor = textAnchor(column.align, columnX, width)
      const text = ellipsize(
        cellText(row[column.key]),
        width - 8,
        (value) => c.measureText(value).width,
      )
      c.fillStyle = C.ink
      c.font = FONT(10)
      c.textAlign = anchor.textAlign
      c.fillText(text, anchor.tx, y + rowH / 2)
    })
    c.strokeStyle = C.line
    c.beginPath()
    c.moveTo(pad, y + rowH)
    c.lineTo(tableW + pad, y + rowH)
    c.stroke()
    y += rowH
  }

  pageRows.forEach((row, index) => {
    drawRow(row, (rowOffset + index) % 2 === 0 ? C.white : C.alt)
  })
  if (totalRow) drawRow(totalRow, C.total)

  const stamp = new Date().toLocaleString('ar-IQ-u-nu-latn', {
    timeZone: 'Asia/Baghdad',
    dateStyle: 'short',
    timeStyle: 'short',
  })
  const pageLabel = pageCount > 1 ? ` · صفحة ${pageIndex + 1} من ${pageCount}` : ''
  c.fillStyle = C.muted
  c.font = FONT(9.5, '400')
  c.textAlign = 'right'
  c.fillText(
    `أُنشئ آلياً — ${stamp} · ${opts.rows.length} صفّاً${pageLabel}`,
    tableW + pad - 4,
    y + 24,
  )
  return canvas
}

/**
 * يبني PDF من الجدول ويُعيده كـBlob — بلا تنزيل.
 * الفصل مقصود: الاختبارات تفحص البايتات، وبعض الصفحات تريد الأرشفة قبل التنزيل.
 */
export async function buildTablePdf(opts: PdfTableOptions): Promise<Blob> {
  if (opts.rows.length === 0) {
    throw new Error('PDF_EMPTY: لا صفوف للتصدير')
  }

  const { jsPDF } = await import('jspdf')
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true })

  if (opts.rowsPerPage !== undefined && Number.isFinite(opts.rowsPerPage)) {
    const chunks = chunkRows(opts.rows, opts.rowsPerPage)
    const pageW = 277 // A4 أفقي 297 − هامشان 10
    const maxH = 190 // A4 أفقي 210 − هامشان 10

    for (let i = 0; i < chunks.length; i += 1) {
      const pageRows = chunks[i] ?? []
      const canvas = renderPagedTableCanvas(
        opts,
        pageRows,
        i * Math.max(1, Math.floor(opts.rowsPerPage)),
        i,
        chunks.length,
      )
      let imageW = pageW
      let imageH = (canvas.height * pageW) / canvas.width
      if (imageH > maxH) {
        const fit = maxH / imageH
        imageW *= fit
        imageH = maxH
      }
      if (i > 0) pdf.addPage('a4', 'landscape')
      pdf.addImage(
        canvas.toDataURL('image/jpeg', 0.92),
        'JPEG',
        (297 - imageW) / 2,
        10,
        imageW,
        imageH,
        undefined,
        'FAST',
      )
    }
  } else {
    const canvas = renderTableCanvas(opts)
    const pageW = 277 // A4 أفقي 297 − هامشان 10
    const ratio = pageW / canvas.width
    const slices = pageSlices(canvas.height, canvas.width)

    const slice = document.createElement('canvas')
    const ctx2d = slice.getContext('2d')
    if (!ctx2d) throw new Error('PDF_CANVAS_FAILED')

    for (let i = 0; i < slices.length; i += 1) {
      const { y0, h } = slices[i]!
      slice.width = canvas.width
      slice.height = Math.ceil(h)
      ctx2d.fillStyle = C.white
      ctx2d.fillRect(0, 0, slice.width, slice.height)
      ctx2d.drawImage(canvas, 0, y0, canvas.width, h, 0, 0, canvas.width, h)
      if (i > 0) pdf.addPage('a4', 'landscape')
      pdf.addImage(
        slice.toDataURL('image/jpeg', 0.92),
        'JPEG',
        10,
        10,
        pageW,
        h * ratio,
        undefined,
        'FAST',
      )
    }
  }

  pdf.setProperties({
    title: opts.title,
    subject: opts.meta ?? '',
    // لا اسم مُنشئ عند التصدير الرسمي — نفس قاعدة `company: null`
    creator: opts.company ?? 'نظام بلدية جزيرة الأكارم',
  })

  return pdf.output('blob')
}

/** بناء ثم تنزيل فوراً — الحالة الشائعة */
export async function exportTablePdf(opts: PdfTableOptions): Promise<void> {
  const blob = await buildTablePdf(opts)
  saveBlob(blob, opts.fileName)
}
