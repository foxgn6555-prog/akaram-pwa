/**
 * 00422 — تثبيت بوابة المواطنين كتطبيق مستقل.
 *
 * ── المشكلة التي يحلها
 * المنصة لها مانيفست واحد `start_url: '/'`. فلو ثبّت مواطن التطبيق من صفحة
 * الشكاوى، تُفتح أيقونته على `/` ⇒ توجيه إلى `/login` ⇒ شاشة دخول موظفين،
 * وهو لا يملك حساباً. التطبيق المثبَّت يصبح عاطلاً بالنسبة له.
 *
 * ── الحل
 * مانيفست ثانٍ (public/manifest-citizen.webmanifest) بنطاق `/citizen`،
 * يُربط في هذه الصفحة وحدها عبر <link rel="manifest"> وقت التركيب.
 *
 * ── عزل
 * لا يمس هذا المكوّن مانيفست النظام ولا Service Worker ولا أي بوابة أخرى.
 * إن أزال المستخدم الوسم عند الخروج، يعود المتصفح لمانيفست التطبيق الأصلي.
 */
import { useEffect, useState } from 'react'
import { Download, X } from 'lucide-react'

const MANIFEST_HREF = '/manifest-citizen.webmanifest'
const DISMISS_KEY = 'akaram.citizen.install.dismissed'

/** حدث beforeinstallprompt — غير قياسي، فيُعرَّف محلياً */
type InstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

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

  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null)
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === '1'
    } catch {
      return false
    }
  })

  useEffect(() => {
    if (isStandalone()) return
    const onPrompt = (e: Event) => {
      // نمنع الشريط التلقائي للمتصفح كي نعرض زرنا في مكانه الصحيح
      e.preventDefault()
      setPrompt(e as InstallPromptEvent)
    }
    window.addEventListener('beforeinstallprompt', onPrompt)
    const onInstalled = () => setPrompt(null)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  if (hidden || isStandalone() || !prompt) return null

  const dismiss = () => {
    setHidden(true)
    try {
      localStorage.setItem(DISMISS_KEY, '1')
    } catch {
      /* التخزين قد يكون معطّلاً — الإخفاء للسشن الحالي يكفي */
    }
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
        onClick={() => {
          void prompt.prompt()
          void prompt.userChoice.then((c) => {
            if (c.outcome === 'dismissed') dismiss()
            else setPrompt(null)
          })
        }}
        className="shrink-0 rounded-lg bg-[#0b4f8a] px-3 py-1.5 text-[12px] font-black text-white"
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
