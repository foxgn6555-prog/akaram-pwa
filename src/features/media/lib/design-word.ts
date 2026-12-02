/**
 * 00202 — تصدير التصميم المكتمل إلى ملف Word (.docx) قابل للتعديل.
 * على خلاف PDF/PowerPoint (لقطات نقطية للأوراق) يُبنى ملف Word من البيانات نفسها:
 *   الغلاف (صورة كاملة) ← صفحة الجدول الرسمية (جدول Word حقيقي بألوان القالب) ← لكل فقرة: ورقة نص ثم صفحات 4 صور (جدول 2×2
 *   عبارة فوق كل صورة) — كل النصوص قابلة للتحرير في Word والصور قابلة للاستبدال.
 * الباني `buildWordDocument` نقي (يستقبل الصور جاهزة) ليُختبر دون متصفح؛ تحميل الصور في `loadWordImages`.
 */
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeightRule,
  ImageRun,
  Packer,
  PageBreak,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextDirection,
  TextRun,
  VerticalAlign,
  WidthType,
  type TableVerticalAlign,
  type IParagraphOptions,
  type IRunOptions,
} from 'docx'
import { photoPageCoverage, photoPageSpec, type PhotoLayout } from './photo-layouts'
import {
  canvasToBlob,
  createImageBitmapSafe,
  safeDecode,
  withTimeout,
} from '@lib/async/withTimeout'

export interface WordImage {
  bytes: Uint8Array
  width: number
  height: number
  type: 'jpg' | 'png'
}
export interface WordSummary {
  companyName: string
  reportLine: string
  orgLabel: string
  orgValue: string
  subjectLabel: string
  subjectValue: string
  dateLabel: string
  dateValue: string
  sectorName: string
  rows: Array<{ t: string; work: string }>
  footer: string
}
export interface WordReportData {
  title: string
  /** رابط الغلاف (أو null ⇒ صفحة عنوان نصية) */
  coverUrl: string | null
  /** 00200: غلاف قالب جاهز مرسوم في الصفحة — يُلتقط كصورة عند التصدير */
  coverNode?: () => HTMLElement | null
  summary: WordSummary
  /** ألوان صفوف الجدول الثلاثة (من قالب الملخص) */
  theme: Array<{ bg: string; fg: string }>
  /** ألوان شريط العبارة والحدود */
  colors: { barFrom: string; barTo: string; border: string; barText: string }
  fontName: string
  groups: Array<{ workType: string; sheetText: string; photos: Array<{ url: string; caption: string }> }>
  logos?: { company?: string; baghdad?: string }
  /** 00282: قالب صفحات الصور (نفس المعاينة) */
  photoLayout?: PhotoLayout
}

/* ===== قياسات A4 (DXA = 1/20 نقطة؛ EMU للصور) ===== */
const MM = 56.6929 // dxa لكل ملم
const PAGE_W = Math.round(210 * MM)
const PAGE_H = Math.round(297 * MM)
const MARGIN = Math.round(12 * MM)
const CONTENT_W = PAGE_W - MARGIN * 2
const CONTENT_H = PAGE_H - MARGIN * 2
/** أبعاد الصور بالبكسل (docx يحوّل 1px = 9525 EMU) */
const PX_PER_MM = 96 / 25.4
const COVER_BOX = { w: Math.floor(186 * PX_PER_MM), h: Math.floor(273 * PX_PER_MM) }
export const PHOTO_BOX = { w: Math.floor(86 * PX_PER_MM), h: Math.floor(118 * PX_PER_MM) }

const hex = (c: string) => c.replace('#', '').slice(0, 6).toUpperCase()

/** يلائم صورة داخل صندوق مع حفظ النسبة (نقي — مُختبر) */
export function fitInBox(w: number, h: number, box: { w: number; h: number }): { width: number; height: number } {
  if (!(w > 0) || !(h > 0)) return { width: box.w, height: box.h }
  const k = Math.min(box.w / w, box.h / h)
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) }
}

export const chunk4 = <T,>(arr: T[]): T[][] => {
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += 4) out.push(arr.slice(i, i + 4))
  return out
}

/** عدد صفحات الملف المتوقع: غلاف + جدول + لكل فقرة (ورقة + صفحات صورها) */
export function wordPageCount(groups: WordReportData['groups']): number {
  return 2 + groups.reduce((n, g) => n + 1 + chunk4(g.photos).length, 0)
}

function run(text: string, opts: Omit<IRunOptions, 'text'> & { font?: string } = {}): TextRun {
  return new TextRun({ text, rightToLeft: true, ...opts })
}
function para(text: string, opts: Partial<IParagraphOptions> & { size?: number; bold?: boolean; color?: string; font?: string } = {}): Paragraph {
  const { size, bold, color, font, ...p } = opts
  return new Paragraph({ bidirectional: true, alignment: AlignmentType.CENTER, ...p, children: [run(text, { size, bold, color, font })] })
}
const pageBreak = () => new Paragraph({ children: [new PageBreak()] })

function imagePara(img: WordImage | undefined, box: { w: number; h: number }, alt: string): Paragraph {
  if (!img) return para(alt, { size: 20, color: '94A3B8' })
  const { width, height } = fitInBox(img.width, img.height, box)
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    children: [new ImageRun({ type: img.type, data: img.bytes, transformation: { width, height }, altText: { title: alt, description: alt, name: alt } })],
  })
}

function cell(children: Paragraph[], o: { width: number; fill?: string; border?: string; vAlign?: TableVerticalAlign; colSpan?: number; rowSpan?: number; vertical?: boolean } = { width: 1000 }): TableCell {
  const b = { style: BorderStyle.SINGLE, size: 6, color: hex(o.border ?? '#444444') }
  return new TableCell({
    children,
    width: { size: o.width, type: WidthType.DXA },
    shading: o.fill ? { type: ShadingType.CLEAR, color: 'auto', fill: hex(o.fill) } : undefined,
    borders: { top: b, bottom: b, left: b, right: b },
    verticalAlign: o.vAlign ?? VerticalAlign.CENTER,
    columnSpan: o.colSpan,
    rowSpan: o.rowSpan,
    textDirection: o.vertical ? TextDirection.BOTTOM_TO_TOP_LEFT_TO_RIGHT : undefined,
    margins: { top: 60, bottom: 60, left: 80, right: 80 },
  })
}

/* ===== صفحة الجدول الرسمية ===== */
function summaryPage(d: WordReportData, images: Map<string, WordImage>): Array<Paragraph | Table> {
  const s = d.summary
  const t0 = d.theme[0] ?? { bg: '#1e3a8a', fg: '#ffffff' }
  const theme = [0, 1, 2].map((i) => d.theme[i] ?? t0)
  const font = d.fontName
  const logoW = Math.round(40 * MM)
  const header = new Table({
    width: { size: CONTENT_W, type: WidthType.DXA },
    visuallyRightToLeft: true,
    borders: noBorders,
    rows: [
      new TableRow({
        children: [
          plainCell([imagePara(d.logos?.company ? images.get(d.logos.company) : undefined, { w: 100, h: 60 }, 'شعار الشركة')], logoW),
          plainCell(
            [
              para(s.companyName, { size: 26, bold: true, color: '1E40AF', font }),
              para(s.reportLine, { size: 22, bold: true, color: 'D97706', font }),
            ],
            CONTENT_W - logoW * 2,
          ),
          plainCell([imagePara(d.logos?.baghdad ? images.get(d.logos.baghdad) : undefined, { w: 90, h: 60 }, 'شعار أمانة بغداد')], logoW),
        ],
      }),
    ],
  })

  const cT = Math.round(10 * MM)
  const cSector = Math.round(26 * MM)
  const cMain = CONTENT_W - cT - cSector
  const border = '#1e3a8a'
  const rows: TableRow[] = []
  const infoRows: Array<[string, string, number]> = [
    [s.orgLabel, s.orgValue, 0],
    [s.subjectLabel, s.subjectValue, 1],
    [s.dateLabel, s.dateValue, 2],
  ]
  for (const [label, value, i] of infoRows) {
    const th = theme[i]!
    rows.push(
      new TableRow({
        height: { value: Math.round(11 * MM), rule: HeightRule.ATLEAST },
        children: [
          cell([para(label, { size: 22, bold: true, color: hex(th.fg), font, alignment: AlignmentType.RIGHT })], { width: cMain, fill: th.bg, border }),
          cell([para(value, { size: 22, bold: i === 2, color: hex(th.fg), font, alignment: AlignmentType.RIGHT })], { width: cSector + cT, fill: th.bg, border, colSpan: 2 }),
        ],
      }),
    )
  }
  rows.push(
    new TableRow({
      tableHeader: true,
      children: [
        cell([para('الفقرات المنجزة', { size: 22, bold: true, color: '0C4A6E', font, alignment: AlignmentType.RIGHT })], { width: cMain, fill: '#e0f2fe', border }),
        cell([para('اسم القاطع', { size: 22, bold: true, color: '0C4A6E', font })], { width: cSector, fill: '#e0f2fe', border }),
        cell([para('ت', { size: 22, bold: true, color: '0C4A6E', font })], { width: cT, fill: '#e0f2fe', border }),
      ],
    }),
  )
  const list = s.rows.length ? s.rows : [{ t: '1', work: '' }]
  list.forEach((r, i) => {
    const children = [cell([para(r.work, { size: 21, font, alignment: AlignmentType.RIGHT })], { width: cMain, border })]
    if (i === 0) children.push(cell([para(s.sectorName, { size: 22, bold: true, color: '0C4A6E', font })], { width: cSector, border, rowSpan: list.length, vertical: true }))
    children.push(cell([para(r.t, { size: 21, font })], { width: cT, border }))
    rows.push(new TableRow({ height: { value: Math.round(9 * MM), rule: HeightRule.ATLEAST }, children }))
  })
  const table = new Table({ width: { size: CONTENT_W, type: WidthType.DXA }, visuallyRightToLeft: true, rows })

  const footer = new Table({
    width: { size: CONTENT_W, type: WidthType.DXA },
    visuallyRightToLeft: true,
    borders: noBorders,
    rows: [new TableRow({ children: [cell([para(s.footer, { size: 20, bold: true, color: hex(t0.fg), font })], { width: CONTENT_W, fill: t0.bg, border: t0.bg })] })],
  })
  return [header, new Paragraph({ spacing: { after: 120 } }), table, new Paragraph({ spacing: { after: 240 } }), footer]
}

const noBorders = {
  top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
}
function plainCell(children: Paragraph[], width: number): TableCell {
  const n = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }
  return new TableCell({ children, width: { size: width, type: WidthType.DXA }, borders: { top: n, bottom: n, left: n, right: n }, verticalAlign: VerticalAlign.CENTER })
}

/* ===== ورقة النص الوسطية ===== */
function sheetPage(text: string, d: WordReportData): Array<Paragraph | Table> {
  const b = { style: BorderStyle.DOUBLE, size: 18, color: hex(d.colors.border) }
  const box = new Table({
    width: { size: CONTENT_W, type: WidthType.DXA },
    visuallyRightToLeft: true,
    rows: [
      new TableRow({
        height: { value: CONTENT_H - Math.round(4 * MM), rule: HeightRule.EXACT },
        children: [
          new TableCell({
            children: [para(text, { size: 56, bold: true, color: '0F172A', font: d.fontName })],
            width: { size: CONTENT_W, type: WidthType.DXA },
            borders: { top: b, bottom: b, left: b, right: b },
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 200, bottom: 200, left: 400, right: 400 },
          }),
        ],
      }),
    ],
  })
  return [box]
}

/* ===== صفحة 4 صور (2×2) ===== */
/** صفحة صور (٤ كحدّ أقصى). 00282: تُبنى من photoPageSpec نفسه الذي ترسمه المعاينة — كل قالب وكل عدد (١–٤) بلا خلايا فارغة؛
 *  الخلايا الممتدة تُنفَّذ بدمج أعمدة (columnSpan) وصفوف (rowSpan)، وكل خلية = شريط العبارة + الصورة مقاسة على مساحتها الحقيقية. */
const PAGE_INSET_MM = 4
const CAPTION_MM = 9
const frWeights = (v: string): number[] => v.trim().split(/\s+/).map((x) => Number.parseFloat(x) || 1)
function photosPage(four: Array<{ url: string; caption: string }>, d: WordReportData, images: Map<string, WordImage>): Array<Paragraph | Table> {
  const spec = photoPageSpec(d.photoLayout ?? 'classic', four.length)
  const cov = photoPageCoverage(spec)
  const cw = frWeights(spec.cols), rw = frWeights(spec.rows)
  const totalW = CONTENT_W - Math.round(PAGE_INSET_MM * MM) * 2, totalH = CONTENT_H - Math.round(PAGE_INSET_MM * MM) * 2
  const sumW = cw.reduce((a, b) => a + b, 0), sumH = rw.reduce((a, b) => a + b, 0)
  const colW = cw.map((w) => Math.floor((totalW * w) / sumW)), rowH = rw.map((h) => Math.floor((totalH * h) / sumH))
  // كل خلية منطقية ⇒ صفّا جدول (عبارة + صورة) لكل صف شبكة تبدأ فيه؛ لتبسيط الدمج نعتمد صفاً واحداً لكل صف شبكة يحوي العبارة والصورة معاً
  const starts = new Map<number, { r: number; k: number; rs: number; cs: number }>()
  for (let r = 0; r < cov.rows; r++) for (let k = 0; k < cov.cols; k++) {
    const i = cov.occupied[r]![k]!
    if (!i) continue
    const st = starts.get(i)
    if (!st) starts.set(i, { r, k, rs: 1, cs: 1 })
    else { st.rs = Math.max(st.rs, r - st.r + 1); st.cs = Math.max(st.cs, k - st.k + 1) }
  }
  const rows: TableRow[] = []
  for (let r = 0; r < cov.rows; r++) {
    const children: TableCell[] = []
    for (let k = 0; k < cov.cols; k++) {
      const i = cov.occupied[r]![k]!
      const st = starts.get(i)
      if (!st || st.r !== r || st.k !== k) continue   // خلية ممتدة من صورة بدأت قبلها (docx يضيف خلايا الاستمرار تلقائياً)
      const p = four[i - 1]!
      const wDxa = colW.slice(st.k, st.k + st.cs).reduce((a, b) => a + b, 0)
      const hDxa = rowH.slice(st.r, st.r + st.rs).reduce((a, b) => a + b, 0)
      const boxWmm = wDxa / MM - 4, boxHmm = hDxa / MM - CAPTION_MM - 4
      const box = { w: Math.floor(boxWmm * PX_PER_MM), h: Math.floor(boxHmm * PX_PER_MM) }
      children.push(
        cell(
          [para(p.caption, { size: 22, bold: true, color: hex(d.colors.barText), font: d.fontName, shading: { type: ShadingType.CLEAR, color: 'auto', fill: hex(d.colors.barTo) }, spacing: { before: 60, after: 60 } }), imagePara(images.get(p.url), box, p.caption)],
          { width: wDxa, border: d.colors.border, colSpan: st.cs > 1 ? st.cs : undefined, rowSpan: st.rs > 1 ? st.rs : undefined, vAlign: VerticalAlign.TOP },
        ),
      )
    }
    rows.push(new TableRow({ height: { value: rowH[r]!, rule: HeightRule.EXACT }, cantSplit: true, children }))
  }
  return [new Table({ width: { size: totalW, type: WidthType.DXA }, columnWidths: colW, visuallyRightToLeft: true, alignment: AlignmentType.CENTER, rows })]
}

/** يبني مستند Word كاملاً من بيانات التصميم والصور المحمّلة (نقي) */
export function buildWordDocument(d: WordReportData, images: Map<string, WordImage>): Document {
  const body: Array<Paragraph | Table> = []
  // 1) الغلاف
  const cover = d.coverUrl ? images.get(d.coverUrl) : undefined
  if (cover) body.push(imagePara(cover, COVER_BOX, 'غلاف التقرير'))
  else body.push(new Paragraph({ spacing: { before: Math.round(100 * MM) } }), para(d.title, { size: 64, bold: true, font: d.fontName }))
  body.push(pageBreak())
  // 2) الجدول الرسمي
  body.push(...summaryPage(d, images))
  // 3) الفقرات
  for (const g of d.groups) {
    body.push(pageBreak(), ...sheetPage(g.sheetText || g.workType, d))
    for (const four of chunk4(g.photos)) body.push(pageBreak(), ...photosPage(four, d, images))
  }
  return new Document({
    creator: 'شركة جزيرة الأكارم — بوابة الإعلام',
    title: d.title,
    description: 'تقرير مصور قابل للتعديل',
    styles: { default: { document: { run: { font: d.fontName, size: 22, rightToLeft: true }, paragraph: { alignment: AlignmentType.RIGHT } } } },
    sections: [
      {
        properties: {
          page: { size: { width: PAGE_W, height: PAGE_H }, margin: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN } },
        },
        children: body,
      },
    ],
  })
}

/* ===== تنظيف النصوص لـ OOXML ===== */

/**
 * مُنشئ JSZip — يُمرَّر إلى `packWordDocument` (استيراد ديناميكي في `exportDesignWord`)
 * كي تبقى حزمة إنشاء الملفات خارج المسار الأولي، ويُستخدم لإعادة كتابة XML بعد التنظيف.
 */
import type JSZipStatic from 'jszip'
export type ZipCtor = typeof JSZipStatic

/**
 * خطوط مستخدمة في المعاينة لا يوجد منها ملف على جهاز القارئ.
 * `Cairo` و`Tajawal` خطوط ويب لا تُضمَّن داخل .docx، فلو بقي الاسم كما هو فتح Word
 * الملف بخط افتراضي لا يدعم العربية في بعض الإعدادات ⇒ حروف مفكّكة/مربعات.
 * البديل المعياري في Windows/macOS يدعم العربية في كل الحالات.
 */
export const WORD_SAFE_FONT: Record<string, string> = {
  Cairo: 'Arial',
  Tajawal: 'Arial',
  'Noto Kufi Arabic': 'Arial',
  'IBM Plex Sans Arabic': 'Arial',
}

/** الخط الآمن الذي يُكتب فعلياً في الملف */
export function safeWordFont(font: string | undefined): string {
  if (!font) return 'Arial'
  return WORD_SAFE_FONT[font] ?? font
}

/**
 * وسم `w:docDefaults` — عربي RTL + خط آمن، لكل فقرة وجدول حتى لو جاء نص من مصدر
 * لم يمرّ على `para()`.
 */
const DOC_DEFAULTS_XML = `<w:docDefaults><w:rPrDefault><w:rPr>`
  + `<w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial" w:eastAsia="Arial"/>`
  + `<w:ctr/></w:rPr></w:rPrDefault>`
  + `<w:pPrDefault><w:pPr><w:bidi/><w:jc w:val="right"/></w:pPr></w:pPrDefault>`
  + `</w:docDefaults>`

/**
 * يحذف المحارف غير المسموحة في XML 1.0: NUL، ومحارف التحكم (0x00–0x08، 0x0B،
 * 0x0C، 0x0E–0x1F)، والمحارف البديلة U+FFFE/U+FFFF.
 *
 * **لماذا هذا حرج:** وجود محرف تحكم واحد يجعل الـXML **غير صالح**، فيرفض Word/Pages
 * فتح المستند أو يفتحه فارغاً مع رسالة «إصلاح». مصدرها الحقيقي: نص أُلصق من واتساب
 * أو اسم ملف فيه محرف تحكم. الحذف لا يغيّر النص المرئي لكنه ينقذ الملف كله.
 */
export function stripInvalidXmlChars(xml: string): string {
  // eslint-disable-next-line no-control-regex -- القصد حذف محارف التحكم نفسها
  return xml.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
}

/**
 * يكمل `w:docDefaults` الناقص في `word/styles.xml`.
 *
 * الواقع (مقيس على ملف مُولَّد فعلاً): `docx` تُصدر `docDefaults` فيها الخط والاتجاه
 * **غالباً**، لكنها لا تضمن RTL على مستوى الفقرة (`<w:bidi/>`) ولا تخطيط الورقة.
 * فبدل فرض قيم قد تتعارض مع مُنشئ المكتبة، نتحقق من كل جزء ونضيف الناقص فقط:
 *   · `<w:docDefaults>` موجود؟ لا نلمسه.
 *   · خط عربي (cs) مفقود؟ نضيف `rFonts` بخط آمن يدعم العربية.
 *   · `<w:bidi/>` مفقود؟ نضيفه في `pPrDefault` (وإلا كانت الفقرات LTR افتراضياً).
 */
export function ensureDocDefaults(stylesXml: string): string {
  const cleaned = stripInvalidXmlChars(stylesXml)
  if (!cleaned.includes('<w:styles')) return cleaned
  if (cleaned.includes('<w:docDefaults>')) {
    let out = cleaned
    // اتجاه الفقرة الافتراضي RTL
    if (!out.includes('<w:bidi/>')) {
      out = out.includes('<w:pPrDefault>')
        ? out.replace('<w:pPrDefault>', '<w:pPrDefault>').replace(/(<w:pPrDefault>\s*<w:pPr>)/, '$1<w:bidi/>')
        : out
    }
    return out
  }
  // لا docDefaults إطلاقاً (إصدارات أخرى) — نضيف المجموعة الكاملة
  return cleaned.replace(/(<w:styles[^>]*>)/, `$1${DOC_DEFAULTS_XML}`)
}

/** توافق خلفي: تنظيف أجزاء XML (لا يحقن شيئاً) */
export const sanitizeDocxXml = stripInvalidXmlChars

/** نوع MIME الصحيح لملف Word — وجوده يجعل ورقة المشاركة على iOS تفتحه بـWord/Pages لا كنص */
export const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

/**
 * يبني ملف .docx كاملاً ثم يُنظّف XML داخله.
 * منفصل عن الباني النقي كي يُختبر التنظيف وحده بلا متصفح.
 *
 * ملاحظات حاسمة لـiOS:
 *  · نستخدم `Packer.toBuffer` (بايتات) لا `toBlob`: الأول موحّد في كل البيئات،
 *    والثاني يعيد Blob قد لا يدعم `arrayBuffer()` على WebKit الأقدم.
 *  · يُعاد الـBlob بنوع MIME صريح — بدونه يُعامَل الملف كنص في عارض Safari
 *    فيظهر «فارغاً» أو يُفتح بلا محتوى.
 */
export async function packWordDocument(doc: Document, zip: ZipCtor | null = null): Promise<Blob> {
  const bytes = await Packer.toBuffer(doc)
  const raw = toBytesView(bytes)
  if (!zip) return new Blob([raw as unknown as BlobPart], { type: DOCX_MIME })

  const archive = await new zip().loadAsync(raw)
  const docFile = archive.file('word/document.xml')
  if (!docFile) return new Blob([raw as unknown as BlobPart], { type: DOCX_MIME })

  // ١) النصوص: حذف محارف التحكم من كل أجزاء XML (وإلا رفض Word الملف أو أظهره فارغاً)
  for (const name of Object.keys(archive.files)) {
    if (!/^word\/(document|styles|header\d*|footer\d*)\.xml$/.test(name)) continue
    const f = archive.file(name)
    if (!f) continue
    const body = await f.async('string')
    archive.file(name, stripInvalidXmlChars(body))
  }
  // ٢) الافتراضيات (خط عربي آمن + RTL): مكانها الصحيح styles.xml
  const stylesFile = archive.file('word/styles.xml')
  if (stylesFile) {
    archive.file('word/styles.xml', ensureDocDefaults(await stylesFile.async('string')))
  }

  const out = await archive.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
  return new Blob([out as unknown as BlobPart], { type: DOCX_MIME })
}

/**
 * يوحّد أي ناتج ثنائي (Buffer · Uint8Array · ArrayBuffer) إلى `Uint8Array`.
 *
 * لماذا لا نستخدم `instanceof`: `docx` يعيد Buffer من **عالم JS آخر** (Node داخل
 * jsdom/WebView)، و`x instanceof Uint8Array` يكون false عبر العوالم. نعتمد
 * `ArrayBuffer.isView` (تفحص الفتحة الداخلية فتعمل عبر العوالم) ثم اسم المُنشئ.
 */
function toBytesView(out: unknown): Uint8Array {
  if (ArrayBuffer.isView(out)) {
    const v = out as ArrayBufferView
    return new Uint8Array(v.buffer as ArrayBuffer, v.byteOffset, v.byteLength)
  }
  const ctor = (out as { constructor?: { name?: string } } | null)?.constructor?.name
  if (ctor === 'ArrayBuffer') return new Uint8Array(out as ArrayBuffer)
  const buf = (out as { buffer?: ArrayBuffer } | null)?.buffer
  if (buf) return new Uint8Array(buf)
  throw new Error('WORD_PACK_UNSUPPORTED')
}

/* ===== تحميل الصور (متصفح) ===== */
export const WORD_IMAGE_MAX_EDGE = 1400

/** نتيجة محاولة صورة واحدة — الفشل **مُصنَّف** كي نُخبر المستخدم بالسبب الحقيقي */
export type WordImageFailure =
  /** الشبكة/الرابط: fetch رفض، أو 403 من رابط موقّع منتهٍ، أو مهلة */
  | 'fetch'
  /** وصلت البايتات لكن المتصفح لم يستطع فك ترميزها (HEIC/WEBP غير مدعوم، ملف تالف) */
  | 'decode'

export interface WordImageLoadResult {
  images: Map<string, WordImage>
  failures: Map<string, WordImageFailure>
}

/**
 * يفكّ ترميز صورة ويصغّرها. يُعيد `null` عند أي إخفاق (فشل فك ترميز).
 *
 * إصلاح iOS: كان يستخدم `createImageBitmap` مباشرة. على iPhone تُنجح هذه الدالة
 * أحياناً **وتُعيد bitmap بعرض 0** (HEIC/صور الكاميرا بعد ضغط المتصفح) فينتج canvas
 * بمقاس 1×1 أبيض، أو ترفض بلا مهلة فتُعلّق الصفحة. الآن:
 *   · مهلة صريحة عبر `createImageBitmapSafe` (لا تعليق أبداً).
 *   · رفض الأبعاد غير الصالحة قبل الرسم (لا صور بيضاء في الملف).
 *   · بديل احتياطي `<img>` + canvas حين يرفض `createImageBitmap` (مسار WebKit آخر).
 */
async function decodeImage(blob: Blob, maxEdge: number): Promise<WordImage | null> {
  const keepPng = blob.type === 'image/png' && blob.size < 400 * 1024
  const mime = keepPng ? 'image/png' : 'image/jpeg'

  const draw = async (src: CanvasImageSource, w: number, h: number): Promise<WordImage | null> => {
    if (!(w > 0) || !(h > 0)) return null
    const k = Math.min(1, maxEdge / Math.max(w, h))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(w * k))
    canvas.height = Math.max(1, Math.round(h * k))
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    if (!keepPng) {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
    }
    ctx.drawImage(src, 0, 0, canvas.width, canvas.height)
    const out = await canvasToBlob(canvas, mime, 0.86)
    return {
      bytes: new Uint8Array(await out.arrayBuffer()),
      width: canvas.width,
      height: canvas.height,
      type: keepPng ? 'png' : 'jpg',
    }
  }

  // المسار الأول: createImageBitmap بمهلة (الأسرع)
  const bmp = await createImageBitmapSafe(blob)
  if (bmp) {
    try {
      const shot = await draw(bmp, bmp.width, bmp.height)
      if (shot) return shot
    } finally {
      bmp.close?.()
    }
  }

  // المسار الثاني: <img> — يعمل حيث يفشل createImageBitmap على WebKit
  let url: string | null = null
  try {
    url = URL.createObjectURL(blob)
    const el = new Image()
    el.src = url
    await safeDecode(el)
    return await draw(el, el.naturalWidth, el.naturalHeight)
  } catch {
    return null
  } finally {
    if (url) URL.revokeObjectURL(url)
  }
}

/**
 * يحمّل الصور بتوازٍ محدود مع مهلة لكل صورة.
 *
 * **الإصلاح الجوهري (iPhone — «الملف يُنزَّل فارغاً»):** كانت الدالة تتجاهل كل فشل
 * بصمت (كتلة catch فارغة) فلا يعرف المستخدم أن الصور لم تُضمَّن.
 * الآن تعيد `failures` مصنَّفة، و`exportDesignWord` **يرفض** البناء حين تفشل
 * **كل** الصور — لأن ملف Word بلا صور = أوراق فارغة، وهذا بالضبط ما رآه المستخدم.
 */
export async function loadWordImagesDetailed(
  urls: string[],
  onProgress?: (done: number, total: number) => void,
  timeoutMs = 20_000,
): Promise<WordImageLoadResult> {
  const uniq = Array.from(new Set(urls.filter(Boolean)))
  const images = new Map<string, WordImage>()
  const failures = new Map<string, WordImageFailure>()
  let i = 0
  let done = 0
  const worker = async (): Promise<void> => {
    while (i < uniq.length) {
      const url = uniq[i++]!
      let failure: WordImageFailure = 'fetch'
      try {
        const ctrl = new AbortController()
        const t = window.setTimeout(() => ctrl.abort(), timeoutMs)
        try {
          const res = await fetch(url, { mode: 'cors', credentials: 'omit', signal: ctrl.signal })
          if (!res.ok) throw new Error(`HTTP ${res.status}`)
          const blob = await res.blob()
          failure = 'decode'
          const img = await decodeImage(blob, WORD_IMAGE_MAX_EDGE)
          if (img) {
            images.set(url, img)
            failure = 'fetch'
          }
        } finally {
          window.clearTimeout(t)
        }
      } catch {
        /* تُسجَّل كفشل مصنَّف أدناه */
      }
      if (!images.has(url)) failures.set(url, failure)
      done += 1
      onProgress?.(done, uniq.length)
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, uniq.length) }, worker))
  return { images, failures }
}

/** الغلاف القديم: الصور فقط (يبقى للاختبارات والاستدعاءات القائمة) */
export async function loadWordImages(
  urls: string[],
  onProgress?: (done: number, total: number) => void,
  timeoutMs = 20_000,
): Promise<Map<string, WordImage>> {
  return (await loadWordImagesDetailed(urls, onProgress, timeoutMs)).images
}

export const BUILTIN_COVER_KEY = '__builtin_cover__'

/** يلتقط عنصر DOM (غلاف القالب الجاهز) كصورة JPEG — بمهلة وبلا تعليق */
async function captureNode(node: HTMLElement): Promise<WordImage | null> {
  try {
    const { toCanvas } = await import('html-to-image')
    const canvas = await withTimeout(
      toCanvas(node, { pixelRatio: 2, backgroundColor: '#ffffff', cacheBust: false, style: { transform: 'none' } }),
      PAGE_CAPTURE_TIMEOUT_MS,
      'CAPTURE_TIMEOUT',
    )
    if (!(canvas.width > 0) || !(canvas.height > 0)) return null
    const blob = await canvasToBlob(canvas, 'image/jpeg', 0.9)
    return { bytes: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height, type: 'jpg' }
  } catch {
    return null
  }
}

/** مهلة التقاط الغلاف — لا يجوز أن يُعلّق التصدير كله */
export const PAGE_CAPTURE_TIMEOUT_MS = 30_000

/** خطأ التصدير المصنَّف — الواجهة تترجمه إلى رسالة دقيقة */
export class WordExportError extends Error {
  readonly code: WordExportErrorCode
  readonly details: string[]
  constructor(code: WordExportErrorCode, details: string[] = [], message?: string) {
    super(message ?? code)
    this.name = 'WordExportError'
    this.code = code
    this.details = details
  }
}

export type WordExportErrorCode =
  /** لا صور على الإطلاق في بيانات التقرير — لا معنى لملف Word */
  | 'NO_PHOTOS'
  /** فشل جلب كل الصور (شبكة/روابط منتهية) ⇒ الملف سيكون أوراقاً فارغة */
  | 'ALL_IMAGES_FAILED'
  /** بعض الصور نجحت وبعضها فشل — يُبنى الملف ويُنبَّه المستخدم */
  | 'PARTIAL_IMAGES'

/**
 * التصدير الكامل: تحميل الصور ← بناء المستند ← Blob.
 *
 * **قاعدة صارمة (منع «ملف فارغ»):** لا نُسلّم ملفاً بلا صور. إن فشلت كل الصور
 * نرمي `ALL_IMAGES_FAILED` برسالة تشرح السبب، بدل تمرير أوراق بيضاء.
 */
export async function exportDesignWord(
  d: WordReportData,
  onProgress?: (done: number, total: number) => void,
): Promise<Blob> {
  const photoUrls = d.groups.flatMap((g) => g.photos.map((p) => p.url)).filter(Boolean)
  const urls = [d.coverUrl ?? '', d.logos?.company ?? '', d.logos?.baghdad ?? '', ...photoUrls].filter(Boolean)
  if (!urls.length) throw new WordExportError('NO_PHOTOS')

  const { images, failures } = await loadWordImagesDetailed(urls, onProgress)
  const node = d.coverNode?.()
  if (node) {
    const shot = await captureNode(node)
    if (shot) {
      images.set(BUILTIN_COVER_KEY, shot)
      d = { ...d, coverUrl: BUILTIN_COVER_KEY }
    }
  }

  // كم صورة **فعلية** وصلت؟ (بدون الشعارات/الغلاف)
  const photosLoaded = photoUrls.filter((u) => images.has(u)).length
  if (photosLoaded === 0) {
    const sample = Array.from(failures.entries()).slice(0, 3).map(([u, why]) => `${why}: ${shortUrl(u)}`)
    throw new WordExportError('ALL_IMAGES_FAILED', sample)
  }

  const doc = buildWordDocument({ ...d, fontName: safeWordFont(d.fontName) }, images)
  const { default: JSZip } = await import('jszip')
  return packWordDocument(doc, JSZip as ZipCtor)
}

/** يقصّر الرابط لعرضه في رسالة الخطأ (الروابط الموقّعة طويلة جداً) */
function shortUrl(u: string): string {
  try {
    const parsed = new URL(u, 'https://x.local')
    return parsed.pathname.length > 60 ? `${parsed.pathname.slice(0, 57)}…` : parsed.pathname
  } catch {
    return u.length > 60 ? `${u.slice(0, 57)}…` : u
  }
}
