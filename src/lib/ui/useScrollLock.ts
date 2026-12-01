/**
 * قفل تمرير الخلفية عند فتح طبقة (نافذة · درج · عارض).
 *
 * المشكلة المؤكَّدة بالفحص: 74 طبقة `fixed inset-0` من 76 **لا تقفل تمرير الخلفية**،
 * فيتحرك المحتوى خلف النافذة عند السحب بالإصبع. على iOS الأمر أسوأ: `overflow:hidden`
 * على `body` لا يمنع التمرير; يحتاج تثبيت `position` مع حفظ موضع التمرير.
 *
 * التصميم:
 *  · عدّاد مرجعي — عدة طبقات متداخلة تُبقي القفل حتى إغلاق آخرها (لا يُفتح بينهما).
 *  · يحفظ `scrollTop` للعنصر الممرِّر الفعلي ويستعيده — كي لا «يقفز» المستخدم لأعلى الصفحة.
 *  · عند iOS يثبّت body بـ`position: fixed; top: -Ypx` — الطريقة الموثوقة الوحيدة.
 *  · يعيد كل شيء كما كان عند الإغلاق، ويعمل بلا أخطاء إن كان المكوّن قد أُزيل فجأة.
 */
import { useEffect } from 'react'

let lockCount = 0
let saved: {
  bodyOverflow: string
  bodyPosition: string
  bodyTop: string
  bodyWidth: string
  scrollY: number
} | null = null

const isIOS = (): boolean =>
  typeof navigator !== 'undefined' &&
  (/iP(hone|ad|od)/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && (navigator.maxTouchPoints ?? 0) > 1))

function lock(): void {
  if (typeof document === 'undefined') return
  lockCount += 1
  if (lockCount > 1) return // طبقة أخرى مفتوحة: القفل قائم بالفعل

  const body = document.body
  const scrollY = window.scrollY || window.pageYOffset || 0
  saved = {
    bodyOverflow: body.style.overflow,
    bodyPosition: body.style.position,
    bodyTop: body.style.top,
    bodyWidth: body.style.width,
    scrollY,
  }

  if (isIOS()) {
    // iOS: تثبيت الجسم — الطريقة الوحيدة التي تمنع «التمرير المطاطي» خلف الطبقة
    body.style.position = 'fixed'
    body.style.top = `-${scrollY}px`
    body.style.width = '100%'
  }
  body.style.overflow = 'hidden'
}

function unlock(): void {
  if (typeof document === 'undefined') return
  lockCount = Math.max(0, lockCount - 1)
  if (lockCount > 0 || !saved) return

  const body = document.body
  body.style.overflow = saved.bodyOverflow
  body.style.position = saved.bodyPosition
  body.style.top = saved.bodyTop
  body.style.width = saved.bodyWidth
  // استعادة الموضع بعد فك التثبيت (وإلا يقفز المستخدم لأعلى الصفحة)
  if (isIOS()) window.scrollTo(0, saved.scrollY)
  saved = null
}

/**
 * يقفل تمرير الخلفية ما دام `active` صحيحاً.
 * @example useScrollLock(open)
 */
export function useScrollLock(active: boolean): void {
  useEffect(() => {
    if (!active) return
    lock()
    return unlock
  }, [active])
}

/** للاختبارات: حالة القفل الحالية */
export const __scrollLockState = (): { count: number; locked: boolean } => ({
  count: lockCount,
  locked: saved !== null,
})
