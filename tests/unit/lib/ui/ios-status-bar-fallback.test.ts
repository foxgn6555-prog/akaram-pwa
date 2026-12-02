/**
 * 00412 — حماية شريط الحالة على تطبيق iOS المثبّت.
 *
 * المستخدم اعترض صراحةً على أن إصلاحات سابقة «طالت الحاسوب وأندرويد بدل الآيفون»،
 * فجوهر هذه الحماية أنها **لا تعمل إلا على iOS المثبّت**. الاختبار يقيس ذلك:
 * لكل منصة أخرى يجب أن تبقى خصائص `html`/`body` كما كانت بالضبط.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyIosSurfaceFallback, __isStandaloneIos } from '@lib/ui/status-bar'

function setNav(props: { ua?: string; standalone?: boolean; platform?: string; touch?: number }) {
  Object.defineProperty(navigator, 'userAgent', {
    value: props.ua ?? 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
    configurable: true,
  })
  Object.defineProperty(navigator, 'platform', { value: props.platform ?? 'Win32', configurable: true })
  Object.defineProperty(navigator, 'maxTouchPoints', { value: props.touch ?? 0, configurable: true })
  Object.defineProperty(navigator, 'standalone', { value: props.standalone, configurable: true })
}

function setDisplayMode(matches: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: q.includes('standalone') ? matches : false,
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
const ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36'

afterEach(() => {
  vi.unstubAllGlobals()
  document.documentElement.style.removeProperty('background-color')
  document.body.style.removeProperty('background-color')
})

describe('applyIosSurfaceFallback — iOS المثبّت وحده', () => {
  it('❌ الحاسوب: لا يمسّ شيئاً', () => {
    setNav({ ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', platform: 'Win32' })
    setDisplayMode(true) // حتى لو ادّعى وضع standalone، ليس جهاز iOS
    expect(__isStandaloneIos()).toBe(false)

    applyIosSurfaceFallback()
    expect(document.documentElement.style.getPropertyValue('background-color')).toBe('')
    expect(document.body.style.getPropertyValue('background-color')).toBe('')
  })

  it('❌ أندرويد (متصفح عادي): لا يمسّ شيئاً', () => {
    setNav({ ua: ANDROID_UA, platform: 'Linux armv8l', touch: 5 })
    setDisplayMode(false)
    expect(__isStandaloneIos()).toBe(false)

    applyIosSurfaceFallback()
    expect(document.documentElement.style.getPropertyValue('background-color')).toBe('')
  })

  it('❌ أندرويد مثبّت (display-mode: standalone): لا يمسّ شيئاً — الشرط جهاز iOS', () => {
    setNav({ ua: ANDROID_UA, platform: 'Linux armv8l', touch: 5 })
    setDisplayMode(true)
    expect(__isStandaloneIos()).toBe(false)

    applyIosSurfaceFallback()
    expect(document.documentElement.style.getPropertyValue('background-color')).toBe('')
  })

  it('❌ آيفون في متصفح سفاري (غير مثبّت): لا يمسّ شيئاً — شريط المتصفح ليس شريطنا', () => {
    setNav({ ua: IPHONE_UA, platform: 'iPhone', standalone: undefined })
    setDisplayMode(false)
    expect(__isStandaloneIos()).toBe(false)
  })

  it('✅ آيفون مثبّت (navigator.standalone): يلوّن اللوحة بلون السطح', () => {
    setNav({ ua: IPHONE_UA, platform: 'iPhone', standalone: true })
    expect(__isStandaloneIos()).toBe(true)

    applyIosSurfaceFallback()
    expect(document.documentElement.style.backgroundColor).toBe('rgb(245, 248, 250)')
    expect(document.body.style.backgroundColor).toBe('rgb(245, 248, 250)')
  })

  it('✅ iPadOS 13+ (MacIntel + لمس) في وضع standalone', () => {
    setNav({ ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', touch: 5 })
    setDisplayMode(true)
    expect(__isStandaloneIos()).toBe(true)
  })

  it('يعيد الحالة السابقة تماماً عند التراجع (لا أثر باقٍ)', () => {
    setNav({ ua: IPHONE_UA, platform: 'iPhone', standalone: true })
    document.documentElement.style.setProperty('background-color', 'rgb(1, 2, 3)')

    const undo = applyIosSurfaceFallback()
    expect(document.documentElement.style.backgroundColor).toBe('rgb(245, 248, 250)')

    undo()
    expect(document.documentElement.style.backgroundColor).toBe('rgb(1, 2, 3)')
    expect(document.body.style.getPropertyValue('background-color')).toBe('')
  })

  it('لا يضيف وسم theme-color ثانياً ولا يغيّر الموجود', () => {
    setNav({ ua: IPHONE_UA, platform: 'iPhone', standalone: true })
    const meta = document.createElement('meta')
    meta.setAttribute('name', 'theme-color')
    meta.setAttribute('content', '#f5f8fa')
    document.head.appendChild(meta)

    applyIosSurfaceFallback()
    expect(document.head.querySelectorAll('meta[name="theme-color"]')).toHaveLength(1)
    expect(meta.getAttribute('content')).toBe('#f5f8fa')
    meta.remove()
  })
})
