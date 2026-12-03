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
 *
 * ── المسار البديل (00551) ──
 * في بعض حالات iOS — خصوصاً التطبيق المثبَّت على الشاشة الرئيسية — لا يبدأ التنزيل
 * إطلاقاً بلا أي خطأ. لذلك صار هناك `saveBlobWithFallback`: يحاول التنزيل أولاً،
 * وإن كان النداء من داخل إيماءة مستخدم حقيقية (أي أن `navigator.share` مقبول) يعرض
 * «ورقة المشاركة» كخيار ثانٍ صريح («حفظ في الملفات» / «إرسال إلى…»).
 * **لا يُستدعى تلقائياً** كي لا تنبثق ورقة مشاركة فوق كل تصدير ناجح.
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

/* ═════════════════════════ ═══ مسار المشاركة البديل ═══ ═════════════════════ */

/**
 * ملف قابل للمشاركة عبر `navigator.share`.
 * `canShare` يقبل الملفات فقط على HTTPS وفي مستعرضات حديثة؛ على jsdom غير موجود.
 */
export function canShareFiles(file: File): boolean {
  if (typeof navigator === 'undefined') return false
  const nav = navigator as Navigator & {
    canShare?: (data?: ShareData) => boolean
    share?: (data?: ShareData) => Promise<void>
  }
  if (typeof nav.share !== 'function') return false
  if (typeof nav.canShare === 'function') {
    try {
      return nav.canShare({ files: [file] })
    } catch {
      return false
    }
  }
  return true
}

/**
 * هل نعمل كتطبيق مثبَّت على الشاشة الرئيسية؟
 * في هذا الوضع لا يوجد «عارض ملفات» ولا شريط تنزيلات، فتنزيل يتيم بلا مالك.
 * لهذا على iOS نوجّه المستخدم إلى ورقة المشاركة (حفظ في الملفات) بدل التنزيل.
 */
export function isStandaloneApp(): boolean {
  if (typeof window === 'undefined') return false
  const nav = window.navigator as Navigator & { standalone?: boolean }
  return nav.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true
}

/** هل التنزيل المباشر غير موثوق على هذه البيئة؟ (iOS أو تطبيق مثبَّت) */
export function needsSharePath(): boolean {
  return isIOSDevice() || isStandaloneApp()
}

/** هل يبدو الجهاز iOS/iPadOS؟ (حيث يفشل <a download> أحياناً بصمت) */
export function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent
  if (/iP(hone|ad|od)/.test(ua)) return true
  return /Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1
}

/**
 * يعرض «ورقة المشاركة» لملف — مخرج مضمون على iOS («حفظ في الملفات»).
 * يعيد true إن أُكملت المشاركة، وfalse إن أُلغيت السلة أو كانت غير مدعومة.
 *
 * تحذير: يجب أن يُستدعى **من داخل إيماءة المستخدم مباشرة** — أي قبل أي `await` طويل.
 *
 * ══ علة «الملف لا يظهر في تطبيق الملفات» (٢٠٢٦-١٢-٠٣) ══
 * كان النداء: `share({ files: [file], title, text: title })`.
 * و**WebKit على iOS يقبل مشاركة الملفات وحدها**: أي محاولة لمشاركة ملف مع
 * title/text/url تُسقط الملف بصمت وتعرض نصاً فقط (سلوك موثَّق منذ Safari 15
 * ولم يُصلَح). فتفتح ورقة المشاركة، يضغط المستخدم «حفظ في الملفات»، فيُحفظ
 * **النص** لا الملف — أو لا يُحفظ شيء إطلاقاً. ومع ذلك لا يظهر أي خطأ.
 *
 * الإصلاح: على iOS نُشارك `{ files }` **وحدها**. على أندرويد/الحاسوب يبقى
 * العنوان مرافقاً (يفيد كموضوع بريد) بلا `text` المكرّر.
 */
export async function shareFile(file: File, title?: string): Promise<boolean> {
  if (!canShareFiles(file)) return false
  const nav = navigator as Navigator & { share?: (data?: ShareData) => Promise<void> }

  /** iOS يرفض خلط الملفات بأي بيانات أخرى — الملفات وحدها */
  const data: ShareData = isIOSDevice() || !title ? { files: [file] } : { files: [file], title }

  // نتحقّق من الحمولة النهائية نفسها: canShare على `{files}` قد تنجح بينما
  // `{files,title}` تُرفض، فيُسقط WebKit الملف بلا استثناء.
  if (typeof nav.canShare === 'function') {
    try {
      if (!nav.canShare(data)) {
        // جرّب الصيغة المضمونة قبل الاستسلام
        if (!nav.canShare({ files: [file] })) return false
        return await doShare(nav, { files: [file] })
      }
    } catch {
      return false
    }
  }
  return await doShare(nav, data)
}

/** نداء المشاركة نفسه — التمييز هنا كي لا يتكرّر فحص الإلغاء */
async function doShare(nav: Navigator & { share?: (data?: ShareData) => Promise<void> }, data: ShareData): Promise<boolean> {
  try {
    await nav.share?.(data)
    return true
  } catch (e) {
    // AbortError = المستخدم أغلق الورقة — ليس فشلاً يحتاج رسالة
    return !(e instanceof DOMException && e.name === 'AbortError')
  }
}

/**
 * ينزّل الملف، وإن كان الجهاز iOS وفشل البدء (أو تعذّر تماماً) يتيح المشاركة كبديل.
 *
 * لا يفرض ورقة المشاركة على أحد: يعيد `downloaded` كي تقرّر الواجهة هل تعرض
 * زر «مشاركة/حفظ في الملفات» — انظر DesignExportMenu.
 */
export function saveBlobWithFallback(
  blob: Blob,
  fileName: string,
): { downloaded: boolean; canShare: boolean; file: File } {
  const file = typeof File === 'function' ? new File([blob], fileName, { type: blob.type }) : null
  const downloaded = saveBlob(blob, fileName)
  const canShare = file ? canShareFiles(file) : false
  return {
    downloaded,
    canShare,
    file: file ?? new File([blob], fileName, { type: blob.type }),
  }
}
