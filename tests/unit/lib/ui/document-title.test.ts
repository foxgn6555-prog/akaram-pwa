/**
 * عنوان النافذة — علة «النص متكرر» في تطبيق PWA على الحاسوب:
 *
 *   جزيرة الأكارم — النظام الإلكتروني - جزيرة الأكارم — تسجيل الدخول
 *   └──── من المانيفست ────────┘   └──── من document.title ────┘
 *
 * تطبيق PWA المثبَّت يعرض اسم التطبيق (المانيفست) **قبل** عنوان الصفحة، فكتابة
 * اسم الشركة داخل `document.title` تُنتج تكراراً مرئياً. القاعدة المثبَّتة هنا:
 * العنوان يحمل **الجزء المميّز فقط** حين نعمل كتطبيق مثبَّت.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  APP_TITLE_BRAND,
  applyDocumentTitle,
  documentTitleFor,
  isStandaloneDisplay,
  withBrand,
} from '@lib/ui/document-title'

const setStandalone = (on: boolean) => {
  const nav = navigator as unknown as Record<string, unknown>
  Object.defineProperty(nav, 'standalone', { configurable: true, value: on })
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: on, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  const nav = navigator as unknown as Record<string, unknown>
  delete nav.standalone
})

describe('documentTitleFor — لا تكرار لاسم الشركة', () => {
  it('تطبيق مثبَّت ⇒ الجزء المميّز وحده (المانيفست يعرض الاسم)', () => {
    setStandalone(true)
    expect(isStandaloneDisplay()).toBe(true)
    expect(documentTitleFor('تسجيل الدخول')).toBe('تسجيل الدخول')
    expect(documentTitleFor('البوابة العامة')).toBe('البوابة العامة')
  })

  it('تبويب عادي ⇒ الاسم مضاف لأنه لا مانيفست يعرضه', () => {
    setStandalone(false)
    expect(documentTitleFor('تسجيل الدخول')).toBe(`تسجيل الدخول — ${APP_TITLE_BRAND}`)
  })

  it('اسم الشركة لا يُضاف مرّتين ولو جاء في العنوان', () => {
    setStandalone(false)
    const t = 'جزيرة الأكارم — تسجيل الدخول'
    expect(withBrand(t)).toBe(t)
    expect(documentTitleFor(t)).toBe(t)
  })

  it('العنوان الفارغ ⇒ اسم الشركة وحده (لا شرطة معلّقة)', () => {
    setStandalone(false)
    expect(withBrand('   ')).toBe(APP_TITLE_BRAND)
    expect(documentTitleFor('')).toBe(APP_TITLE_BRAND)
  })

  it('كل عنوان ناتج يحتوي اسم الشركة مرة واحدة على الأكثر في التبويب العادي', () => {
    setStandalone(false)
    for (const screen of ['تسجيل الدخول', 'البوابة العامة', 'تقرير مسار']) {
      const count = documentTitleFor(screen).split(APP_TITLE_BRAND).length - 1
      expect(count).toBe(1)
    }
  })
})

describe('applyDocumentTitle — الاستعادة بين الشاشات', () => {
  it('تضبط العنوان وتُعيد الحالة السابقة عند المغادرة', () => {
    setStandalone(true)
    document.title = 'الأصل'
    const restore = applyDocumentTitle('البوابة العامة')
    expect(document.title).toBe('البوابة العامة')
    restore()
    expect(document.title).toBe('الأصل')
  })

  it('لا تنهار في بيئة بلا document (SSR) — تُعيد دالة فارغة', () => {
    const original = globalThis.document
    // @ts-expect-error — محاكاة غياب document
    delete globalThis.document
    try {
      const restore = applyDocumentTitle('x')
      expect(typeof restore).toBe('function')
      expect(() => restore()).not.toThrow()
    } finally {
      globalThis.document = original
    }
  })
})
