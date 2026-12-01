/**
 * تنزيل الملفات — **نقطة واحدة** لكل تصدير في المنظومة (Excel · PDF · Word · CSV · ZIP).
 *
 * لماذا وُجد هذا الملف:
 * كان كل تصدير يبني رابطه بنفسه، والنمط السائد كان:
 *
 *   const a = document.createElement('a')
 *   a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url)
 *
 * وهذا يفشل على iPhone/iPad (WebKit) لثلاثة أسباب مجتمعة:
 *
 *  ① **الإبطال الفوري**: WebKit يبدأ التنزيل **لا تزامنياً**؛ إبطال الرابط في نفس المهمة
 *     يُبطل الـblob قبل أن يقرأه المتصفح ⇒ لا يُنزَّل شيء ولا تظهر أي رسالة خطأ.
 *  ② **العنصر غير موصول بالـDOM**: WebKit لا ينزّل <a> غير موجود في الشجرة.
 *  ③ **مهلة الإيماءة**: أي `await` قبل النقر قد يُفقد تفعيل المستخدم (user activation)
 *     فيتجاهل Safari النقر صامتاً.
 *
 * الحل هنا: توصيل العنصر بـ<body>، النقر، إزالته فوراً، وتأخير الإبطال (60 ثانية)
 * بدل إبطاله في نفس اللحظة. والاحتفاظ بالروابط حتى `pagehide` كي لا يُبطل رابط
 * تنزيل بدأ للتوّ.
 *
 * ملاحظة تصميمية: لا نستخدم `navigator.share` تلقائياً لأن بناء المصنف يسبقه `await`
 * طويل (exceljs/jsPDF) فيفقد تفعيل المستخدم ويُرفض النداء — والتجربة أثبتت أن
 * مسار التنزيل المباشر أدق وأهدأ للمستخدم.
 */

/** المدة قبل إبطال رابط الـblob — طويلة عمداً كي يبدأ WebKit التنزيل بلا تسابق. */
export const REVOKE_DELAY_MS = 60_000

const liveUrls = new Set<string>()
let pageHideBound = false

/** يُبطل كل الروابط الحيّة (يُستدعى عند مغادرة الصفحة أو في الاختبارات) */
export function releaseAllObjectUrls(): void {
  for (const url of liveUrls) {
    try {
      URL.revokeObjectURL(url)
    } catch {
      /* رابط أُبطل سابقاً — لا شيء */
    }
  }
  liveUrls.clear()
}

function bindPageHide(): void {
  if (pageHideBound || typeof window === 'undefined') return
  pageHideBound = true
  window.addEventListener('pagehide', releaseAllObjectUrls, { once: false })
}

/** هل يمكن التنزيل في هذه البيئة؟ (jsdom/SSR لا تدعمه) */
export function canDownload(): boolean {
  return typeof document !== 'undefined' && typeof URL?.createObjectURL === 'function'
}

/**
 * ينزّل blob باسم ملف محدّد.
 * يعيد `true` إن بدأ التنزيل، و`false` إن كانت البيئة لا تدعمه (اختبارات/SSR).
 */
export function saveBlob(blob: Blob, fileName: string): boolean {
  if (!canDownload()) return false
  bindPageHide()

  const url = URL.createObjectURL(blob)
  liveUrls.add(url)

  // الإبطال مؤجّل — لا نُبطله هنا إطلاقاً كي لا نسبق WebKit
  const timer =
    typeof window === 'undefined'
      ? null
      : window.setTimeout(() => {
          try {
            URL.revokeObjectURL(url)
          } catch {
            /* أُبطل سابقاً */
          }
          liveUrls.delete(url)
        }, REVOKE_DELAY_MS)

  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.rel = 'noopener'
  // بلا target: WebKit يحاول *تحميل* الـblob في نافذة جديدة عند target=_blank
  // فيُظهر شاشة «WebKitBlobResource error» بدل التنزيل.
  if (a.style) a.style.display = 'none'

  document.body.appendChild(a)
  try {
    a.click()
  } finally {
    // الإزالة **بعد** النقر في نفس المهمة — الإزالة قبل النقر تُلغي التنزيل
    if (typeof a.remove === 'function') a.remove()
  }

  // في بيئات الاختبار قد لا يوجد مؤقّت حقيقي — نُبقيه بلا أثر
  void timer
  return true
}

/** ينزّل نصاً (CSV/JSON/HTML) بترميز UTF-8 مع BOM اختيارياً لبرامج الجداول العربية */
export function saveText(text: string, fileName: string, mime: string, bom = false): boolean {
  const body = bom ? `\uFEFF${text}` : text
  return saveBlob(new Blob([body], { type: mime }), fileName)
}
