/**
 * زر «الدعم الفني» العائم — شكوى من صور المستخدم على iPhone:
 * الزر كان يقف **فوق** شريط التنقل السفلي ويغطي أيقونتين («قاعدة البيانات» و«فروع الشركة»)
 * وكان يغطي خلية «الفروع النشطة» في لوحة المعلومات.
 *
 * الحساب المرجعي:
 *   · الشريط السفلي: `min-h-14` = 56px + `env(safe-area-inset-bottom)`
 *   · الزر القديم: `bottom: calc(4.9rem + env(...))` = 78.4px ⇒ **يتقاطع** مع الشريط
 *   · الزر الجديد: `calc(4rem + 0.5rem + env(...))` = 72px ⇒ فوق الشريط بفجوة 16px
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, act } from '@testing-library/react'

vi.mock('@features/support/SupportDialog', () => ({
  SupportDialog: () => <div data-testid="support-dialog" />,
}))

import { FAB_BOTTOM_CSS, SupportFab } from '@components/layout/SupportFab'

describe('SupportFab — لا يغطي شريط التنقل', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="app-main-content"></div>'
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('المسافة السفلية أكبر من ارتفاع الشريط (56px)', () => {
    // 4rem + 0.5rem = 72px > 56px
    expect(FAB_BOTTOM_CSS).toContain('4rem')
    const px = parseFloat(FAB_BOTTOM_CSS.match(/([\d.]+)rem/)![1]!) * 16
    expect(px).toBeGreaterThanOrEqual(56 + 8)
  })

  it('الزر موجود وقابل للنقر ويفتح النافذة', async () => {
    render(<SupportFab portal="it" />)
    const fab = screen.getByTestId('support-fab')
    expect(fab).toBeInTheDocument()
    expect(fab).toHaveAccessibleName('الدعم الفني')
    await act(async () => {
      fab.click()
    })
    expect(screen.getByTestId('support-dialog')).toBeInTheDocument()
  })

  it('يختفي أثناء التمرير للأسفل ويعود بعد التوقف', async () => {
    vi.useFakeTimers()
    render(<SupportFab portal="it" />)
    const fab = screen.getByTestId('support-fab')
    const main = document.getElementById('app-main-content')!

    // تمرير للأسفل
    Object.defineProperty(main, 'scrollTop', { value: 0, writable: true, configurable: true })
    act(() => {
      main.dispatchEvent(new Event('scroll'))
    })
    ;(main as HTMLElement).scrollTop = 200
    act(() => {
      main.dispatchEvent(new Event('scroll'))
    })
    expect(fab.className).toContain('opacity-0')

    // يتوقف التمرير ⇒ يعود
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(fab.className).toContain('opacity-100')
  })

  it('التمرير للأعلى يُظهره فوراً', () => {
    render(<SupportFab portal="it" />)
    const fab = screen.getByTestId('support-fab')
    const main = document.getElementById('app-main-content')! as HTMLElement
    let y = 0
    Object.defineProperty(main, 'scrollTop', { get: () => y, configurable: true })
    act(() => {
      y = 400
      main.dispatchEvent(new Event('scroll'))
    })
    act(() => {
      y = 100
      main.dispatchEvent(new Event('scroll'))
    })
    expect(fab.className).toContain('opacity-100')
  })
})
