/**
 * ════════════════════════════════════════════════════════════════════
 *  withTimeout — حارس زمني لكل وعد قد لا ينتهي أبداً
 * ════════════════════════════════════════════════════════════════════
 *
 * لماذا وُجد:
 * بعض واجهات المتصفح **لا تُنفّذ الوعد ولا ترفضه** في حالات فشل حقيقية، وأخطرها على
 * iPhone/iPad (WebKit):
 *
 *  · `canvas.toBlob(cb)` — عند ضغط الذاكرة أو عند حساب أبعاد أكبر من الحد الأقصى
 *    **لا يُستدعى `cb` إطلاقاً** (لا `null` ولا استثناء) ⇒ وعد معلّق للأبد.
 *  · `createImageBitmap(blob)` — صورة كبيرة/HEIC قد تفشل بلا رفض.
 *  · `FileReader.readAsDataURL` — ملف كبير أو ذاكرة منخفضة ⇒ لا `onload` ولا `onerror`.
 *  · `img.decode()` — على Safari قد لا ينتهي وعد فك الترميز لصورة معطوبة.
 *
 * النتيجة على الجهاز كانت: التصدير «يعلّق» ثم تظهر رسالة مهلة عامة بعد 45 ثانية،
 * أو يتجمّد رفع الصور بلا نهاية.
 *
 * الحل: تغليف كل وعد من هذه الفئة بمهلة صريحة تُرفض عندها برسالة معروفة، فيتحوّل
 * «تعليق أبدي» إلى فشل سريع قابل للتعامل (نتجاوز الصورة، أو نُظهر رسالة دقيقة).
 *
 * ملاحظات تصميمية:
 *  · لا نُلغي العملية الأصلية (المتصفح لا يوفّر ذلك) — نتوقف عن الانتظار فقط.
 *  · `onTimeout` يُستدعى عند انتهاء المهلة كي يُحرّر المستدعي موارد جزئية.
 *  · المؤقّت يُلغى دائماً عند أول نتيجة (نجاح أو رفض) — لا تسريب مؤقّتات.
 *  · يعمل في jsdom/SSR بلا `window` (يستخدم `setTimeout` العام).
 */

export class TimeoutError extends Error {
  readonly tag: string
  readonly ms: number
  constructor(tag: string, ms: number, message?: string) {
    super(message ?? tag)
    this.name = 'TimeoutError'
    this.tag = tag
    this.ms = ms
  }
}

export interface WithTimeoutOptions {
  /** وسم الخطأ — يُقرأ لاحقاً لتمييز السبب (افتراضياً 'TIMEOUT') */
  tag?: string
  /** رسالة عربية للمستخدم (اختيارية) — تُستخدم كرسالة الخطأ */
  message?: string
  /** يُستدعى مرة واحدة عند انتهاء المهلة قبل الرفض (تحرير موارد/إلغاء) */
  onTimeout?: () => void
}

/** هل الخطأ ناتج عن مهلة هذا الحارس؟ */
export const isTimeout = (e: unknown): boolean => e instanceof TimeoutError

/**
 * يُغلّف وعلاً بمهلة قصوى.
 * @param promise الوعد الأصلي (يُستدعى فوراً)
 * @param ms المهلة بالمللي ثانية
 * @param tagOrOptions وسم أو خيارات
 */
export function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  tagOrOptions: string | WithTimeoutOptions = 'TIMEOUT',
): Promise<T> {
  const opts: WithTimeoutOptions =
    typeof tagOrOptions === 'string' ? { tag: tagOrOptions } : tagOrOptions

  return new Promise<T>((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      try {
        opts.onTimeout?.()
      } catch {
        /* تحرير الموارد لا يُفشل الخطأ نفسه */
      }
      reject(new TimeoutError(opts.tag ?? 'TIMEOUT', ms, opts.message))
    }, ms)

    promise.then(
      (value) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

/**
 * يغلّف **تنفيذ** دالة تُرجع وعلاً بمهلة — للاستخدام مع دوال المتصفح التي قد
 * تتوقف عن الاستجابة كلياً (لا وعد يُحلّ ولا يُرفض) والحالات التي نريد فيها
 * تحرير مورد بعد المهلة.
 */
export function withTimeoutCall<T>(
  run: () => Promise<T>,
  ms: number,
  tagOrOptions: string | WithTimeoutOptions = 'TIMEOUT',
): Promise<T> {
  return withTimeout(run(), ms, tagOrOptions)
}

/** مهلة `canvas.toBlob` — الترميز على الهواتف ثقيل لكن لا يجوز أن يتجاوز هذا */
export const CANVAS_TO_BLOB_TIMEOUT_MS = 30_000
/** مهلة `createImageBitmap` — فك ترميز صورة كبيرة */
export const IMAGE_BITMAP_TIMEOUT_MS = 20_000
/** مهلة `FileReader` — تحويل blob إلى Base64 */
export const FILE_READER_TIMEOUT_MS = 20_000
/** مهلة `img.decode()` — لا يجوز أن يمنع الصورة الواحدة التصدير */
export const IMAGE_DECODE_TIMEOUT_MS = 8_000

/**
 * `canvas.toBlob` بمهلة + رفض صريح عند `null`.
 * يُعيد Blob مضموناً أو يرفض برسالة مفهومة — لا وعد معلّق إطلاقاً.
 */
export function canvasToBlob(
  canvas: HTMLCanvasElement,
  type = 'image/jpeg',
  quality = 0.92,
  ms = CANVAS_TO_BLOB_TIMEOUT_MS,
): Promise<Blob> {
  return withTimeout(
    new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, type, quality)
    }),
    ms,
    {
      tag: 'CANVAS_TIMEOUT',
      message: 'انتهت مهلة تجهيز الصورة على هذا الجهاز — صغّر التقرير أو أعد المحاولة',
    },
  ).then((blob) => {
    if (!blob) throw new Error('CANVAS_EMPTY')
    return blob
  })
}

/** `img.decode()` بمهلة — الفشل لا يُفشل الرسم، لكنه لا يُعلّق أبداً */
export function safeDecode(img: HTMLImageElement, ms = IMAGE_DECODE_TIMEOUT_MS): Promise<void> {
  let job: Promise<void>
  try {
    job = img.decode()
  } catch {
    return Promise.resolve()
  }
  return withTimeout(job, ms, 'IMAGE_DECODE_TIMEOUT').catch(() => undefined)
}

/** `FileReader.readAsDataURL` بمهلة + `onabort` — يعيد null عند الفشل بدل التعليق */
export function readBlobAsDataUrl(blob: Blob, ms = FILE_READER_TIMEOUT_MS): Promise<string | null> {
  const job = new Promise<string | null>((resolve) => {
    const fr = new FileReader()
    fr.onload = () => resolve(typeof fr.result === 'string' ? fr.result : null)
    fr.onerror = () => resolve(null)
    fr.onabort = () => resolve(null)
    try {
      fr.readAsDataURL(blob)
    } catch {
      resolve(null)
    }
  })
  return withTimeout(job, ms, 'FILE_READER_TIMEOUT').catch(() => null)
}

/** `createImageBitmap` بمهلة — يعيد null بدل التعليق عند فشل فك الترميز */
export function createImageBitmapSafe(
  source: Blob | ImageBitmapSource,
  options?: ImageBitmapOptions,
  ms = IMAGE_BITMAP_TIMEOUT_MS,
): Promise<ImageBitmap | null> {
  if (typeof createImageBitmap !== 'function') return Promise.resolve(null)
  return withTimeout(
    (options
      ? createImageBitmap(source as Blob, options)
      : createImageBitmap(source as Blob)) as Promise<ImageBitmap | null>,
    ms,
    'IMAGE_BITMAP_TIMEOUT',
  ).catch(() => null)
}
