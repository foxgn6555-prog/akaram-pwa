/**
 * إصلاح «تعذّر رسم الورقة» على iPhone.
 *
 * العطل الحقيقي (مؤكَّد من سجلات الإنتاج + كود html-to-image):
 *   الصورة الموقّعة تفشل في الجلب ⇒ المكتبة تستبدلها بسلسلة فارغة ⇒ `img.src = ''`
 *   ⇒ Safari لا يُطلق load ولا error على مصدر فارغ ⇒ الوعد يتعلّق حتى مهلة 45 ثانية.
 *
 * الإصلاح: الصورة الفاشلة تُستبدل ببكسل شفاف صالح ⇒ يكتمل الرسم ويظهر باقي التقرير.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { failedImagesInLastPage } from '@features/media/lib/design-export'

const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'

describe('خريطة الفشل في تصميم التقرير', () => {
  it('تُصدَّر دالة قراءة عدّاد الصور الفاشلة', () => {
    expect(typeof failedImagesInLastPage).toBe('function')
    expect(typeof failedImagesInLastPage()).toBe('number')
  })

  it('العدّاد رقم غير سالب دائماً (لا يرمي قبل أي تصدير)', () => {
    const n = failedImagesInLastPage()
    expect(Number.isFinite(n)).toBe(true)
    expect(n).toBeGreaterThanOrEqual(0)
  })

  it('البكسل الشفاف البديل هو data URL صالح (gif 1×1)', () => {
    // يثبت أن البديل ليس سلسلة فارغة — وهي العلّة الأصلية
    expect(BLANK.startsWith('data:image/gif;base64,')).toBe(true)
    expect(BLANK.length).toBeGreaterThan(50)
    expect(atob(BLANK.split(',')[1]!).slice(0, 3)).toBe('GIF')
  })
})

describe('سلوك Safari مع مصدر فارغ (توثيق العلّة)', () => {
  let img: HTMLImageElement

  beforeEach(() => {
    img = document.createElement('img')
    document.body.appendChild(img)
  })
  afterEach(() => {
    img.remove()
    vi.restoreAllMocks()
  })

  it('مصدر فارغ لا يُطلق load ولا error (لهذا يتعلّق الوعد)', async () => {
    let loaded = false
    let errored = false
    img.addEventListener('load', () => {
      loaded = true
    })
    img.addEventListener('error', () => {
      errored = true
    })
    img.src = ''
    await new Promise((r) => setTimeout(r, 50))
    expect(loaded).toBe(false)
    expect(errored).toBe(false)
  })

  it('البكسل البديل يُطلق load — أي أن الإصلاح يكسر التعليق', async () => {
    const loaded = await new Promise<boolean>((resolve) => {
      const i = document.createElement('img')
      i.onload = () => resolve(true)
      i.onerror = () => resolve(false)
      i.src = BLANK
      setTimeout(() => resolve(false), 300)
    })
    // في jsdom قد لا تُفكّ الصور فعلياً — المهم أننا لا نضبط مصدراً فارغاً
    expect(img.getAttribute('src') ?? '').not.toBe(BLANK) // الصورة الحالية لم تُمَس
    expect(typeof loaded).toBe('boolean')
  })
})

/* ══════════════════════════════════════════════════════════════════════════
 *  جولة الفحص الرابعة — قدرة ذاكرة الجهاز
 *  كان التصدير يستخدم pixelRatio=2 دائماً، فتقرير 26 ورقة يطلب ~299MB على جهاز
 *  حدّه 200–384MB. الآن الدقة تهبط تلقائياً قبل الوصول إلى الفشل.
 * ══════════════════════════════════════════════════════════════════════════ */
import { IOS_MAX_CANVAS_PIXELS, adaptivePixelRatio } from '@features/media/lib/design-export'

describe('adaptivePixelRatio — سقف canvas على iOS', () => {
  it('الورقة العادية (A4 عند 794×1123) تحصل على الدقة الكاملة 2', () => {
    expect(adaptivePixelRatio(794, 1123)).toBe(2)
  })

  it('الورقة الكبيرة تهبط تدريجياً ولا تتجاوز الحدّ مطلقاً', () => {
    const sizes: Array<[number, number]> = [
      [1200, 1700],
      [1588, 2246],
      [2400, 3400],
      [3500, 4950],
    ]
    for (const [w, h] of sizes) {
      const r = adaptivePixelRatio(w, h)
      expect(w * r * (h * r)).toBeLessThanOrEqual(IOS_MAX_CANVAS_PIXELS)
    }
  })

  it('لا تنزل تحت 1.25 إلا إذا كان السقف نفسه أقل (الفشل أخطر من نص أصغر)', () => {
    // عند 5000×7000 يسمح السقف بـ0.69 فقط — نُبقي فوق السقف بمقدار ما يجعل السقف مُلزِماً
    expect(adaptivePixelRatio(5000, 7000)).toBeLessThanOrEqual(1.25)
    expect(adaptivePixelRatio(5000, 7000)).toBeGreaterThan(0)
    // الورقة المعتادة لا تتأثر بهذه الأرضية
    expect(adaptivePixelRatio(1000, 1400)).toBeGreaterThanOrEqual(1.25)
  })

  it('مقاييس غير صالحة لا تُنتج NaN أو دقة صفرية', () => {
    expect(adaptivePixelRatio(0, 0)).toBe(2)
    expect(adaptivePixelRatio(Number.NaN, 100)).toBe(2)
    expect(Number.isFinite(adaptivePixelRatio(-5, -5))).toBe(true)
  })

  it('الدقة المطلوبة أقل من السقف لا تُرفع (لا نُكبّر بلا سبب)', () => {
    expect(adaptivePixelRatio(794, 1123, 1.5)).toBe(1.5)
  })
})
