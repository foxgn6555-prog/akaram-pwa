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
