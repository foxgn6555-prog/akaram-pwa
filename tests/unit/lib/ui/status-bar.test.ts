import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PAGE_CANVAS_COLOR, STATUS_BAR_ATTR, STATUS_BAR_COLOR, applyPageCanvasColor, applyStatusBarColor } from '@lib/ui/status-bar'

/**
 * الجولة الثامنة: لون شريط الحالة صار مسؤولية هذا الملف وحده.
 * الاختبار يقيس **الوسم فعلياً** بعد التعديل، لا نص الملف — لأن عيب الجولة السابقة
 * كان أن الاختبارات تفحص النصوص بينما الجهاز يرسم شيئاً آخر.
 */
const metaTags = () => Array.from(document.head.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'))

describe('applyStatusBarColor', () => {
  beforeEach(() => {
    document.head.innerHTML = ''
  })
  afterEach(() => {
    document.head.innerHTML = ''
  })

  it('يعدّل الوسم الموجود بدل إنشاء وسم ثانٍ', () => {
    const original = document.createElement('meta')
    original.name = 'theme-color'
    original.content = '#f5f8fa'
    document.head.appendChild(original)

    applyStatusBarColor(STATUS_BAR_COLOR.auth)

    expect(metaTags()).toHaveLength(1)
    expect(metaTags()[0]?.content).toBe('#041936')
    expect(metaTags()[0]).toHaveAttribute(STATUS_BAR_ATTR)
  })

  it('يحذف الوسوم المكرّرة (وسوم متعددة = لون غير متوقّع)', () => {
    for (const color of ['#111111', '#222222', '#333333']) {
      const m = document.createElement('meta')
      m.name = 'theme-color'
      m.content = color
      document.head.appendChild(m)
    }

    applyStatusBarColor(STATUS_BAR_COLOR.portal)

    expect(metaTags()).toHaveLength(1)
    expect(metaTags()[0]?.content).toBe('#005f8d')
  })

  it('يُنشئ الوسم إن غاب، ويحذفه عند التراجع (لا يبقى أثر)', () => {
    const undo = applyStatusBarColor(STATUS_BAR_COLOR.citizen)
    expect(metaTags()[0]?.content).toBe('#005f8d')

    undo()
    expect(metaTags()).toHaveLength(0)
  })

  it('يستعيد اللون السابق عند التراجع (لا تسريب لون بين الشاشات)', () => {
    const base = document.createElement('meta')
    base.name = 'theme-color'
    base.content = '#f5f8fa'
    document.head.appendChild(base)

    const undoLogin = applyStatusBarColor(STATUS_BAR_COLOR.auth)
    expect(metaTags()[0]?.content).toBe('#041936')

    undoLogin()
    expect(metaTags()[0]?.content).toBe('#f5f8fa')
    expect(metaTags()[0]).not.toHaveAttribute(STATUS_BAR_ATTR)
  })

  it('كل شاشة لها لون مطابق لهوية البوابة (٢٠٢٦-١٢-٠٣: أزرق بدل أبيض)', () => {
    // #005f8d = أزرق الشعار نفسه (قِيس من icon-192.png)، والدخول يبقى كحلياً
    // لأن خلفيته داكنة. الأبيض كان «يذوب» مع الهيدر لكنه بدا فراغاً لا شريطاً.
    expect(STATUS_BAR_COLOR.portal).toBe('#005f8d')
    expect(STATUS_BAR_COLOR.auth).toBe('#041936')
    expect(STATUS_BAR_COLOR.citizen).toBe('#005f8d')
    expect(STATUS_BAR_COLOR.surface).toBe('#005f8d')
  })
})

describe('applyPageCanvasColor — ذيل الشاشة', () => {
  afterEach(() => {
    document.documentElement.style.removeProperty('background-color')
  })

  it('يلوّن لوحة الصفحة ويعيد الحالة السابقة', () => {
    const undo = applyPageCanvasColor(PAGE_CANVAS_COLOR.auth)
    expect(document.documentElement.style.backgroundColor).toBe('rgb(4, 25, 54)')

    undo()
    expect(document.documentElement.style.getPropertyValue('background-color')).toBe('')
  })

  it('شاشة الدخول الكحلية لا تترك ذيلاً فاتحاً أسفلها', () => {
    // قِيس على الجهاز: الشريط السفلي كان rgb(244,248,251) = لون السطح الفاتح
    expect(PAGE_CANVAS_COLOR.auth).toBe('#041936')
    // وبوابة المحتوى تبقى على السطح الفاتح
    expect(PAGE_CANVAS_COLOR.portal).toBe('#f5f8fa')
  })
})
