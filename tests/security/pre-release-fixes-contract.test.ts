/** عقود إصلاحات ما قبل النشر — تمنعرجوع التي شُخّصت في الجولة الأخيرة. */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { pwaConfig } from '@config/pwa.config'

const read = (p: string) => readFileSync(p, 'utf8')

describe('عقود إصلاحات ما قبل النشر', () => {
  it('Supabase يقصّ أسطر النهاية من مفاتيح الواجهة، وCD يمرّر مفتاح VAPID العام ويفحص البيئة', () => {
    expect(read('src/config/supabase.config.ts')).toContain('raw?.trim()')
    for (const f of ['.github/workflows/cd-production.yml', '.github/workflows/cd-staging.yml', '.github/workflows/deploy.yml']) {
      const src = read(f)
      expect(src).toContain('VITE_VAPID_PUBLIC_KEY: ${{ secrets.VITE_VAPID_PUBLIC_KEY }}')
      expect(src).toContain('npm run env:check')
    }
    expect(read('scripts/check-env.ts')).toContain('VITE_VAPID_PUBLIC_KEY')
    expect(read('src/features/notifications/push.client.ts')).not.toContain('VAPID_PRIVATE_KEY')
  })
  it('الإشعارات اللحظية منشورة، والجلسات الليلية تتقاطع مع مدى بغداد، وعارض الإثباتات قراءة فقط ومقيّد بالدور', () => {
    expect(read('supabase/migrations/20261115140000_notifications_realtime_publication.sql')).toContain('add table public.notifications')
    const live = read('supabase/migrations/20261115150000_live_sessions_overnight_overlap.sql')
    expect(live).toContain("at time zone 'Asia/Baghdad'")
    expect(live).toContain('s.started_at < v_to_exclusive')
    expect(live).toContain('coalesce(s.ended_at, s.shift_end, now()) >= v_from')
    const proofs = read('supabase/migrations/20261115160000_ops_contractor_presence_proofs.sql')
    expect(proofs).toContain("app.has_role(array['ops_room','super_admin'])")
    expect(proofs).toContain('security definer')
    expect(proofs).not.toMatch(/\b(insert into|update public\.|delete from)\b/i)
    expect(proofs).toContain('revoke all on function public.ops_contractor_presence_proofs')
  })
  it('جرس الهيدر غير مشروط بمعاينة IT، والإشعارات مشتركة على حساب المستخدم الحالي فقط', () => {
    const header = read('src/components/layout/Header/Header.tsx')
    expect(header).toContain('<NotificationBell />')
    expect(header).not.toContain('previewOnly')
    expect(read('src/services/notifications.sdk.ts')).toContain('filter: `user_id=eq.${userId}`')
  })
  it('PWA يسمح بكل الاتجاهات، وأزرار التنقل الداخلية مركّبة، ودليل التثبيت يميّز المتصفحات', () => {
    expect(pwaConfig.manifest).toMatchObject({ orientation: 'any' })
    expect(read('src/components/layout/Header/Header.tsx')).toContain('<PwaNavControls />')
    expect(read('src/components/layout/AppShell.tsx')).not.toContain('<PwaNavControls />')
    const install = read('src/features/pwa/InstallAppButton.tsx')
    expect(install).toContain('detectBrowser')
    expect(install).toContain('in-app')
    expect(install).toContain('firefox')
    // لا نضع interactive-widget في meta الثابت: WebKit يسجّل console.error لمفتاح لا يعرفه.
    // التعامل مع لوحة المفاتيح يعتمد على dvh/overflow في صفحة الدخول، وهو مدعوم عبر المتصفحات.
    expect(read('index.html')).not.toContain('interactive-widget=')
    expect(read('src/portals/public/pages/Login/LoginPage.tsx')).toContain('overflow-y-auto')
    // 2026-11-24: أُلغي حجب التكبير (user-scalable=no) — كان يمنع ذوي النظر الضعيف من
    // قراءة النصوص الصغيرة على الهاتف، والتكبير التلقائي عند الكتابة عولج في globals.css.
    expect(read('index.html')).not.toContain('user-scalable=no')
    expect(read('src/styles/globals.css')).toContain('font-size: 16px')
  })
  it('درج الموبايل فوق الهيدر ويقفل التمرير ويستعيد التركيز؛ صفحة الدخول قابلة للتمرير مع لوحة المفاتيح', () => {
    const sidebar = read('src/components/layout/Sidebar/Sidebar.tsx')
    expect(sidebar).toContain('z-[90]')
    expect(sidebar).toContain("document.body.style.overflow = 'hidden'")
    expect(sidebar).toContain('previous?.focus()')
    expect(sidebar).toContain("e.key === 'Escape'")
    const login = read('src/portals/public/pages/Login/LoginPage.tsx')
    expect(login).toContain('overflow-y-auto')
    expect(login).toContain('data-testid="login-scroll"')
    // الجولة الرابعة: الشاشة ثابتة بـ`ak-fixed-screen` (overflow: clip في login.css)
    // بدل `overflow-hidden` لأن hidden لا يمنع «المطّ» الزجاجي على iOS.
    expect(login).toContain('ak-fixed-screen')
    expect(login).toContain('h-full min-h-0')
    expect(login).toContain('login-glass-card')
    // والغلاف الوحيد القابل للتمرير يحمل ak-scroll-area (overscroll-contain + touch-pan-y)
    expect(login).toContain('ak-scroll-area')
    const loginCss = read('src/portals/public/pages/Login/kyvzon-style/login.css')
    expect(loginCss).toMatch(/\.ak-fixed-screen\s*\{[^}]*overflow:\s*clip/)
    expect(loginCss).toMatch(/\.ak-scroll-area\s*\{[^}]*overscroll-behavior:\s*contain/)
    expect(read('src/styles/globals.css')).toContain('height: 100dvh;')
  })
  it('المشاركة المباشرة تصرّح بحدود المتصفح، وعلم اليوم/فلاتر البيانات بتوقيت بغداد', () => {
    expect(read('src/features/live-tracking/LiveShareCard.tsx')).toContain('لا يوجد تتبع مضمون بعد إغلاق التطبيق')
    const hook = read('src/features/live-tracking/useLiveShare.ts')
    expect(hook).toContain('readFlag(storage())')
    expect(hook).toContain("document.addEventListener('visibilitychange', resume)")
    const logic = read('src/features/live-tracking/live-data.logic.ts')
    expect(logic).toContain("timeZone: 'Asia/Baghdad'")
    expect(logic).toContain('Date.parse(`${isoDay(today)}T00:00:00Z`)')
  })
})
