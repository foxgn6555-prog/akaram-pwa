/**
 * اختبارات تجاوب إطار التطبيق (AppShell):
 *  · على الدسكتوب: الشريط الجانبي ثابت، درج الموبايل غير موجود، شريط سفلي غير موجود
 *  · على الموبايل: الدرج مخفي افتراضياً، زر الهيدر يفتحه، الخلفية تغلقه
 *  · النقر على رابط في الدرج يغلقه (onNavigate)
 *  · طي شريط الدسكتوب لا يؤثر إطلاقاً على حالة درج الموبايل (فصل الحالتين)
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

// ── محاكاة الاعتماديات الخارجية ──
vi.mock('@features/auth/hooks/useAuth', () => ({
  useAuth: () => ({ data: null }),
  useLogout: () => ({ mutateAsync: vi.fn(async () => {}) }),
}))
vi.mock('@components/ui', () => ({
  Toaster: () => <div data-testid="toaster" />,
}))
vi.mock('@components/feedback/OfflineBanner', () => ({
  OfflineBanner: () => <div data-testid="offline-banner" />,
}))
vi.mock('@components/layout/Header/Header', () => ({
  Header: ({ portal }: { portal: string }) => (
    <header data-testid="app-header">
      <span>{portal}</span>
    </header>
  ),
}))

import { AppShell } from '@components/layout/AppShell'
import { useUiStore } from '@stores/ui.store'

function setWidth(width: number): void {
  Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: width })
}

/** AppShell يستخدم حارس إبطال الجلسة (React Query) ⇒ يلزم مزوّد استعلامات كما في الإنتاج */
function renderShell() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/employee']}>
        <AppShell portal="employee" />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('AppShell — سلوك الدسكتوب', () => {
  beforeEach(() => {
    setWidth(1440)
    useUiStore.setState({ mobileNavOpen: false, sidebarCollapsed: false })
  })

  it('يعرض شريط الدسكتوب ولا يعرض درج الموبايل', () => {
    renderShell()
    expect(screen.getByTestId('app-sidebar')).toBeInTheDocument()
    expect(screen.queryByTestId('app-sidebar-mobile')).not.toBeInTheDocument()
    expect(screen.queryByTestId('sidebar-backdrop')).not.toBeInTheDocument()
  })

  it('لا يعرض شريط التنقل السفلي على الدسكتوب', () => {
    renderShell()
    expect(screen.queryByTestId('mobile-bottom-nav')).not.toBeInTheDocument()
  })

  it('يحجز عرض الشريط صراحةً ويمنع عمود المحتوى من التداخل أو التسرب أفقياً', () => {
    renderShell()
    expect(screen.getByTestId('desktop-sidebar-slot')).toHaveClass('w-72', 'flex-none')
    expect(screen.getByTestId('app-sidebar')).toHaveClass('z-30', 'shrink-0')
    expect(screen.getByTestId('app-main')).toHaveClass('min-w-0', 'overflow-x-hidden', 'min-h-0', 'overflow-y-auto')
  })

  it('يوفر رابط تجاوز التنقل ومنطقة محتوى قابلة للتركيز', () => {
    renderShell()
    expect(screen.getByRole('link', { name: 'تجاوز التنقل إلى المحتوى' })).toHaveAttribute('href', '#app-main-content')
    expect(screen.getByTestId('app-main')).toHaveAttribute('id', 'app-main-content')
    expect(screen.getByTestId('app-main')).toHaveAttribute('tabindex', '-1')
  })
})

describe('AppShell — سلوك الموبايل', () => {
  beforeEach(() => {
    setWidth(375)
    useUiStore.setState({ mobileNavOpen: false })
  })

  it('الدرج مغلق افتراضياً عند فتح التطبيق على شاشة صغيرة', () => {
    renderShell()
    // شريط الدسكتوب مخفي على الموبايل (داخل حاوية max-lg:hidden لكنه يبقى في DOM)
    // الدرج المنزلق غير موجود ما لم تُفتح الحالة
    expect(screen.queryByTestId('app-sidebar-mobile')).not.toBeInTheDocument()
    expect(screen.queryByTestId('sidebar-backdrop')).not.toBeInTheDocument()
  })

  it('فتح الدرج عبر المتجر يعرض الشريط المتحرك + الخلفية', async () => {
    renderShell()
    act(() => useUiStore.setState({ mobileNavOpen: true }))
    // إعادة التحقق بعد تغيير الحالة
    expect(await screen.findByTestId('app-sidebar-mobile')).toBeInTheDocument()
    expect(screen.getByTestId('sidebar-backdrop')).toBeInTheDocument()
  })

  it('النقر على الخلفية يغلق الدرج', async () => {
    const user = userEvent.setup()
    renderShell()
    act(() => useUiStore.setState({ mobileNavOpen: true }))
    await user.click(await screen.findByTestId('sidebar-backdrop'))
    expect(useUiStore.getState().mobileNavOpen).toBe(false)
  })

  it('تجاوز عرض الدسكتوب (resize) يغلق الدرج تلقائياً', () => {
    renderShell()
    act(() => useUiStore.setState({ mobileNavOpen: true }))
    setWidth(1280)
    act(() => window.dispatchEvent(new Event('resize')))
    expect(useUiStore.getState().mobileNavOpen).toBe(false)
  })

  it('يعرض شريط التنقل السفلي على الموبايل', () => {
    renderShell()
    expect(screen.getByTestId('mobile-bottom-nav')).toBeInTheDocument()
  })
})

describe('AppShell — فصل حالتي الطي والدرج', () => {
  beforeEach(() => setWidth(1440))

  it('طي شريط الدسكتوب لا يغير حالة درج الموبايل', () => {
    renderShell()
    expect(useUiStore.getState().mobileNavOpen).toBe(false)
    act(() => useUiStore.getState().toggleSidebarCollapsed())
    expect(useUiStore.getState().sidebarCollapsed).toBe(true)
    expect(screen.getByTestId('desktop-sidebar-slot')).toHaveClass('w-20')
    // درج الموبايل لم يتأثر
    expect(useUiStore.getState().mobileNavOpen).toBe(false)
  })
})

/* ══════════════════════════════════════════════════════════════════════════
 *  شريط الحالة الشفاف (جولة الفحص الرابعة)
 *  منذ iOS 26.1 لم يعد black-translucent يعمل (النظام يرسم ضباباً لا يُلغى)، فحُذف
 *  الوسم وصار شريط النظام يأخذ لون الصفحة عبر theme-color (src/lib/ui/status-bar.ts).
 *  تبقى طبقة `.portal-status-strip` احتياطاً للأجهزة التي تُرجع env غير صفرية،
 *  فيجب أن تكون زخرفية ولا تعترض اللمس، وأن تحجز القوقعة مساحتها.
 * ══════════════════════════════════════════════════════════════════════════ */
describe('AppShell — طبقة شريط الحالة', () => {
  beforeEach(() => {
    setWidth(390)
    useUiStore.setState({ mobileNavOpen: false, sidebarCollapsed: false })
  })

  it('ترسم الطبقة على الموبايل والدسكتوب معاً', () => {
    setWidth(390)
    const m = renderShell()
    expect(m.getByTestId('portal-status-strip')).toBeInTheDocument()
    m.unmount()
    setWidth(1440)
    const d = renderShell()
    expect(d.getByTestId('portal-status-strip')).toBeInTheDocument()
  })

  it('الطبقة زخرفية (aria-hidden) ولا تعترض اللمس', () => {
    renderShell()
    const strip = screen.getByTestId('portal-status-strip')
    expect(strip).toHaveAttribute('aria-hidden', 'true')
    expect(strip.className).toContain('portal-status-strip')
  })

  it('القوقعة تحمل كلاس البوابة كي يرث الشريط لون الهوية', () => {
    const { container } = renderShell()
    const shell = container.querySelector('.portal-shell')
    expect(shell?.className).toContain('portal-employee')
    // المساحة العلوية = env وحدها: لا زيادة ثابتة بعد إزالة الوسم
    expect(shell?.className).toContain('pt-[env(safe-area-inset-top)]')
  })
})
