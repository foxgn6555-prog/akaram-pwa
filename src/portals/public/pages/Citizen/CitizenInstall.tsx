/**
 * 00423 — تثبيت بوابة المواطنين كتطبيق مستقل.
 *
 * ── المشكلة الأولى (00368): المانيفست
 * المنصة لها مانيفست واحد `start_url: '/'`. فلو ثبّت مواطن التطبيق من صفحة
 * الشكاوى، تُفتح أيقونته على `/` ⇒ توجيه إلى `/login` ⇒ شاشة دخول موظفين.
 * الحل: مانيفست ثانٍ بنطاق `/citizen` يُربط في هذه الصفحة وحدها.
 *
 * ── المشكلة الثانية (00423): الحدث يُستهلك في مكان آخر
 * `main.tsx` يستدعي `installPwaListeners()` **قبل** تركيب React، وهو يسمع
 * `beforeinstallprompt` على `window` ويستهلكه في `pwaStore` (لزر شاشة الدخول).
 * وحدث `beforeinstallprompt` يُطلق **مرة واحدة**. فحين كان هذا المكوّن يستمع
 * بنفسه على `window`، كان مستمع الشل يسبقه فيلتقط الحدث، فيبقى `prompt` هنا
 * `null` ⇒ **زر التثبيت لا يظهر أبداً في بوابة المواطن**.
 *
 * الحل: لا نستمع على `window` مطلقاً. نقرأ `deferredPrompt` من `pwaStore`
 * (المصدر الوحيد للحدث) عبر `usePwaState`، فنرى نفس الحدث الذي رآه الشل.
 *
 * ── العزل
 * لا يمسّ هذا المكوّن مانيفست النظام ولا Service Worker ولا أي بوابة أخرى.
 * وعند الخروج يُفكّ وسم المانيفست الذي أضافه فيعود المتصفح لمانيفست النظام.
 */
import { useEffect, useState } from 'react'
import { Download, X } from 'lucide-react'
import { promptInstall, usePwaState } from '@features/pwa/pwa.store'

const MANIFEST_HREF = '/manifest-citizen.webmanifest'
const DISMISS_KEY = 'akaram.citizen.install.dismissed'

/** هل نعمل كتطبيق مثبَّت بالفعل؟ عندها لا نعرض زر التثبيت */
const isStandalone = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches ||
    // iOS Safari
    (window.navigator as unknown as { standalone?: boolean }).standalone === true)

/**
 * يربط مانيفست بوابة المواطن طوال وجود الصفحة، ويفكّه عند مغادرتها.
 * هذا هو المفتاح: بدونه يقرأ المتصفح مانيفست النظام ويُثبّت التطبيق الخطأ.
 */
function useCitizenManifest() {
  useEffect(() => {
    const link = document.createElement('link')
    link.rel = 'manifest'
    link.href = MANIFEST_HREF
    link.dataset.citizen = '1'
    document.head.appendChild(link)
    return () => {
      link.remove()
    }
  }, [])
}

export function CitizenInstall() {
  useCitizenManifest()

  const { deferredPrompt, installed } = usePwaState()
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === '1'
    } catch {
      return false
    }
  })
  const [busy, setBusy] = useState(false)

  if (hidden || installed || isStandalone() || !deferredPrompt) return null

  const dismiss = () => {
    setHidden(true)
    try {
      localStorage.setItem(DISMISS_KEY, '1')
    } catch {
      /* التخزين قد يكون معطّلاً — الإخفاء للجلسة الحالية يكفي */
    }
  }

  const onInstall = async () => {
    if (busy) return
    setBusy(true)
    const outcome = await promptInstall()
    setBusy(false)
    if (outcome === 'dismissed' || outcome === 'unavailable') dismiss()
  }

  return (
    <div
      data-testid="citizen-install"
      className="mx-auto mt-3 flex max-w-md items-center gap-2 rounded-xl border border-blue-200 bg-blue-50/70 px-3 py-2"
      dir="rtl"
    >
      <Download size={16} className="shrink-0 text-[#0b4f8a]" />
      <p className="min-w-0 flex-1 text-[12px] font-bold leading-5 text-[#0b3b57]">
        ثبّت بوابة الشكاوى على جهازك للوصول السريع
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={() => void onInstall()}
        className="shrink-0 rounded-lg bg-[#0b4f8a] px-3 py-1.5 text-[12px] font-black text-white disabled:opacity-60"
      >
        تثبيت
      </button>
      <button
        type="button"
        onClick={dismiss}
        aria-label="إخفاء"
        className="shrink-0 rounded-lg p-1 text-slate-500 hover:bg-white/60"
      >
        <X size={14} />
      </button>
    </div>
  )
}
