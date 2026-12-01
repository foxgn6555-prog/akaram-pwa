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
import { describe, expect, it } from 'vitest'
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
