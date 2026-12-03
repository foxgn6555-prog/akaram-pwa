/**
 * إطار التطبيق المقفول — القضاء النهائي على أي تداخل أو كسر عند التكبير:
 *  · الشاشة = h-screen ثابتة (overflow-hidden) — الصفحة نفسها لا تتمرر أبداً
 *  · الشريط الجانبي: عمود ثابت بارتفاع الشاشة (لا sticky ولا fixed على الدسكتوب)
 *  · الهيدر: ثابت أعلى العمود (لا يبتعد عن العين أبداً)
 *  · منطقة المحتوى الوحيدة المسموح لها بالتمرر (overflow-y-auto) بمحتوى محصور العرض
 * التكبير/التصغير لا يكسر البنية: إما وضع دسكتوب الصلب أو وضع درج الموبايل الصلب.
 *
 * الموبايل (<lg):
 *  · درج تنقل منزلق (mobileNavOpen) + خلفية معتمة
 *  · شريط تنقل سفلي ثابت (MobileBottomNav) للوصول السريع بيد واحدة
 *  · حشو سفلي للمحتوى يحترم شريط النظام (safe-area-inset)
 */
import { useEffect } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router'
import clsx from 'clsx'
import { PORTALS, type PortalId } from '@lib/constants/portals.constants'
import { portalThemes } from '@config/portals.config'
import { applyDocumentTitle } from '@lib/ui/document-title'
import { useUiStore } from '@stores/ui.store'
import { Toaster } from '@components/ui'
import { ActivityReminderBanner } from '@components/feedback/ActivityReminderBanner'
import { InstallBanner } from '@features/pwa/PwaBanners'
import { Sidebar, SidebarBackdrop } from '@components/layout/Sidebar/Sidebar'
import { MobileBottomNav } from '@components/layout/MobileBottomNav'
import { SupportFab } from '@components/layout/SupportFab'
import { Header } from '@components/layout/Header/Header'
import { loadMyHiddenUnits } from '@features/portal-visibility'
import { loadMyPermissions, routeAllowed, useMyPermissionsStore } from '@features/permissions/my-permissions'
import { loadMyManualActivations } from '@features/attendance-manual/store'
import { useAuth } from '@features/auth/hooks/useAuth'
import { useRevokedSessionWatch } from '@features/auth/hooks/useRevokedSessionWatch'
import { SessionTimeout } from '@components/auth/SessionTimeout'
import { useStatusBar } from '@lib/ui/useStatusBar'
import { PAGE_CANVAS_COLOR, STATUS_BAR_COLOR } from '@lib/ui/status-bar'

export interface AppShellProps {
  portal: PortalId
}

/** حد شاشات الموبايل/التابليت (مطابق لـ lg في Tailwind = 1024px) */
const MOBILE_MAX_WIDTH = 1024

export function AppShell({ portal }: AppShellProps) {
  const location = useLocation()
  const mobileNavOpen = useUiStore((s) => s.mobileNavOpen)
  const sidebarCollapsed = useUiStore((s) => s.sidebarCollapsed)
  const setMobileNav = useUiStore((s) => s.setMobileNav)
  const fullBleed = useUiStore((s) => s.contentFullBleed)
  const theme = portalThemes[portal]

  // وحدات مخفية لهذا الحساب (تحددها التطوير المركزية) — تحميل مرة واحدة
  useEffect(() => { void loadMyHiddenUnits() }, [])

  // 00350-B: صلاحياتي الفعلية — تُحمَّل مرة لكل مستخدم؛ المسار الممنوع ⇒ 403 (الخادم يرفض الكتابة على أي حال)
  const { data: session } = useAuth()
  const userId = session?.id ?? null
  // ٣-ج: إن أُنهيت جلستي من جهاز آخر أُخرج فوراً بدل انتظار انتهاء رمز الوصول (ساعة)
  useRevokedSessionWatch(userId)
  useEffect(() => { if (userId) void loadMyPermissions(userId) }, [userId])
  // الحضور اليدوي: تفعيلاتي — تحدد ظهور وحدته في الشريط (تُحدَّث كل 5 دقائق وعند العودة للتبويب كي يظهر التفعيل الجديد بلا إعادة دخول)
  useEffect(() => {
    if (!userId) return
    void loadMyManualActivations(true)
    const refresh = (): void => { if (document.visibilityState === 'visible') void loadMyManualActivations(true) }
    const timer = window.setInterval(refresh, 5 * 60_000)
    document.addEventListener('visibilitychange', refresh)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', refresh) }
  }, [userId])
  const perms = useMyPermissionsStore((s) => (s.userId === userId ? s.perms : null))
  const allowed = routeAllowed(location.pathname, perms)

  // الموبايل: الدرج مغلق افتراضياً — ويُغلق تلقائياً عند تجاوز حد الدسكتوب
  useEffect(() => {
    const sync = (): void => {
      if (window.innerWidth >= MOBILE_MAX_WIDTH) setMobileNav(false)
    }
    // ضبط ابتدائي (في حال فُتح التطبيق لأول مرة على شاشة صغيرة)
    if (window.innerWidth < MOBILE_MAX_WIDTH) setMobileNav(false)
    window.addEventListener('resize', sync)
    return () => window.removeEventListener('resize', sync)
  }, [setMobileNav])

  // التنقل من البحث أو الرجوع/التقدم في المتصفح لا يترك درجاً يحجب الصفحة الجديدة.
  useEffect(() => {
    setMobileNav(false)
  }, [location.pathname, setMobileNav])

  // 00413: قفل الخمول (30 دقيقة) للبوابات الحساسة فقط — المالية و/admin
  const idleLock = portal === PORTALS.FINANCE || portal === PORTALS.ADMIN

  // شريط الحالة: أزرق الهوية (٢٠٢٦-١٢-٠٣).
  // (placeStatusBarColor في src/lib/ui/status-bar.ts — لا لون سداسي في مكوّن آخر.)
  useStatusBar(STATUS_BAR_COLOR.portal, PAGE_CANVAS_COLOR.portal)

  /**
   * عنوان التبويب/النافذة داخل البوابات.
   *
   * ⚠️ العلة التي أصلحها (٢٠٢٦-١٢-٠٣): لم يكن أي مكوّن داخل البوابات يضبط
   * `document.title`، فالعنوان كان **يبقى كما تركه آخر من كتبه**. عملياً:
   * تدخل من شاشة الدخول (تكتب `جزيرة الأكارم — تسجيل الدخول`) ثم تنتقل للبوابة
   * فلا يتغيّر شيء ⇒ **تبويب البوابة يعرض «تسجيل الدخول»**، وترى تبويباً يقول
   * «تسجيل الدخول» وأنت داخلها. (المستخدم أبلغ عن خلل في نص شريط العنوان.)
   *
   * الآن لكل بوابة عنوانها من `portalThemes[portal].label` — ثم تضبطه الصفحة
   * نفسها إن أرادت (ExecEventsPage · MediaDesigns · المواطن تفعل ذلك، وهي
   * تُنفَّذ **بعد** هذا الأثر فتفوز).
   *
   * ⚠️ (٢٠٢٦-١٢-٠٣) لا نكتب اسم الشركة هنا: تطبيق PWA المثبَّت يعرض اسم
   * التطبيق من المانيفست قبل العنوان، فكتابته هنا تُنتج «جزيرة الأكارم —
   * النظام الإلكتروني - جزيرة الأكارم — البوابة العامة». القاعدة والشرح
   * الكامل في src/lib/ui/document-title.ts.
   */
  useEffect(() => applyDocumentTitle(theme.label), [theme.label])

  if (!allowed) return <Navigate to="/403" replace />

  return (
    <div className={clsx(theme.themeClass, 'portal-shell relative isolate flex h-full min-h-0 w-full gap-2 overflow-hidden pt-[env(safe-area-inset-top)]')}>
      {/* منطقة الحالة: بعد إزالة `black-translucent` (iOS 26.1 يرسم ضباباً لا يُلغى)
          صارت env(safe-area-inset-top) = 0 على iOS وأندرويد، وشريط النظام يأخذ لونه من
          src/lib/ui/status-bar.ts. أزلنا الزيادة الثابتة (0.5rem) لأنها كانت تظهر شريطاً
          أبيض منفصلاً فوق الهيدر على أندرويد (قِيس 24px = 8.7px منطقية).
          الطبقة الباقية احتياط للأجهزة التي تُرجع env غير صفرية. تفاصيل: portals.css. */}
      <div aria-hidden="true" className="portal-status-strip" data-testid="portal-status-strip" />
      {/* ═══ شريط الهوية العلوي — الحاسوب وحده (٢٠٢٦-١٢-٠٣) ═══
          على الحاسوب لا يوجد شريط حالة نظام تلوّنه، فبقي أعلى التطبيق فراغاً أبيض
          ٦٤ بكسل بلا معنى (قياس صورة المستخدم: `#ffffff` نقياً ثم خط ٢ بكسل منفصل).
          هذا شريط حقيقي بلون البوابة يربط الشاشة بهويتها. `max-lg:hidden` لأن
          الهاتف عنده شريط نظام حقيقي يأخذ اللون نفسه من theme-color ⇒ لا ازدواج. */}
      <div
        aria-hidden="true"
        data-testid="desktop-brand-band"
        className="portal-brand-band max-lg:hidden"
      />
      {/* 00413: قفل الخمول — لا يرسم شيئًا إلا في البوابتين الحسّاستين (المالية · /admin) */}
      <SessionTimeout enabled={idleLock} />
      <a href="#app-main-content" className="fixed start-3 top-3 z-[100] -translate-y-20 rounded-xl bg-slate-950 px-4 py-2 text-sm font-bold text-white shadow-xl transition-transform focus:translate-y-0">تجاوز التنقل إلى المحتوى</a>
      {/* ── الشريط: طبقة مستقلة لا يمكن لمحتوى الصفحات تجاوزها ── */}
      <div className={clsx('relative z-30 h-full flex-none max-lg:hidden', sidebarCollapsed ? 'w-20' : 'w-72')} data-testid="desktop-sidebar-slot">
        <Sidebar portal={portal} variant="desktop" />
      </div>

      {/* ── درج الموبايل (موبايل فقط) ── */}
      {mobileNavOpen && (
        <div className="lg:hidden">
          <Sidebar portal={portal} variant="mobile" onNavigate={() => setMobileNav(false)} />
          <SidebarBackdrop onClose={() => setMobileNav(false)} />
        </div>
      )}

      {/* ── عمود المحتوى: ثابت الارتفاع، التمرير داخلي فقط ── */}
      <div className="relative z-0 flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <InstallBanner />
        {/* 00417: تذكير كل 30 يومًا — يظهر التذكير الأمني غير المقروء أعلى المحتوى */}
        <ActivityReminderBanner />
        <Header portal={portal} />
        {/* توقيع هوية البوابة: خط رفيع أسفل الهيدر (كان شريطاً عريضاً فوق الشاشة) */}
        <div aria-hidden="true" className="portal-accent-line" data-testid="portal-accent-line" />
        <main
          id="app-main-content"
          tabIndex={-1}
          data-testid="app-main"
          className={clsx(
            'min-w-0 flex-1',
            fullBleed
              ? 'flex min-h-0 flex-col overflow-hidden p-0'
              : // حشو سفلي على الموبايل لتفادي تغطية الشريط السفلي (~64px) + شريط النظام
                'min-h-0 scroll-smooth overflow-x-hidden overflow-y-auto overscroll-y-contain p-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] outline-none sm:p-6 sm:pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:[scrollbar-gutter:stable] lg:pb-6',
          )}
        >
          {fullBleed ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <Outlet />
            </div>
          ) : (
            <div className="mx-auto min-h-full w-full max-w-7xl">
              <Outlet />
            </div>
          )}
        </main>

        {/* ── شريط التنقل السفلي — موبايل فقط ── */}
        {!fullBleed && <MobileBottomNav portal={portal} />}
      </div>

      {/* الجولة ٥: الدعم الفني في كل البوابات */}
      <SupportFab portal={portal} />
      <Toaster />
    </div>
  )
}
