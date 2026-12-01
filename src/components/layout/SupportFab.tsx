/**
 * الجولة ٥ — زر «الدعم الفني» العائم: يظهر في كل البوابات ويغلق/يفتح نافذة الطلب.
 * لا يستدعي أي hook قبل فتح النافذة (كي يبقى إطار التطبيق مستقلاً عن مزوّد الاستعلامات).
 *
 * الجولة السادسة (شكوى من صورة المستخدم): الزر كان **يغطي شريط التنقل السفلي** —
 * كان `bottom-[calc(4.9rem+env(...))]` أي 78px، بينما الشريط السفلي ارتفاعه 56px + المنطقة
 * الآمنة ⇒ الزر ينزل فوق آخر صفّين من الشريط ويغطي زرّي «قاعدة البيانات» و«فروع الشركة».
 * و`end-4` كان يضعه **على** عمود التنقل الرابع (RTL) لا بجانبه.
 *
 * الإصلاح:
 *  · الارتفاع = 56px (الشريط) + مسافة + المنطقة الآمنة ⇒ لا تداخل إطلاقاً.
 *  · يبقى في حافة الشاشة (end-3) حيث لا يوجد عمود تنقل تحته محتواه المهم.
 *  · **يختفي أثناء التمرير للأسفل** ويعود عند التوقف — فلا يحجب بطاقات لوحة المعلومات
 *    في شاشة صغيرة (كان يقف فوق خلية «الفروع النشطة»).
 */
import { useEffect, useRef, useState } from 'react'
import { LifeBuoy } from 'lucide-react'
import { SupportDialog } from '@features/support/SupportDialog'

/** ارتفاع شريط التنقل السفلي (min-h-14 = 56px) + فجوة 8px */
export const FAB_BOTTOM_CSS = 'calc(4rem + 0.5rem + env(safe-area-inset-bottom))'

export function SupportFab({ portal }: { portal: string }) {
  const [open, setOpen] = useState(false)
  // مخفي أثناء التمرير للأسفل (يظهر عند التوقف أو التمرير للأعلى)
  const [hidden, setHidden] = useState(false)
  const lastY = useRef(0)
  const timer = useRef<number | null>(null)

  useEffect(() => {
    lastY.current = window.scrollY || 0
    const main = document.getElementById('app-main-content')

    const onScroll = (e: Event): void => {
      const target = e.target as HTMLElement | Window
      const y =
        target instanceof Window ? window.scrollY : (target as HTMLElement).scrollTop
      const down = y > lastY.current + 8
      const up = y < lastY.current - 8
      lastY.current = y
      if (down) setHidden(true)
      else if (up) setHidden(false)
      // يظهر تلقائياً بعد توقف التمرير — لا يبقى مخفياً للأبد
      if (timer.current) window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setHidden(false), 900)
    }

    // main هو الممرِّر الفعلي داخل البوابات (وليس window)
    main?.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      main?.removeEventListener('scroll', onScroll)
      window.removeEventListener('scroll', onScroll)
      if (timer.current) window.clearTimeout(timer.current)
    }
  }, [])

  return (
    <>
      <button
        type="button"
        data-testid="support-fab"
        onClick={() => setOpen(true)}
        aria-label="الدعم الفني"
        style={{ bottom: FAB_BOTTOM_CSS }}
        className={`fixed end-3 z-40 flex h-11 items-center gap-1.5 rounded-full bg-slate-900/95 px-3.5 text-[11px] font-black text-white shadow-lg shadow-slate-900/20 transition-all hover:bg-slate-800 lg:bottom-5 ${
          hidden ? 'pointer-events-none translate-y-24 opacity-0' : 'translate-y-0 opacity-100'
        }`}
      >
        <LifeBuoy size={15} />
        الدعم الفني
      </button>
      {open && <SupportDialog open onClose={() => setOpen(false)} portal={portal} />}
    </>
  )
}
