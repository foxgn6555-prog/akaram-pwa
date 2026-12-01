/**
 * حارس إيماءة الرجوع بالسحب على iOS.
 *
 * الشكوى: «عند تحريك الشاشة نحو اليمين في شاشة تسجيل الدخول وكأنما يخرج من التسجيل».
 * السبب: WebKit يحرّك الصفحة كاملة ويُخرجها عند السحب من الحافة عندما لا يوجد مدخل
 * سابق في التاريخ. لا توجد خاصية CSS تُلغي ذلك — الحل: مدخل «فخ» في التاريخ.
 *
 * الاختبارات هنا تحمي **الحدّ الذي يجعله آمناً**: لا يتدخل إلا على iOS المثبَّت
 * وعلى أول مدخل — أي أنه لا يمنع الرجوع بين صفحات التطبيق إطلاقاً.
 */
import { describe, expect, it, vi } from 'vitest'
import { isStandalonePwa, shouldArmSwipeGuard } from '@features/pwa/ios-swipe-guard'

describe('shouldArmSwipeGuard — منطق التسليح', () => {
  it('يُسلَّح على iOS مثبَّتاً عند أول مدخل (الحالة التي تخرج من الشاشة)', () => {
    expect(shouldArmSwipeGuard({ standalone: true, ios: true, stateIdx: 0 })).toBe(true)
  })

  it('لا يُسلَّح بمجرد التنقل داخل التطبيق ⇒ الرجوع بين الصفحات يبقى يعمل', () => {
    expect(shouldArmSwipeGuard({ standalone: true, ios: true, stateIdx: 1 })).toBe(false)
    expect(shouldArmSwipeGuard({ standalone: true, ios: true, stateIdx: 7 })).toBe(false)
  })

  it('idx غائب ⇒ يُعامَل كأول مدخل', () => {
    expect(shouldArmSwipeGuard({ standalone: true, ios: true, stateIdx: undefined })).toBe(true)
  })

  it('خارج الوضع المثبَّت لا يتدخل إطلاقاً (السفاري سلوكه طبيعي)', () => {
    expect(shouldArmSwipeGuard({ standalone: false, ios: true, stateIdx: 0 })).toBe(false)
  })

  it('على غير iOS لا يتدخل إطلاقاً (أندرويد/سطح المكتب)', () => {
    expect(shouldArmSwipeGuard({ standalone: true, ios: false, stateIdx: 0 })).toBe(false)
  })

  it('back سابق (idx سالب) لا يُسلَّح', () => {
    expect(shouldArmSwipeGuard({ standalone: true, ios: true, stateIdx: -1 })).toBe(false)
  })
})

describe('isStandalonePwa', () => {
  it('يقرأ navigator.standalone على iOS', () => {
    const nav = navigator as Navigator & { standalone?: boolean }
    const previous = nav.standalone
    nav.standalone = true
    try {
      expect(isStandalonePwa()).toBe(true)
    } finally {
      nav.standalone = previous
    }
  })

  it('في jsdom بلا شاشة رئيسية ⇒ false', () => {
    const nav = navigator as Navigator & { standalone?: boolean }
    const previous = nav.standalone
    nav.standalone = false
    try {
      expect(isStandalonePwa()).toBe(false)
    } finally {
      nav.standalone = previous
    }
  })
})

describe('installIOSSwipeGuard — سلامة التثبيت (StrictMode)', () => {
  it('التثبيت متكرّر بلا أثر، ولا يرمي خارج iOS', async () => {
    const { installIOSSwipeGuard, __resetSwipeGuardForTests } = await import(
      '@features/pwa/ios-swipe-guard'
    )
    __resetSwipeGuardForTests()
    // jsdom ليس iOS ⇒ الحارس يُعيد مُنظِّفاً بلا أثر
    const stop = installIOSSwipeGuard()
    expect(typeof stop).toBe('function')
    expect(() => stop()).not.toThrow()
    expect(() => stop()).not.toThrow() // الاستدعاء مرتين آمن (StrictMode)
    __resetSwipeGuardForTests()
  })

  it('لا يُدفع أي مدخل تاريخ خارج iOS المثبَّت', async () => {
    const { installIOSSwipeGuard, __resetSwipeGuardForTests } = await import(
      '@features/pwa/ios-swipe-guard'
    )
    __resetSwipeGuardForTests()
    const before = window.history.length
    installIOSSwipeGuard()
    expect(window.history.length).toBe(before)
    __resetSwipeGuardForTests()
  })
})

describe('installIOSSwipeGuard — السلوك الفعلي على iOS مثبَّتاً', () => {
  const setup = async (stateIdx: number) => {
    const mod = await import('@features/pwa/ios-swipe-guard')
    mod.__resetSwipeGuardForTests()
    const nav = navigator as Navigator & { standalone?: boolean }
    nav.standalone = true
    // نجعل الكشف يرى iOS
    const ua = vi.spyOn(navigator, 'userAgent', 'get')
    ua.mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Safari')
    window.history.replaceState({ idx: stateIdx }, '')
    return { mod, restore: () => { nav.standalone = false; ua.mockRestore() } }
  }

  it('يدفع مدخل فخ واحد عند idx=0 (فالسحب لا يُخرج)', async () => {
    const { mod, restore } = await setup(0)
    try {
      const before = window.history.length
      mod.installIOSSwipeGuard()
      expect(window.history.length).toBe(before + 1)
      expect((window.history.state as Record<string, unknown>).akaramSwipeGuard).toBe(true)
      // idx يبقى 0: React Router لا يرى تغيّراً
      expect((window.history.state as Record<string, unknown>).idx).toBe(0)
    } finally {
      mod.__resetSwipeGuardForTests()
      restore()
    }
  })

  it('لا يدفع شيئاً عند idx>0 (الرجوع داخل التطبيق يبقى يعمل)', async () => {
    const { mod, restore } = await setup(3)
    try {
      const before = window.history.length
      mod.installIOSSwipeGuard()
      expect(window.history.length).toBe(before)
      expect((window.history.state as Record<string, unknown>).akaramSwipeGuard).toBeUndefined()
    } finally {
      mod.__resetSwipeGuardForTests()
      restore()
    }
  })

  it('التثبيت مرتين لا يضاعف الفخ (StrictMode)', async () => {
    const { mod, restore } = await setup(0)
    try {
      const before = window.history.length
      mod.installIOSSwipeGuard()
      mod.installIOSSwipeGuard()
      expect(window.history.length).toBe(before + 1)
    } finally {
      mod.__resetSwipeGuardForTests()
      restore()
    }
  })
})
