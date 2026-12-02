/**
 * لوحة منبثقة (popover) تُرسم في `document.body` عبر portal.
 *
 * ═══ المشكلة التي وُجدت لحلها (مقاسة على جهاز المستخدم) ═══
 * كانت قائمة التصدير ونافذة الحفظ تُرسمان بـ`position:absolute` **داخل** صفحة
 * التقرير. وفي الصور: خيار «HTML» أسفل القائمة مقطوع، وزر «تنزيل مباشر» في نافذة
 * الحفظ مقطوع، واللوحة تمتد إلى آخر بكسل في الشاشة (y=1279/1280) بلا حافة سفلية —
 * أي أنها تُقصّ ولا تُعاد موضعتها.
 *
 * السبب مركّب من أربعة عوامل، وأي واحد منها يكفي لكسر القائمة:
 *  ١. **`transform` على سلف**: معاينة الورقة تُصغَّر بـ`transform: scale()` لتناسب
 *     الهاتف، و`transform` يجعل السلف **كتلةً حاوية** لعناصر `position:fixed`
 *     التابعة ⇒ أي `fixed` داخلها يُحسب بالنسبة للورقة المصغّرة لا للشاشة.
 *  ٢. **`overflow: clip` في `#root` و`html/body`** (قرار جلسات سابقة لمنع «المطّ»
 *     على iOS): أي عنصر يتجاوز الحاوية يُقصّ فعلياً — وهذا هو القصّ المرئي.
 *  ٣. **`backdrop-filter` على الهيدر** يفعل الشيء نفسه (سبق أن كسر نافذة «أجهزتي»).
 *  ٤. القائمة `absolute end-0 mt-1` بلا سقف ارتفاع: في الأسفل تخرج عن الشاشة.
 *
 * ═══ الحل ═══
 * portal إلى `document.body` (خارج كل حاويات القصّ والتحويل) + قياس موضع الزر
 * الفعلي ثم وضع اللوحة **فوق** الزر إن لم يكن تحته متسع، و**داخل حدود الشاشة**
 * أفقياً، مع `max-height` وتمرير داخلي. لا تفترض المساحة — قِسها.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export interface AnchoredPanelProps {
  /** العنصر الذي تُثبَّت اللوحة عليه (زر التصدير) */
  anchor: HTMLElement | null
  open: boolean
  onClose: () => void
  children: ReactNode
  /**
   * عرض اللوحة: رقم بالبكسل، أو `'anchor'` لتساوي عرض زرها (قوائم الاختيار
   * المنسدلة تحت حقل إدخال). يُقيَّد في الحالتين بعرض الشاشة ناقص الهوامش.
   */
  width?: number | 'anchor'
  /** مسافة بين الزر واللوحة */
  gap?: number
  /** هوامش آمنة من حواف الشاشة */
  margin?: number
  className?: string
  testId?: string
  role?: 'menu' | 'dialog'
  ariaLabel?: string
}

const VIEWPORT_MARGIN = 8

/**
 * طبقة اللوحة فوق كل شيء.
 *
 * ═══ العطل الذي أصلحه هذا الثابت ═══
 * كانت اللوحة تُرسم في `document.body` بـ`position:fixed` **بلا `z-index`**،
 * أي `z-index: auto` (٠ فعلياً). وقبل جولة «القصّ» كانت القائمة تُرسم داخل
 * مكوّن التصدير نفسه في سياق `z-30`، فكانت فوق محتواها. بعد نقلها إلى portal
 * صارت تنافس بهذا الصفر كل عنصر له `z-index` في الصفحة:
 *   · محرّر التصميم في بوابة الإعلام كامل الشاشة بـ`z-[80]`
 *   · الشريط الجانبي للهاتف بـ`z-[90]`
 *   · شريط التنبيهات والدرج بـ`z-[2990]`
 * النتيجة على الجهاز: زر «تصدير كملف» يُضغط فلا يظهر شيء — اللوحة تُرسم **تحت**
 * السطح الكامل. على أندرويد وآيفون معاً (المتصفح لا يختلف، الترتيب هو المختلف
 * حسب غلاف الصفحة).
 *
 * 3000 قيمة أعلى من أقصى قيمة في المنظومة (`z-[2990]` لطبقة الإغلاق في شريط
 * التنبيهات وقائمة المستخدم) وأقل من طبقات تُفتح **فوق** كل شيء عمداً.
 */
const PANEL_Z_INDEX = 3000

export function AnchoredPanel({
  anchor,
  open,
  onClose,
  children,
  width = 288,
  gap = 6,
  margin = VIEWPORT_MARGIN,
  className = '',
  testId,
  role = 'menu',
  ariaLabel,
}: AnchoredPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number; maxHeight: number; width: number } | null>(null)

  /**
   * القياس في `useLayoutEffect` لا `useEffect`: يجب أن يحدث **قبل** الرسم الأول
   * كي لا يرى المستخدم اللوحة في موضع خاطئ لثمّ «تقفز». ونعيد القياس عند أي
   * تغيير في المقاس أو التمرير (لوحة المفاتيح على iOS تُغيّر الارتفاع المرئي).
   */
  useLayoutEffect(() => {
    if (!open || !anchor) return
    const place = (): void => {
      const rect = anchor.getBoundingClientRect()
      const vw = window.innerWidth
      const vh = window.innerHeight
      const wantedW = width === 'anchor' ? rect.width : width
      const panelW = Math.min(wantedW, vw - margin * 2)

      // أفقي: نُحاذي حافة الزر اليمنى (RTL) ثم نُقيّد داخل الشاشة
      const preferredLeft = rect.right - panelW
      const left = Math.max(margin, Math.min(preferredLeft, vw - panelW - margin))

      // رأسي: أسفل الزر إن توفّر متسع، وإلا **فوقه** مع تقييد الطرف السفلي بالزر
      const below = vh - rect.bottom - gap - margin
      const above = rect.top - gap - margin
      // الارتفاع المطلوب: ارتفاع المحتوى الفعلي، بسقف 420px وأرضية 120px
      // (بدون الأرضية: محتوى بطول 0 — كما في بيئة الاختبار — يجعل «أسفل» يبدو
      // متاحاً دائماً فتُدفع اللوحة خارج الشاشة).
      const wanted = Math.max(120, Math.min(panelRef.current?.scrollHeight || 240, 420))
      let top: number
      let maxHeight: number
      if (below >= Math.min(wanted, 240)) {
        top = rect.bottom + gap
        maxHeight = Math.max(96, Math.min(below, wanted))
      } else if (above > below) {
        // فوق الزر: الطرف السفلي لا يتجاوز أعلى الزر، والسقف لا يتعدّى أعلى الشاشة.
        // (بدون هذا القيد يمتد الطرف السفلي فوق الزر فيغطيه — أثبته الاختبار.)
        const bottomEdge = rect.top - gap
        maxHeight = Math.max(96, Math.min(above, wanted))
        top = Math.max(margin, bottomEdge - maxHeight)
        maxHeight = Math.max(96, bottomEdge - top)
      } else {
        // لا متسع فوق ولا تحت: نلتصق بالأسفل ونتيح التمرير داخلياً
        top = rect.bottom + gap
        maxHeight = Math.max(96, below)
      }
      const next = { top, left, maxHeight, width: panelW }
      setPos((prev) =>
        prev && prev.top === next.top && prev.left === next.left && prev.maxHeight === next.maxHeight && prev.width === next.width
          ? prev
          : next,
      )
    }

    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    // محتوى اللوحة يتغيّر بين الحالات (قائمة الصيغ ← لوحة الحفظ ← رسالة نقص الصور)
    // فالسقف المحسوب مرة واحدة يصير خاطئاً. ResizeObserver يعيد القياس عند كل تغيّر.
    let ro: ResizeObserver | undefined
    if (typeof ResizeObserver !== 'undefined' && panelRef.current) {
      ro = new ResizeObserver(() => place())
      ro.observe(panelRef.current)
    }
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
      ro?.disconnect()
    }
  }, [open, anchor, width, gap, margin])

  // إغلاق بالنقر خارجاً أو Escape
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent | TouchEvent): void => {
      const t = e.target as Node
      if (panelRef.current?.contains(t)) return
      if (anchor?.contains(t)) return
      onClose()
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('touchstart', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('touchstart', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, anchor, onClose])

  if (!open || typeof document === 'undefined') return null

  return createPortal(
    <div
      ref={panelRef}
      data-testid={testId}
      role={role}
      aria-label={ariaLabel}
      style={
        pos
          ? { position: 'fixed', zIndex: PANEL_Z_INDEX, top: pos.top, left: pos.left, width: pos.width, maxHeight: pos.maxHeight }
          : // قبل القياس: مخفية بصرياً بلا قفزة تخطيط
            { position: 'fixed', zIndex: PANEL_Z_INDEX, top: 0, left: 0, width: width === 'anchor' ? undefined : width, visibility: 'hidden' }
      }
      className={`overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white shadow-2xl ${className}`}
    >
      {children}
    </div>,
    document.body,
  )
}
