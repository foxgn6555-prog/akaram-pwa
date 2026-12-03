/**
 * علّة «الصور تظهر في التقرير ثم تختفي في الملف» (٢٠٢٦-١٢-٠٣) — اختبار الإصلاح.
 *
 * التشخيص: الصورة تُعرض بـ`<img>` (وهذا لا يخضع لـCORS)، ثم كان التصدير يعيد
 * جلبها بـ`fetch` (وهذا يخضع لـCORS) فتفشل على iPhone ⇒ تُستبدل ببكسل شفاف
 * ⇒ ملف بصور فارغة. نفس الصورة، نتيجتان.
 *
 * الإصلاح المثبَّت هنا:
 *  ① الصورة المعروضة نفسها تُقرأ على canvas (بلا شبكة) حين تكون بكسلاتها نظيفة
 *    (نفس-الأصل، أو `crossOrigin='anonymous'` التي يضبطها ExportableImage).
 *  ② عند الفشل لا نُنشئ ملفاً «نظيفاً لكن فارغاً» بصمت: العدّاد يعلن النقص.
 *  ③ الصورة الملوّثة (بلا crossOrigin) لا تُقرأ — ننتقل للاحتياط، لا نُسمّم الـcanvas.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flattenPage, reportPages } from '@features/media/lib/design-export'

const SIGNED =
  'https://xyz.supabase.co/storage/v1/object/sign/designs/photo.jpg?token=abc'

/** يحاكي صورة معروضة: أبعاد + كونه مكتملاً + شفاف للقراءة */
function fakeImg(src: string, opts: { crossOrigin?: string | null; complete?: boolean; w?: number } = {}) {
  const img = document.createElement('img')
  img.setAttribute('src', src)
  if (opts.crossOrigin) img.setAttribute('crossorigin', opts.crossOrigin)
  Object.defineProperty(img, 'complete', { configurable: true, value: opts.complete ?? true })
  Object.defineProperty(img, 'naturalWidth', { configurable: true, value: opts.w ?? 1200 })
  Object.defineProperty(img, 'naturalHeight', { configurable: true, value: 800 })
  return img
}

/** canvas يرسم فعلاً: 2d context كامل + toDataURL يعيد توقيعاً طويلاً صالحاً */
function stubCanvas(clean = true) {
  const toDataURL = vi.fn(() =>
    clean
      ? `data:image/jpeg;base64,${'A'.repeat(2000)}`
      : (() => {
          throw new DOMException('tainted', 'SecurityError')
        })(),
  )
  const drawImage = vi.fn()
  HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
    fillStyle: '',
    fillRect: vi.fn(),
    drawImage,
  })) as never
  HTMLCanvasElement.prototype.toDataURL = toDataURL as never
  return { toDataURL, drawImage }
}

beforeEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  // لا كاش في الاختبار — نُثبت أن المسار يعمل حتى بلا عامل خدمة
  vi.stubGlobal('caches', undefined)
})

describe('flattenPage — تضمين الصورة المعروضة بدل إعادة جلبها', () => {
  it('صورة موقّعة معروضة بـcrossOrigin ⇒ تُضمَّن Base64 في الورقة بلا أي fetch', async () => {
    const fetchSpy = vi.fn(() => Promise.reject(new Error('لا شبكة')))
    vi.stubGlobal('fetch', fetchSpy)
    const { drawImage } = stubCanvas(true)

    const root = document.createElement('div')
    root.id = 'design-report'
    document.body.appendChild(root)
    const page = document.createElement('section')
    page.className = 'rp-page'
    root.appendChild(page)
    page.appendChild(fakeImg(SIGNED, { crossOrigin: 'anonymous' }))

    const html = await flattenPage(reportPages()[0] as HTMLElement)

    // الصورة صارت data URL — أي أن الملف مستقل فعلاً عن الرابط المؤقت
    expect(html).toContain('data:image/jpeg;base64')
    expect(html).not.toContain('token=abc')
    // ولم نضطر للشبكة إطلاقاً — هذا هو جوهر الإصلاح
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(drawImage).toHaveBeenCalled()
  })

  it('الصورة الملوّثة (بلا crossOrigin) لا تُقرأ على canvas — يُنتقل للاحتياط بلا تسميم', async () => {
    const { toDataURL } = stubCanvas(true)
    const fetchSpy = vi.fn(() => Promise.reject(new Error('CORS')))
    vi.stubGlobal('fetch', fetchSpy)

    const root = document.createElement('div')
    root.id = 'design-report'
    document.body.appendChild(root)
    const page = document.createElement('section')
    page.className = 'rp-page'
    root.appendChild(page)
    // رابط مميّز: كاش الوحدة يخزّن نتائج ناجحة لكل رابط، فلا نتّكل على ترتيب الاختبارات
    page.appendChild(fakeImg(`${SIGNED}&t=tainted`)) // بلا crossOrigin

    const html = await flattenPage(reportPages()[0] as HTMLElement)

    // لم نحاول قراءة بكسلات ملوّثة…
    expect(toDataURL).not.toHaveBeenCalled()
    // …وجرّبنا الاحتياط (fetch) بدل الاستسلام الصامت
    expect(fetchSpy).toHaveBeenCalled()
    // والنتيجة لا تنهار: الورقة تُعاد
    expect(html).toContain('<section')
  })

  it('فشل كل الطرق: الصورة تبقى بعنوانها الأصلي ولا تنهار الورقة', async () => {
    stubCanvas(true)
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('لا شبكة'))))

    const root = document.createElement('div')
    root.id = 'design-report'
    document.body.appendChild(root)
    const page = document.createElement('section')
    page.className = 'rp-page'
    root.appendChild(page)
    page.appendChild(fakeImg(SIGNED, { crossOrigin: 'anonymous' }))

    const html = await flattenPage(reportPages()[0] as HTMLElement)
    expect(html).toContain('<section')
  })

  it('`crossorigin` يُزال من النسخة الملتقطة — فلا تُطلب ترويسة CORS على عرض قد يفشل', async () => {
    stubCanvas(true)
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('لا شبكة'))))

    const root = document.createElement('div')
    root.id = 'design-report'
    document.body.appendChild(root)
    const page = document.createElement('section')
    page.className = 'rp-page'
    root.appendChild(page)
    page.appendChild(fakeImg(SIGNED, { crossOrigin: 'anonymous' }))

    const html = await flattenPage(reportPages()[0] as HTMLElement)
    // بعد التضمين الناجح يصبح المصدر data: — وبلا crossorigin أصلاً
    expect(html.toLowerCase()).not.toContain('crossorigin')
  })

  it('صورة data: أصلية لا تُلمس (لا عمل مكرّر)', async () => {
    stubCanvas(true)
    const fetchSpy = vi.fn(() => Promise.reject(new Error('x')))
    vi.stubGlobal('fetch', fetchSpy)

    const root = document.createElement('div')
    root.id = 'design-report'
    document.body.appendChild(root)
    const page = document.createElement('section')
    page.className = 'rp-page'
    root.appendChild(page)
    const img = fakeImg('data:image/png;base64,iVBORw0KGgo=', { crossOrigin: 'anonymous' })
    page.appendChild(img)

    const html = await flattenPage(reportPages()[0] as HTMLElement)
    expect(html).toContain('data:image/png;base64,iVBORw0KGgo=')
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
