/**
 * ════════════════════════════════════════════════════════════════════
 *  حارس إيماءة الرجوع بالسحب على iOS (شكوى: «تحريك الشاشة يميناً يخرج من التسجيل»)
 * ════════════════════════════════════════════════════════════════════
 *
 * ما يراه المستخدم على iPhone:
 *   يفتح التطبيق المثبَّت ⇒ شاشة الدخول ⇒ يسحب الشاشة نحو اليمين ⇒ **الشاشة نفسها
 *   تنزلق وتخرج** (وليس التنقل داخل التطبيق). يبدو التطبيق غير ثابت وغير احترافي.
 *
 * السبب: إيماءة «الرجوع بالسحب من الحافة» في WebKit. عندما لا يوجد مدخل سابق في
 * التاريخ (الحالة الأولى بعد فتح التطبيق) لا يتجاهل WebKit السحب — بل يحرّك الصفحة
 * كاملة (تفاعل انتقالي) ويُخرج المستخدم. **لا توجد خاصية CSS تُلغي هذه الإيماءة**؛
 * `overscroll-behavior` لا يؤثر فيها إطلاقاً.
 *
 * طريقة الإيقاف القياسية: إبقاء مدخل تاريخ إضافي «فخّ» خلف المدخل الحالي، فيستهلك
 * السحبُ ذلك المدخل بدل الخروج، ثم نُعيد تسليح الفخ.
 *
 * ── لماذا هذا التصميم آمن ولا يمنع الرجوع الحقيقي؟ ──
 * الفخ يُسلَّح **فقط** عندما لا يوجد في التطبيق ما يُرجَع إليه:
 *   · التطبيق مثبَّت (standalone) — في الوضع العادي بالسفاري الرجوع سلوك متصفح طبيعي.
 *   · وعلى iOS/iPadOS فقط.
 *   · و`history.state.idx === 0` — أي أن المستخدم على أول مدخل في تاريخ React Router.
 *     بمجرد أن يتنقّل داخل التطبيق يصير idx > 0 ولا نتدخّل إطلاقاً، فيبقى الرجوع
 *     بين الصفحات يعمل كما هو. وعند رجوعه إلى idx 0 يُعاد التسليح لأن لا شيء خلفه.
 *
 * ملاحظة: السحب من الحافة **لا** يُلغى بل يُستهلك — أي أن الشاشة لا تنزلق ولا تخرج،
 * ويبقى التطبيق ثابتاً. هذا هو السلوك المتوقَّع من تطبيق أصيل.
 */

interface GuardedHistoryState {
  idx?: number
  [key: string]: unknown
}

const SENTINEL_KEY = 'akaramSwipeGuard'

/** يعمل التطبيق مثبَّتاً على الشاشة الرئيسية؟ */
export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false
  const nav = navigator as Navigator & { standalone?: boolean }
  if (nav.standalone === true) return true
  return typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches
}

/** جهاز يعمل بـ WebKit/iOS (حيث توجد الإيماءة)؟ */
export function isIOSWebKit(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent
  if (/iP(hone|ad|od)/.test(ua)) return true
  // iPadOS 13+ يقدّم نفسه كـ Macintosh — نفصلها بلمس متعدد
  return /Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1
}

/** هل يجب تسليح الفخ الآن؟ (منطق نقي — مُختبَر) */
export function shouldArmSwipeGuard(opts: {
  standalone: boolean
  ios: boolean
  stateIdx: number | undefined
}): boolean {
  if (!opts.standalone || !opts.ios) return false
  // idx غائب يعني أن React Router لم يكتب حالته بعد — نعتبره المدخل الأول.
  // نُسلّح فقط عند **الصفر بالضبط**: أي قيمة أخرى (موجبة أو شاذة) تعني أن خلفنا
  // مدخلاً في التاريخ، فالرجوع سلوك مشروع ولا نتّدخل فيه.
  return (opts.stateIdx ?? 0) === 0
}

const readIdx = (): number | undefined => {
  const state = window.history.state as GuardedHistoryState | null
  return typeof state?.idx === 'number' ? state.idx : undefined
}

/**
 * يُسلّح حارس الإيماءة مرة واحدة لكل تحميل صفحة.
 * يعيد دالة تنظيف (للاستخدام في الاختبارات) — لا حاجة لها في التطبيق.
 */
/* حالة التثبيت على مستوى الوحدة — **ضرورية لـReact StrictMode**:
 * في التطوير يُركَّب الأثر مرتين (mount → unmount → mount)، فلو كان التسليح محلياً
 * لكل استدعاء لدفعنا مدخلَي فخّ متتاليين ⇒ سحبتان قبل أي خروج (سلوك غير متوقع).
 * هنا: التثبيت مرة واحدة، والتنظيف يعمل فقط إن لم يبق مستهلك. */
let installed = false
let dispose: (() => void) | null = null

export function installIOSSwipeGuard(): () => void {
  if (installed) return () => undefined
  if (typeof window === 'undefined' || typeof window.history === 'undefined') return () => undefined
  if (!isIOSWebKit() || !isStandalonePwa()) return () => undefined

  installed = true
  let armed = false

  const arm = (): void => {
    if (!shouldArmSwipeGuard({ standalone: true, ios: true, stateIdx: readIdx() })) {
      armed = false
      return
    }
    const current = (window.history.state ?? {}) as GuardedHistoryState
    // المدخل يحمل نفس idx كي لا يتغيّر حساب React Router للفهرس
    window.history.pushState({ ...current, [SENTINEL_KEY]: true }, '')
    armed = true
  }

  const onPopState = (): void => {
    if (!armed) return
    const state = (window.history.state ?? {}) as GuardedHistoryState
    const wasSentinel = state[SENTINEL_KEY] === true
    // خرجنا من الفخ (السحب استهلكه) ⇒ نُعيد التسليح فوراً كي لا يخرج السحب التالي
    if (!wasSentinel) arm()
  }

  arm()
  window.addEventListener('popstate', onPopState)
  dispose = () => {
    window.removeEventListener('popstate', onPopState)
    armed = false
  }
  return () => {
    // لا نُطفئ التثبيت عند unmount (StrictMode) — يبقى الحارس فعّالاً لبقية الجلسة
  }
}

/** للاختبارات: إعادة الحالة إلى ما كانت عليه */
export function __resetSwipeGuardForTests(): void {
  dispose?.()
  dispose = null
  installed = false
}
