/**
 * تصدير التقرير المصور كملف (HTML / PDF / PowerPoint) — من المعاينة نفسها.
 *
 * المبدأ: الملف يجب أن يطابق المعاينة المطبوعة حرفياً، لذلك لا نعيد بناء التصميم
 * بل نلتقط أوراق التقرير `.rp-page` كما رُسمت في المتصفح:
 *  · HTML  → نسخة مستقلة بالكامل (الأنماط مُدمجة في كل عنصر والصور Base64)
 *            تُفتح في أي متصفح وتُطبع بنفس فواصل الصفحات.
 *  · PDF   → كل ورقة تُحوَّل إلى صورة عالية الدقة ثم تُوضع على صفحة A4 عمودية.
 *  · PPTX  → كل ورقة شريحة مستقلة بقياس A4 (نفس الباني المستخدم لتقارير الشكاوى).
 *  00198: الصور تُصغَّر إلى 1600 بكسل وتُخزَّن مؤقتاً، مهلة لكل صورة/ورقة مع محاولة أخف، وشرائح JPEG — لا تعليق على الصور الكبيرة.
 *
 * الدوال النقية (بناء HTML/تسمية الملف/قياسات الشرائح) مفصولة عن الـDOM حتى تُختبر.
 */
import { buildPptx, type SlidePart } from '@lib/pptx/complaintPptx'
import type { WordReportData } from './design-word'
import { saveBlob } from '@lib/export/download'
// حُرّاس زمنيون: كل انتظار في هذا الملف يجب أن يكون له نهاية (انظر §١١-ب في تقرير الفحص)
import {
  canvasToBlob,
  createImageBitmapSafe,
  isTimeout,
  readBlobAsDataUrl,
  safeDecode,
  withTimeout,
  TimeoutError,
} from '@lib/async/withTimeout'

export type DesignExportFormat = 'docx' | 'html' | 'pdf' | 'pptx'

export const DESIGN_EXPORT_LABEL: Record<DesignExportFormat, string> = {
  docx: 'تصدير Word (قابل للتعديل)',
  html: 'تصدير HTML',
  pdf: 'تصدير PDF',
  pptx: 'تصدير PowerPoint',
}

export const DESIGN_EXPORT_EXT: Record<DesignExportFormat, string> = {
  docx: 'docx',
  html: 'html',
  pdf: 'pdf',
  pptx: 'pptx',
}

/** قياس شريحة الباني المشترك (16:9) بوحدة EMU، والورقة A4 عمودية تُوسَّط داخلها بكامل الارتفاع */
export const SLIDE_EMU = { cx: 12192000, cy: 6858000 } as const
export function a4PortraitBox(slide = SLIDE_EMU) {
  const h = slide.cy
  const w = Math.round((h * 210) / 297)
  return { x: Math.round((slide.cx - w) / 2), y: 0, w, h }
}

/** اسم ملف آمن: يحافظ على العربية ويزيل الرموز الممنوعة في ويندوز/لينكس */
export function designFileName(
  title: string,
  format: DesignExportFormat,
  date = new Date(),
): string {
  const clean = (title || 'تقرير-مصور')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, '-')
    .slice(0, 80)
  const stamp = date.toISOString().slice(0, 10)
  return `${clean}-${stamp}.${DESIGN_EXPORT_EXT[format]}`
}

/** صفحة واحدة ملتقطة: HTML مُسطّح (أنماط مدمجة + صور Base64) */
export interface CapturedPage {
  html: string
}

/** مستند HTML مستقل من الصفحات الملتقطة — يُطبع ورقة/صفحة بلا رؤوس متصفح */
export function buildStandaloneHtml(
  title: string,
  pages: CapturedPage[],
  fontFamily = "Cairo, Tajawal, 'Segoe UI', Tahoma, Arial, sans-serif",
): string {
  const body = pages.map((p) => `<section class="xp-page">${p.html}</section>`).join('\n')
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)}</title>
<style>
  @page { size: A4; margin: 0; }
  html, body { margin: 0; padding: 0; background: #e5e7eb; font-family: ${fontFamily}; }
  .xp-page { position: relative; width: 210mm; height: 297mm; margin: 6mm auto; background: #fff; overflow: hidden;
    box-shadow: 0 2px 12px rgb(15 23 42 / .18); break-after: page; page-break-after: always; }
  .xp-page:last-of-type { break-after: auto; page-break-after: auto; }
  .xp-page > * { position: absolute !important; inset: 10mm !important; width: 190mm !important; height: 277mm !important; margin: 0 !important; box-shadow: none !important; }
  img { max-width: 100%; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  @media print { html, body { background: #fff; } .xp-page { margin: 0; box-shadow: none; } }
</style>
</head>
<body>
${body}
</body>
</html>`
}

export function escapeHtml(v: unknown): string {
  return String(v).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  )
}

/** شريحة PowerPoint = صورة الورقة A4 موسَّطة بكامل ارتفاع الشريحة */
export function pageSlide(index: number, pngName: string): SlidePart {
  const b = a4PortraitBox()
  const xml =
    `<?xml version="1.0"?><p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">` +
    `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>` +
    `<p:pic><p:nvPicPr><p:cNvPr id="2" name="Page ${index + 1}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>` +
    `<p:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
    `<p:spPr><a:xfrm><a:off x="${b.x}" y="${b.y}"/><a:ext cx="${b.w}" cy="${b.h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>` +
    `</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`
  const rels =
    `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${pngName}"/>` +
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>` +
    `</Relationships>`
  return { xml, rels, images: [] }
}

/* ───────────────────────── الجزء المعتمد على المتصفح ───────────────────────── */

const STYLE_PROPS = [
  'display',
  'position',
  'top',
  'right',
  'bottom',
  'left',
  'inset',
  'width',
  'height',
  'min-width',
  'min-height',
  'max-width',
  'max-height',
  'margin',
  'padding',
  'border',
  'border-radius',
  'border-collapse',
  'border-spacing',
  'box-sizing',
  'box-shadow',
  'outline',
  'background',
  'background-color',
  'background-image',
  'background-size',
  'background-position',
  'background-repeat',
  'background-clip',
  'color',
  'opacity',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'line-height',
  'letter-spacing',
  'text-align',
  'text-decoration',
  'text-transform',
  'text-shadow',
  'writing-mode',
  'text-orientation',
  'white-space',
  'word-break',
  'overflow-wrap',
  'direction',
  'unicode-bidi',
  'vertical-align',
  'flex',
  'flex-direction',
  'flex-wrap',
  'flex-grow',
  'flex-shrink',
  'flex-basis',
  'justify-content',
  'justify-items',
  'align-items',
  'align-content',
  'align-self',
  'gap',
  'row-gap',
  'column-gap',
  'grid-template-columns',
  'grid-template-rows',
  'grid-template-areas',
  'grid-column',
  'grid-row',
  'grid-auto-flow',
  'place-items',
  'place-content',
  'object-fit',
  'object-position',
  'overflow',
  'z-index',
  'transform',
  'transform-origin',
  'aspect-ratio',
  'table-layout',
  'visibility',
  'cursor',
  '-webkit-background-clip',
  '-webkit-text-fill-color',
]

/** يُسقط العناصر الخاصة بالشاشة ويحوّل الأنماط المحسوبة إلى أنماط مضمّنة */
export async function flattenPage(page: HTMLElement): Promise<string> {
  const clone = page.cloneNode(true) as HTMLElement
  const srcNodes = [page, ...Array.from(page.querySelectorAll<HTMLElement>('*'))]
  const dstNodes = [clone, ...Array.from(clone.querySelectorAll<HTMLElement>('*'))]
  const removable: HTMLElement[] = []
  for (let i = 0; i < srcNodes.length; i++) {
    const src = srcNodes[i]
    const dst = dstNodes[i]
    if (!src || !dst) continue
    if (
      src.classList.contains('no-print') ||
      src.tagName === 'STYLE' ||
      src.tagName === 'SCRIPT' ||
      src.tagName === 'INPUT'
    ) {
      removable.push(dst)
      continue
    }
    const cs = window.getComputedStyle(src)
    const decl: string[] = []
    for (const prop of STYLE_PROPS) {
      const v = cs.getPropertyValue(prop)
      if (v && v !== 'normal' && v !== 'none' && v !== 'auto' && v !== '0px')
        decl.push(`${prop}:${v}`)
      else if (
        v &&
        (prop === 'display' || prop === 'position' || prop === 'width' || prop === 'height')
      )
        decl.push(`${prop}:${v}`)
    }
    if (i === 0) decl.push('margin:0', 'box-shadow:none')
    dst.setAttribute('style', decl.join(';'))
    dst.removeAttribute('class')
    dst.removeAttribute('contenteditable')
    dst.removeAttribute('data-testid')
    for (const a of Array.from(dst.attributes))
      if (a.name.startsWith('on')) dst.removeAttribute(a.name)
  }
  removable.forEach((n) => n.remove())
  // النصوص القابلة للتعديل تُرسم أزراراً على الشاشة — في الملف تصبح نصاً عادياً
  for (const btn of Array.from(clone.querySelectorAll('button'))) {
    const span = document.createElement('span')
    span.setAttribute(
      'style',
      `${btn.getAttribute('style') ?? ''};cursor:default;outline:none;appearance:none`,
    )
    while (btn.firstChild) span.appendChild(btn.firstChild)
    btn.replaceWith(span)
  }
  /**
   * الصور → Base64 حتى يبقى الملف مستقلاً عن الروابط الموقعة المؤقتة.
   *
   * نمرّر **العنصر الأصلي المعروض** (`srcNodes`) لا النسخة: بكسلاته مرسومة
   * بالفعل في الجهاز، فتُقرأ بلا شبكة إطلاقاً — وهذا ما يمنع «الصور الفارغة».
   *
   * و`crossorigin` يُزال من النسخة **دائماً**:
   *  · عند النجاح ⇒ المصدر صار `data:` ولا يحتاج CORS أصلاً.
   *  · عند الفشل ⇒ يبقى المصدر بعيداً، ووجوده **بلا** `crossorigin` أرجح للعرض
   *    (العرض لا يخضع لـCORS، القراءة فقط). فإزالته أسوأ حالة = سلوك ما قبل الإصلاح.
   */
  const srcImgs = srcNodes.filter((n): n is HTMLImageElement => n.tagName === 'IMG')
  const dstImgs = Array.from(clone.querySelectorAll('img'))
  await Promise.all(
    dstImgs.map(async (img, i) => {
      const src = img.getAttribute('src')
      img.removeAttribute('crossorigin')
      if (!src || src.startsWith('data:')) return
      const data = await toDataUrl(src, 2000, srcImgs[i])
      if (data) img.setAttribute('src', data)
    }),
  )
  return clone.outerHTML
}

/** مهلة جلب صورة واحدة — بعدها نتجاوزها بدل تعليق التصدير كله */
export const IMAGE_FETCH_TIMEOUT_MS = 20_000
/** أقصى ضلع للصور المضمّنة في الملف: الورقة تُرسم بدقة ×2 فلا حاجة لأكثر من ذلك */
export const EMBED_MAX_EDGE = 1600

/**
 * تخزين مؤقت لنتائج جلب الصور. **محدود** عن قصد:
 *  · الروابط الموقّعة تحمل `token` متغيّراً ⇒ كل محاولة مفتاح جديد ⇒ تضخّم لا نهائي.
 *  · الفشل يجب ألّا يُحفظ للأبد: إعادة المحاولة قد تنجح بعد استعادة الشبكة.
 * لذلك: حدّ أعلى للمدخلات، وحذف أقدمها عند التجاوز، وعدم تخزين النتائج الفاشلة.
 */
const dataUrlCache = new Map<string, Promise<string | null>>()
const DATA_URL_CACHE_MAX = 60

/**
 * ══ سبب «الصور تظهر في التطبيق وتختفي في الملف» (٢٠٢٦-١٢-٠٣) ══
 *
 * الصورة تُعرض عبر `<img>` — وهذا **لا يخضع لـCORS** (يُسمح بالعرض لا بالقراءة).
 * ثم كان التصدير يجلبها **من جديد** بـ`fetch` ليُضمّنها — وهذا يخضع لـCORS كاملاً.
 * فعلى iPhone (WebKit أشدّ، وذاكرة أضيق) يفشل الجلب لبعض الصور، فتُستبدل ببكسل
 * شفاف ⇒ التقرير يُصدَّر وصوره فارغة. نفس الصورة: تظهر على الشاشة وتغيب في الملف.
 *
 * ══ الإصلاح: لا نُعيد الجلب أصلاً — نأخذ ما رسمه المتصفح فعلاً ══
 * ترتيب المحاولات الآن:
 *
 *   ① **الشبكة المحلية**: الـService Worker خزّن الصورة التي عُرضت للتو
 *      (`caches.match` — طلب نفس-الأصل، بلا CORS، ناجح دائماً بعد العرض).
 *   ② **canvas من العنصر نفسه**: نعيد رسم `<img>` المعروض على canvas فتكون
 *      البكسلات «نظيفة» (لا تُسمّمها CORS لأن الصورة عُرِضت بلا crossOrigin)
 *      ⇒ `toDataURL` ينجح بلا شبكة إطلاقاً.
 *   ③ **fetch**: كما كان — احتياط أخير.
 *
 * وبقيت الحمايات: مهلة، تصغير، تخزين مؤقت، وبكسل بديل بلا تعليق.
 */
async function toDataUrl(
  url: string,
  maxEdge = EMBED_MAX_EDGE,
  liveImg?: HTMLImageElement,
): Promise<string | null> {
  const key = `${maxEdge}|${url}`
  const hit = dataUrlCache.get(key)
  if (hit) return hit
  const job = (async (): Promise<string | null> => {
    // ① نسخة عامل الخدمة (بلا شبكة ولا CORS)
    const cached = await fromCacheStorage(url)
    if (cached) {
      const shrunkC = await shrinkBlob(cached, maxEdge)
      const outC = await readBlobAsDataUrl(shrunkC ?? cached)
      if (outC) return outC
    }

    // ② العنصر المعروض نفسه (أدقّ مورد: بكسلات مرسومة فعلاً)
    if (liveImg) {
      const drawn = await fromLiveImage(liveImg, maxEdge)
      if (drawn) return drawn
    }

    // ③ الشبكة — احتياط أخير
    try {
      const ctrl = new AbortController()
      const timer = window.setTimeout(() => ctrl.abort(), IMAGE_FETCH_TIMEOUT_MS)
      let blob: Blob
      try {
        const res = await fetch(url, { mode: 'cors', signal: ctrl.signal })
        if (!res.ok) return null
        blob = await res.blob()
      } finally {
        window.clearTimeout(timer)
      }
      const shrunk = await shrinkBlob(blob, maxEdge)
      return await readBlobAsDataUrl(shrunk ?? blob)
    } catch {
      return null
    }
  })()
  // لا نحفظ الفشل: حذف المدخل عند null يسمح بمحاولة جديدة في الورقة التالية
  dataUrlCache.set(key, job)
  if (dataUrlCache.size > DATA_URL_CACHE_MAX) {
    const oldest = dataUrlCache.keys().next().value
    if (oldest !== undefined) dataUrlCache.delete(oldest)
  }
  void job.then(
    (v) => {
      if (v === null) dataUrlCache.delete(key)
    },
    () => dataUrlCache.delete(key),
  )
  return job
}

/**
 * ① يحاول قراءة الصورة من ذاكرة عامل الخدمة — بلا شبكة وبلا CORS.
 *
 * لماذا ينجح: الصور التي عُرضت في الصفحة مرّت عبر الـService Worker (مسار
 * CacheFirst للصور في sw.ts)، فهي **مخزّنة محلياً بالفعل**. قراءتها من الكاش
 * طلب نفس-الأصل ⇒ لا CORS ولا شبكة ⇒ لا فشل على iPhone.
 * يعيد null إن لم تكن مخزّنة (أول عرض بلا عامل خدمة، أو صورة خارجة عن القاعدة).
 */
async function fromCacheStorage(url: string): Promise<Blob | null> {
  if (typeof caches === 'undefined') return null
  try {
    const res = await withTimeout(caches.match(url), 3000, 'CACHE_MATCH_TIMEOUT')
    if (!res || !res.ok) return null
    const blob = await res.blob()
    return blob.size > 0 ? blob : null
  } catch {
    return null // لا كاش / محجوب / مهلة — ننتقل للمحاولة التالية
  }
}

/**
 * ② يرسم `<img>` **المعروض فعلاً** على canvas ويعيده Base64.
 *
 * ══ تصحيح (٢٠٢٦-١٢-٠٣) ══
 * كان الشرط هنا «نفس-الأصل فقط»، لأن صور التقرير كانت تُعرض بلا `crossOrigin`
 * فتُسمّم الـcanvas. **تغيّر ذلك**: مكوّن `ExportableImage` يعرضها الآن بـ
 * `crossOrigin='anonymous'`، و Supabase يُعيد `Access-Control-Allow-Origin`،
 * فصارت البكسلات **نظيفة** حتى وهي خارجية.
 *
 * ولهذا صار الشرط هو **الحقيقة الفعلية** لا النطاق: صورة `crossOrigin` مضبوطة
 * واكتسبت أبعاداً ⇒ المتصفح جلبها بطلب CORS ناجح ⇒ `toDataURL` لن يرمي.
 * هذا هو المسار الأدقّ والأسرع: **لا شبكة إطلاقاً**، ونفس البكسلات التي رآها
 * المستخدم على الشاشة — وهي بالتحديد العلّة التي كانت تُنتج ملفاً بصور فارغة.
 *
 * ولو أخطأنا التقدير فالـ`try/catch` يلتقط SecurityError ويعيد null فننتقل
 * إلى `fetch`. أي أن أسوأ حالة = سلوك اليوم، لا كسر.
 */
async function fromLiveImage(img: HTMLImageElement, maxEdge: number): Promise<string | null> {
  try {
    if (!img.complete || !img.naturalWidth) return null
    /**
     * هل بكسلات هذه الصورة «نظيفة» (يمكن قراءتها)؟
     *  · نفس-الأصل ⇒ نظيفة دائماً.
     *  · خارجية مع `crossOrigin` مضبوطة وقد اكتمل تحميلها ⇒ جُلبت بطلب CORS
     *    ناجح ⇒ نظيفة. (هذا ما يفعله ExportableImage للصور الموقّعة.)
     *  · خارجية بلا `crossOrigin` ⇒ **ملوّثة** ⇒ لا نحاول، فننتقل لـfetch.
     */
    let clean = false
    try {
      clean = new URL(img.src, window.location.href).origin === window.location.origin
    } catch {
      clean = false
    }
    if (!clean) clean = Boolean(img.crossOrigin)
    if (!clean) return null

    const w = img.naturalWidth
    const h = img.naturalHeight
    if (!w || !h) return null
    const k = Math.min(1, maxEdge / Math.max(w, h))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(w * k))
    canvas.height = Math.max(1, Math.round(h * k))
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    const out = canvas.toDataURL('image/jpeg', 0.9)
    return out.length > 1024 ? out : null
  } catch {
    return null // canvas مسموم — ننتقل للاحتياط
  }
}

/** يصغّر الصورة النقطية إلى ضلع أقصى ويعيدها JPEG؛ null إن لم يلزم أو تعذّر (نستخدم الأصل عندها) */
async function shrinkBlob(blob: Blob, maxEdge: number): Promise<Blob | null> {
  if (
    typeof createImageBitmap !== 'function' ||
    !blob.type.startsWith('image/') ||
    blob.type === 'image/svg+xml' ||
    blob.type === 'image/gif'
  )
    return null
  let bmp: ImageBitmap | null = null
  try {
    // مهلة صريحة: فك ترميز صورة كبيرة/HEIC على Safari قد لا ينتهي أبداً
    bmp = await createImageBitmapSafe(blob)
    if (!bmp) return null
    const edge = Math.max(bmp.width, bmp.height)
    if (edge <= maxEdge && blob.size < 600 * 1024) return null
    const k = Math.min(1, maxEdge / edge)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bmp.width * k))
    canvas.height = Math.max(1, Math.round(bmp.height * k))
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    // `canvas.toBlob` قد لا يستدعي الـcallback إطلاقاً على iOS — مهلة + رفض صريح
    return await canvasToBlob(canvas, 'image/jpeg', 0.86)
  } catch {
    return null
  } finally {
    bmp?.close?.()
  }
}

/** يترك المتصفح يرسم شريط التقدّم بين الأوراق */
const nextFrame = () => new Promise<void>((r) => window.setTimeout(r, 0))

export function reportPages(root: ParentNode = document): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>('#design-report .rp-page'))
}

/** تنزيل موحّد — نفس المسار المجرَّب على iPhone في src/lib/export/download.ts */
export function downloadBlob(blob: Blob, name: string) {
  saveBlob(blob, name)
}

/** يرسم الورقة كصورة PNG بدقة عالية — عبر html-to-image (المتصفح نفسه يرسم، فتُدعم ألوان
 *  Tailwind v4 (oklch) والخطوط العربية المضمّنة)؛ الصور الموقّعة تُحوَّل Base64 مسبقاً حتى لا تُحجب. */
const BLANK_PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'

export const PAGE_RENDER_TIMEOUT_MS = 45_000

/** سقف أبعاد الـcanvas على iOS (~16.7M بكسل ⇒ 4096×4096). تجاوزه يُنتج لوحة فارغة أو فشل ترميز. */
export const IOS_MAX_CANVAS_PIXELS = 16_777_216

/**
 * أفضل دقة رسم لورقة معروفة الأبعاد دون تجاوز قدرة الجهاز.
 * تُخفَّض تدريجياً بدل الوصول إلى فشل ذاكرة (كان pixelRatio=2 دائماً).
 * الأرضية 1.25 للوضوح، لكن **لا تتجاوز السقف أبداً**: تجاوز السقف يعني فشل التصدير كله.
 */
export function adaptivePixelRatio(width: number, height: number, desired = 2): number {
  const px = Math.max(1, width) * Math.max(1, height)
  if (!Number.isFinite(px) || px <= 0) return desired
  const maxRatio = Math.sqrt(IOS_MAX_CANVAS_PIXELS / px)
  const rounded = Math.floor(Math.min(desired, maxRatio) * 100) / 100
  return Math.max(Math.min(1.25, maxRatio), rounded)
}

/**
 * ══ العلة الجذرية: «الملف يُفتح مباشرة في العارض فيظهر فارغاً» (٢٠٢٦-١٢-٠٣) ══
 *
 * على iPhone كان التصدير يُنتج PDF من ١٣ صفحة بحجم 1.5MB — أي ببنية كاملة —
 * لكن بكسلاته **بيضاء**. الملف يُشارَك على واتساب ويُفتح على حاسوب آخر فيبقى
 * فارغاً، فالعلة في الملف لا في العارض.
 *
 * الميكانيزم (مؤكَّد من كود المكتبة، `html-to-image@1.11.11`):
 *
 *   `toCanvas` تبني SVG بـ`<foreignObject>` ثم ترسمه على canvas عبر صورة،
 *   وفي `util.js:createImage` يوجد هذا السطر:
 *
 *       img.decode = function () { return resolve(img); }
 *
 *   أي أن **انتظار فك ترميز الصورة مُلغى ويُحلّ فوراً**. والرسم يُنفَّذ في
 *   السطر التالي مباشرة (`context.drawImage(img, ...)`). على Chrome يحدث
 *   الرسم قبل الحل فيصادف صورة جاهزة. وعلى **WebKit/iPhone** — حيث رسم
 *   `foreignObject` غير متزامن — تُرسم الصورة **قبل** أن تُرسم محتوياتها،
 *   فيخرج canvas بأبعاد صحيحة و**بكسلات بيضاء**. ثم يُرمَّز إلى JPEG بنجاح:
 *   ملف سليم البنية، فارغ المحتوى. وهو بالضبط ما رآه المستخدم.
 *
 * الإصلاح: لا نثق بالرسم الأول — **نقيسه**. إن كان أبيض نعيد الرسم على canvas
 * خاص بنا بعد انتظار رسم حقيقي (إطاران + مهلة قصيرة). وبعد محاولتين نفشل
 * برسالة صريحة بدل تسليم ملف فارغ.
 */
async function rasterizeWithInk(
  page: HTMLElement,
  opts: () => Record<string, unknown>,
  ratio: number,
  skipFonts: boolean,
): Promise<HTMLCanvasElement> {
  const { toCanvas } = await import('html-to-image')
  const first = await toCanvas(page, opts() as never)
  if (!isBlankCanvas(first)) return first

  // الرسم الأول خرج أبيض — نعيد على canvas نملكه ونتحكّم في توقيته
  for (const wait of [120, 400]) {
    const drawn = await redrawFromSvg(page, opts() as never, ratio, skipFonts, wait)
    if (drawn && !isBlankCanvas(drawn)) return drawn
  }
  // أعِد الأول كما هو: الحارس `assertPageNotBlank` هو من يقرّر الفشل ورسالته
  return first
}

/** يبني الـSVG بنفس خيارات المكتبة ثم يرسمه على canvas مملوك لنا بعد انتظار حقيقي */
async function redrawFromSvg(
  page: HTMLElement,
  options: Record<string, unknown>,
  ratio: number,
  _skipFonts: boolean,
  waitMs: number,
): Promise<HTMLCanvasElement | null> {
  try {
    const mod = (await import('html-to-image')) as unknown as {
      toSvg?: (node: HTMLElement, o: Record<string, unknown>) => Promise<string>
    }
    if (typeof mod.toSvg !== 'function') return null
    const dataUri = await mod.toSvg(page, options)
    if (!dataUri) return null

    const img = new Image()
    const loaded = new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error('SVG_LOAD_FAILED'))
    })
    img.src = dataUri
    await withTimeout(loaded, 15_000, 'SVG_LOAD_TIMEOUT')
    // ★ هنا الفرق: ننتظر **رسم الـforeignObject فعلاً** بدل الوثوق بالتحميل
    await new Promise<void>((r) => window.setTimeout(r, waitMs))

    const w = page.offsetWidth
    const h = page.offsetHeight
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(w * ratio))
    canvas.height = Math.max(1, Math.round(h * ratio))
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas
  } catch {
    return null
  }
}

async function rasterizePage(page: HTMLElement, scale = 2): Promise<HTMLCanvasElement> {
  const inlined = await inlineImages(page)
  const opts = (pixelRatio: number, skipFonts: boolean) => ({
    width: page.offsetWidth,
    height: page.offsetHeight,
    pixelRatio,
    backgroundColor: '#ffffff',
    cacheBust: false,
    skipFonts,
    // الورقة على الشاشة موسَّطة بـ margin:auto؛ القيمة المحسوبة (بالبكسل) تُنسخ إلى النسخة
    // الملتقطة فتنزاح الورقة وتُقص — نصفّر الهوامش والظل والتحويلات في اللقطة
    style: { margin: '0', boxShadow: 'none', transform: 'none', left: '0', top: '0' },
    filter: (node: Node) =>
      !(
        node instanceof Element &&
        (node.classList.contains('no-print') || node.tagName === 'INPUT')
      ),
  })
  // الدقة الفعلية = الأقل بين المطلوبة وما تحتمله ذاكرة الجهاز لهذه الأبعاد
  const ratio = adaptivePixelRatio(page.offsetWidth, page.offsetHeight, scale)
  try {
    try {
      // لا نثق بأول رسم: نقيس البكسلات ونعيد الرسم إن خرجت بيضاء (WebKit)
      return await withTimeout(
        rasterizeWithInk(page, () => opts(ratio, false), ratio, false),
        PAGE_RENDER_TIMEOUT_MS,
        'PAGE_RENDER_TIMEOUT',
      )
    } catch {
      // محاولة ثانية أخف: بلا تضمين خطوط وبدقة أقل — تنجح حيث تعلق الأولى على الأجهزة الضعيفة
      return await withTimeout(
        rasterizeWithInk(page, () => opts(Math.min(ratio, 1.25), true), Math.min(ratio, 1.25), true),
        PAGE_RENDER_TIMEOUT_MS,
        'PAGE_RENDER_TIMEOUT',
      )
    }
  } finally {
    lastFailedImages = inlined.filter(({ img }) => img.getAttribute('src') === BLANK_PIXEL).length
    failedImagesTotal += lastFailedImages
    imagesSeenInExport += inlined.length
    inlined.forEach(({ img, src }) => img.setAttribute('src', src))
  }
}

/**
 * يعيد الصور التي **فشل** تحميلها داخل الورقة إلى شفافية بدل تركها معلّقة.
 *
 * العطل الذي يعالجه (iPhone — مؤكَّد من سجلات الإنتاج):
 *   الصورة الموقّعة تفشل في الجلب ⇒ html-to-image/dataurl.js يستبدلها بسلسلة **فارغة**
 *   ⇒ embed-image-node يعيّن `clonedNode.src = ''` ⇒ Safari **لا يُطلق load ولا error**
 *   على مصدر فارغ ⇒ الوعد لا يُحلّ ولا يُرفض ⇒ تتعلّق المهمة كاملة حتى مهلة 45 ثانية
 *   ⇒ المستخدم يرى «تعذّر رسم الورقة».
 *
 * الحل: نستبدل كل صورة تعذّر تضمينها بـ **1×1 gif شفاف** (data URL صالح دائماً)،
 * فيُرسم باقي التقرير ويظهر مكان الصورة فارغاً بدل أن يفشل التصدير كله.
 * الصور المتاحة (الأغلبية) تُضمَّن كما هي بلا أي تغيير في الجودة.
 */
/** عدد الصور التي تعذّر تضمينها في آخر ورقة — للعرض للمستخدم في رسالة دقيقة */
let lastFailedImages = 0
export const failedImagesInLastPage = (): number => lastFailedImages

/**
 * إجمالي الصور الناقصة في التصدير الأخير.
 * كانت تُعوَّض ببكسل شفاف **بصمت** فيرى المستخدم تقريراً ناقصاً بلا تفسير؛
 * الآن تُعرض له رسالة صريحة بعد التصدير (DesignExportMenu).
 */
let failedImagesTotal = 0
export const failedImagesInLastExport = (): number => failedImagesTotal

/** عدد الصور التي حاول التصدير تضمينها (مقام النسبة) — يُصفَّر مع كل تصدير */
let imagesSeenInExport = 0

/** يستبدل مصادر الصور مؤقتاً بـ Base64 ويعيد ما يلزم لاستعادتها.
 *  الصورة التي **تعذّر** جلبها تُستبدل ببكسل شفاف (مع استعادتها لاحقاً كغيرها) كي لا
 *  تعلّق المهمة على Safari — انظر شرح BLANK_PIXEL أعلاه. */
async function inlineImages(
  page: HTMLElement,
): Promise<Array<{ img: HTMLImageElement; src: string }>> {
  const imgs = Array.from(page.querySelectorAll('img')).filter(
    (i) => i.getAttribute('src') && !i.src.startsWith('data:'),
  )
  const restored: Array<{ img: HTMLImageElement; src: string }> = []
  await runWithConcurrency(imgs, INLINE_CONCURRENCY, async (img) => {
    const src = img.getAttribute('src') ?? ''
    // نمرّر العنصر الحيّ: التصدير يأخذ ما رُسم فعلاً بدل إعادة جلبه من الشبكة
    const data = await toDataUrl(src, EMBED_MAX_EDGE, img)
    if (!data) {
      // فشل (شبكة/انتهاء صلاحية الرابط/سلوك WebKit): بديل شفاف يمنع التعليق.
      restored.push({ img, src })
      img.setAttribute('src', BLANK_PIXEL)
      return
    }
    restored.push({ img, src })
    img.setAttribute('src', data)
    // `decode()` قد لا ينتهي على Safari — مهلة قصيرة ثم نكمل
    await safeDecode(img)
  })
  return restored
}

/**
 * حدّ تزامن لجلب الصور — **٣ في المرة** بدل كل صور الورقة دفعة واحدة.
 *
 * لماذا: `Promise.all` على ١٥–٣٠ صورة كبيرة كان يطلب كل الصور في اللحظة نفسها.
 * على iPhone (ذاكرة أضيق) يُقتل بعضها في المنتصف بلا خطأ ⇒ صور فارغة في الملف.
 * التزامن المحدود يُبقي الضغط منخفضاً بلا إبطاء محسوس (كل صورة صغيرة بعد التصغير).
 */
export const INLINE_CONCURRENCY = 3

async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let cursor = 0
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++
      const item = items[index]
      if (item === undefined) break
      try {
        await worker(item)
      } catch {
        /* عنصر واحد فشل — لا يُسقط بقية الصور */
      }
    }
  })
  await Promise.all(runners)
}

/** يحوّل الـcanvas إلى بايتات — بمهلة ورفض صريح (لا وعد معلّق على iOS) */
async function canvasToBytes(
  canvas: HTMLCanvasElement,
  type: 'image/png' | 'image/jpeg' = 'image/jpeg',
  quality = 0.92,
): Promise<Uint8Array> {
  const blob = await canvasToBlob(canvas, type, quality)
  return new Uint8Array(await blob.arrayBuffer())
}

/** رسالة عربية واضحة عند فشل ورقة بعينها */
function pageError(i: number, e: unknown): Error {
  if (isTimeout(e)) {
    const tag = e instanceof TimeoutError ? e.tag : ''
    return new Error(
      tag === 'CANVAS_TIMEOUT'
        ? `الورقة ${i + 1} ثقيلة على ذاكرة الهاتف — قلّل عدد الصور أو صدّر التقرير على حاسوب`
        : `الورقة ${i + 1} استغرقت وقتاً طويلاً — صغّر الصور أو أعد المحاولة`,
    )
  }
  const m = e instanceof Error ? e.message : String(e)
  if (m === 'PAGE_RENDER_TIMEOUT')
    return new Error(`الورقة ${i + 1} استغرقت وقتاً طويلاً — صغّر الصور أو أعد المحاولة`)
  // فشل الذاكرة على iPhone: Canvas بلا أبعاد صالحة
  if (/InvalidStateError|IndexSizeError|out of memory|Canvas.*(too large|memory)/i.test(m))
    return new Error(
      `الورقة ${i + 1} أكبر من قدرة ذاكرة الجهاز — قلّل عدد الصور في التصميم أو صدّر أوراقاً أقل`,
    )
  if (m === 'CANVAS_EMPTY') return new Error(`تعذّر تجهيز صورة الورقة ${i + 1} — أعد المحاولة`)
  return new Error(`تعذّر رسم الورقة ${i + 1}: ${m}`)
}

/**
 * يمنع تسليم ملف «فارغ» في الصيغ النقطية (HTML/PDF/PowerPoint).
 *
 * كان الفشل الكامل للصور يُعوَّض ببكسل شفاف **بصمت**، فيصل ملف من أوراق بيضاء
 * وإطارات عبارة — وهو ما ظهر على المستخدم على iPhone. الآن إن فشلت **كل** الصور
 * نرمي خطأً مفهوماً بدل تمرير ملف يُخدع به المستخدم.
 */
function assertNotAllImagesFailed(): void {
  if (imagesSeenInExport > 0 && failedImagesTotal >= imagesSeenInExport) {
    throw new Error('ALL_IMAGES_FAILED')
  }
}

/**
 * حارس «صور ناقصة» — يرمي إن فشلت نسبة معتبرة من الصور.
 *
 * لماذا: PDF لقطة نقطية للورقة، فالصورة التي فشل جلبها تُستبدل برمز QR بديل
 * (احتياط المعاينة). التقرير يبقى «سليماً» لكنه **ناقص إثباتاً** — وهذا أسوأ من
 * الفشل الصريح لأن المستخدم قد يعتمده رسمياً. لذلك نرفض حين يفشل 10% أو أكثر
 * (وبحدّ أدنى صورة واحدة) بدل تمرير تقرير ناقص بلا تنبيه.
 */
export const IMAGE_FAILURE_RATIO_LIMIT = 0.1
function assertImagesMostlyLoaded(): void {
  if (imagesSeenInExport === 0) return
  const failed = failedImagesTotal
  if (failed === 0) return
  if (failed / imagesSeenInExport >= IMAGE_FAILURE_RATIO_LIMIT) throw new Error('IMAGES_PARTIALLY_FAILED')
}

export const IMAGE_STATS_EXPORT = { limit: IMAGE_FAILURE_RATIO_LIMIT }

/**
 * ══ حارس «ورقة بيضاء» (٢٠٢٦-١٢-٠٣) ══
 *
 * بلاغ المستخدم على iPhone: الملف يُفتح مباشرة في العارض فيظهر **فارغاً** —
 * ثم يُشارَك على واتساب ويُفتح على جهاز آخر فيبقى فارغاً. أي أن العلة في الملف
 * نفسه لا في العارض. (PDF من ١٣ صفحة بحجم 1.5MB وأوراق بيضاء.)
 *
 * ولم يكن في المسار أي قياس يقول «هل رسمت الورقة شيئاً فعلاً؟». كل الحُرّاس
 * تقيس **الصور** فقط، فإن كانت الصفحة بلا صور — أو فشل الرسم كله — يمرّ ملف
 * أبيض كأنه نجاح. وهذا أسوأ من الفشل: المستخدم يعتمده رسمياً.
 *
 * المقياس هنا مباشر ولا يعتمد على أي فرضية عن السبب: نأخذ عيّنة من بكسلات
 * الـcanvas ونقيس التباين عن الأبيض. ورقة تقرير حقيقية (نص أسود + رأس ملوّن +
 * صور) لا يمكن أن تكون بيضاء بالكامل.
 */

/** نسبة البكسلات غير البيضاء التي نعتبر دونها الورقة «فارغة» */
export const BLANK_PAGE_PIXEL_RATIO = 0.0005

/**
 * هل الورقة المرسومة فارغة (بيضاء)؟
 *
 * نفحص شبكة عيّنات موزّعة (حتى ٦٤×٦٤ نقطة) عبر `getImageData` — رخيص جداً
 * مقارنة بالرسم نفسه، ولا يحتاج تحليل الملف الناتج. أي عيّنة «داكنة» أو
 * «ملوّنة» (تباعد عن الأبيض > ٢٤ في أي قناة) تُحتسب حبراً.
 *
 * تعيد `false` (أي «ليست فارغة») عند أي شكّ — قراءة canvas قد ترمي SecurityError
 * إن كان ملوّثاً، ولا نريد أن نمنع تصديراً سليماً بسبب حارس.
 */
export function isBlankCanvas(canvas: HTMLCanvasElement): boolean {
  const w = canvas.width
  const h = canvas.height
  // أبعاد معلومة وصفرية ⇒ فشل ذاكرة حقيقي (iPhone) ⇒ فارغة.
  // أما أبعاد غير معلومة أصلاً (كائن لا يشبه canvas) ⇒ «لا نعرف» فلا نمنع التصدير.
  if (!Number.isFinite(w) || !Number.isFinite(h)) return false
  if (w <= 0 || h <= 0) return true
  let ctx: CanvasRenderingContext2D | null = null
  try {
    ctx = canvas.getContext('2d', { willReadFrequently: true })
  } catch {
    return false
  }
  if (!ctx) return false

  const STEPS = 64
  const sx = Math.max(1, Math.floor(w / STEPS))
  const sy = Math.max(1, Math.floor(h / STEPS))
  let total = 0
  let ink = 0
  try {
    for (let y = 0; y < h; y += sy) {
      for (let x = 0; x < w; x += sx) {
        const d = ctx.getImageData(x, y, 1, 1).data
        total++
        // ٢٤ نقطة تباعد: يتجاوز ضجيج الضغط ويقبل النص الرمادي الخفيف
        if (
          Math.abs((d[0] ?? 255) - 255) > 24 ||
          Math.abs((d[1] ?? 255) - 255) > 24 ||
          Math.abs((d[2] ?? 255) - 255) > 24
        )
          ink++
      }
    }
  } catch {
    return false // canvas مسموم/غير قابل للقراءة — لا نمنع التصدير
  }
  if (total === 0) return false
  const ratio = ink / total
  lastRenderedInkRatio = ratio
  return ratio < BLANK_PAGE_PIXEL_RATIO
}

/** نسبة «الحبر» في آخر ورقة قيست — للتشخيص وللاختبارات */
let lastRenderedInkRatio = -1
export const lastInkRatio = (): number => lastRenderedInkRatio

/**
 * يرمي خطأً عربياً واضحاً بدل تسليم ملف بأوراق بيضاء.
 * يُستدعى بعد رسم كل ورقة في مساري PDF وPowerPoint.
 */
export function assertPageNotBlank(canvas: HTMLCanvasElement, index: number): void {
  if (!isBlankCanvas(canvas)) return
  throw new Error(`BLANK_PAGE:${index + 1}`)
}

/**
 * حارس نظير لمسار HTML: الملف يُبنى من HTML مُسطّح لا من canvas، فنقيس المحتوى
 * النصي/المصوّر فيه. ورقة تقرير حقيقية تحتوي نصاً على الأقل (اسم الجهة، العنوان،
 * الشهر…). خلوّها من أي نص **و** أي صورة يعني أن الالتقاط فشل.
 */
export function assertHtmlHasContent(captured: Array<{ html: string }>): void {
  const hasInk = captured.some(({ html }) => {
    // نص مرئي (نستثني الوسوم والأنماط)
    const text = html
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .trim()
    if (text.length > 8) return true
    // أو صورة مضمّنة فعلاً (لا البكسل الشفاف البديل)
    return /<img[^>]+src="data:image\/(?!gif)/i.test(html) && !html.includes('R0lGODlhAQABAIAAAAAAAP')
  })
  if (!hasInk) throw new Error('BLANK_PAGES')
}

/** إحصاء الصور في التصدير الأخير — للمقارنة ورسالة الواجهة */
export const imageStatsInLastExport = (): { seen: number; failed: number } => ({
  seen: imagesSeenInExport,
  failed: failedImagesTotal,
})

export interface ExportProgress {
  (done: number, total: number): void
}

/** الملف الناتج — يُعاد للواجهة كي تعرض «مشاركة / حفظ في الملفات» على iOS
 *  (المسار البديل عندما لا يبدأ `<a download>` على التطبيق المثبَّت). */
export interface ExportedFile {
  blob: Blob
  name: string
}

/** نقطة الدخول الوحيدة من الواجهة */
export async function exportDesign(
  format: DesignExportFormat,
  title: string,
  onProgress?: ExportProgress,
  wordData?: () => WordReportData | null,
): Promise<ExportedFile | null> {
  const name = designFileName(title, format)

  if (format === 'docx') {
    // 00202: Word يُبنى من بيانات التقرير (نصوص حقيقية قابلة للتحرير) لا من لقطات الأوراق
    const data = wordData?.()
    if (!data) throw new Error('NO_PAGES')
    const { exportDesignWord } = await import('./design-word')
    // أخطاء مصنَّفة تصل الواجهة كما هي (WordExportError) لتُترجم إلى رسالة دقيقة
    const blob = await exportDesignWord(data, onProgress)
    downloadBlob(blob, name)
    return { blob, name }
  }

  const pages = reportPages()
  if (!pages.length) throw new Error('NO_PAGES')
  // عدّاد نظيف لكل تصدير كي تكون رسالة «صور ناقصة» دقيقة لهذا التصدير وحده
  failedImagesTotal = 0
  lastFailedImages = 0
  imagesSeenInExport = 0

  if (format === 'html') {
    const captured: CapturedPage[] = []
    for (let i = 0; i < pages.length; i++) {
      await nextFrame()
      captured.push({ html: await flattenPage(pages[i] as HTMLElement) })
      onProgress?.(i + 1, pages.length)
    }
    const font = window.getComputedStyle(
      document.getElementById('design-report') ?? document.body,
    ).fontFamily
    const htmlBlob = new Blob([buildStandaloneHtml(title, captured, font)], {
      type: 'text/html;charset=utf-8',
    })
    // لا نُسلّم ملفاً صورُه كلها بدائل فارغة (ينفتح «فارغاً» على المستخدم)
    assertNotAllImagesFailed()
    assertImagesMostlyLoaded()
    // ولا ملفاً بلا أي محتوى نصي/مصور — ورقة واحدة فارغة تماماً تعني فشل التقاط
    assertHtmlHasContent(captured)
    downloadBlob(htmlBlob, name)
    return { blob: htmlBlob, name }
  }

  if (format === 'pdf') {
    const { jsPDF } = await import('jspdf')
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true })
    for (let i = 0; i < pages.length; i++) {
      await nextFrame()
      let canvas: HTMLCanvasElement
      try {
        canvas = await rasterizePage(pages[i] as HTMLElement)
      } catch (e) {
        throw pageError(i, e)
      }
      // لا نُسلّم ورقة بيضاء: نقيس البكسلات فعلاً بدل الافتراض أن الرسم نجح
      assertPageNotBlank(canvas, i)
      if (i > 0) pdf.addPage('a4', 'portrait')
      // الورقة المعروضة 190×277مم داخل A4 بهامش 10مم — نضعها في موضعها الطبيعي
      pdf.addImage(
        canvas.toDataURL('image/jpeg', 0.95),
        'JPEG',
        10,
        10,
        190,
        277,
        undefined,
        'FAST',
      )
      onProgress?.(i + 1, pages.length)
    }
    pdf.setProperties({ title, creator: 'شركة جزيرة الأكارم' })
    assertNotAllImagesFailed()
    assertImagesMostlyLoaded()
    const pdfBlob = pdf.output('blob')
    downloadBlob(pdfBlob, name)
    return { blob: pdfBlob, name }
  }

  // pptx
  const { default: JSZip } = await import('jszip')
  const slides: SlidePart[] = []
  for (let i = 0; i < pages.length; i++) {
    await nextFrame()
    let canvas: HTMLCanvasElement
    try {
      canvas = await rasterizePage(pages[i] as HTMLElement)
    } catch (e) {
      throw pageError(i, e)
    }
    assertPageNotBlank(canvas, i)
    const bytes = await canvasToBytes(canvas, 'image/jpeg', 0.92)
    const pngName = `page${i + 1}.jpg`
    const slide = pageSlide(i, pngName)
    slide.images.push({ name: pngName, bytes })
    slides.push(slide)
    onProgress?.(i + 1, pages.length)
  }
  const out = await buildPptx(slides, title, new JSZip())
  const pptxBlob = new Blob([out as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  })
  assertNotAllImagesFailed()
  assertImagesMostlyLoaded()
  downloadBlob(pptxBlob, name)
  return { blob: pptxBlob, name }
}
