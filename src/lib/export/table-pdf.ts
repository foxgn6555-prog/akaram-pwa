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
const cellText = (v: unknown): string => {
  if (v === null || v === undefined || v === '') return '—'
  return String(v)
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

  // الأعمدة النسبية ⇒ بكسل. الافتراضي 100 لو لم يُحدَّد.
  const weights = opts.columns.map((c) => c.width ?? 100)
  const totalWeight = weights.reduce((a, b) => a + b, 0)
  const tableW = 1180
  const colW = weights.map((w) => (w / totalWeight) * tableW)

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
      let text = col.header
      while (text.length > 1 && c.measureText(text).width > w - 8) text = `${text.slice(0, -2)}…`
      c.fillText(text, x + w / 2, y + headH / 2)
    })
    y += headH
  }

  /**
   * صف واحد. `danger` و`ok` اختياريان: نُلوّن الخلية حين تكون دلالتها
   * «لم تُزر» أو «مؤكد» — نفس اصطلاح الشاشة. التلوين لا يُخترع هنا،
   * بل يُمرَّر عبر `key` معروف في الصف.
   */
  const drawRow = (
    row: Record<string, unknown>,
    bg: string,
    opts2: { colorKey?: string } = {},
  ) => {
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
      c.textAlign = col.align === 'right' ? 'right' : col.align === 'left' ? 'left' : 'center'
      const max = w - 8
      while (text.length > 1 && c.measureText(text).width > max) text = `${text.slice(0, -2)}…`
      const tx =
        col.align === 'right' ? x + w - 4 : col.align === 'left' ? x + 4 : x + w / 2
      c.fillText(text, tx, y + rowH / 2)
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

/**
 * يبني PDF من الجدول ويُعيده كـBlob — بلا تنزيل.
 * الفصل مقصود: الاختبارات تفحص البايتات، وبعض الصفحات تريد الأرشفة قبل التنزيل.
 */
export async function buildTablePdf(opts: PdfTableOptions): Promise<Blob> {
  if (opts.rows.length === 0) {
    throw new Error('PDF_EMPTY: لا صفوف للتصدير')
  }
  const canvas = renderTableCanvas(opts)
  const { jsPDF } = await import('jspdf')

  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true })
  const pageW = 277 // A4 أفقي 297 − هامشان 10
  const pageH = 190
  const ratio = pageW / canvas.width
  const sliceHpx = pageH / ratio
  const pages = Math.max(1, Math.ceil(canvas.height / sliceHpx))

  const slice = document.createElement('canvas')
  const ctx2d = slice.getContext('2d')
  if (!ctx2d) throw new Error('PDF_CANVAS_FAILED')

  for (let i = 0; i < pages; i += 1) {
    const y0 = i * sliceHpx
    const h = Math.min(sliceHpx, canvas.height - y0)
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
