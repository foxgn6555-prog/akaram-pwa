/**
 * حارس «ورقة بيضاء» — يثبت أن التصدير لم يعد يُسلّم ملفاً فارغاً بصمت.
 *
 * بلاغ المستخدم (٢٠٢٦-١٢-٠٣): التصدير يُفتح **مباشرة** في العارض فيظهر فارغاً،
 * ثم يُشارَك على واتساب ويُفتح على جهاز آخر فيبقى فارغاً — أي أن الملف نفسه
 * فارغ. ولم يكن في المسار أي قياس لـ«هل رسمت الورقة شيئاً؟».
 *
 * الاختبار يثبت الأمرين معاً:
 *  ① الورقة البيضاء تُرفض (فلا يُسلَّم ملف فارغ).
 *  ② الورقة الحقيقية **لا تُرفض** — وهذا هو الشرط الحاكم: لا كسر لوظيفة قائمة.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BLANK_PAGE_PIXEL_RATIO,
  assertPageNotBlank,
  isBlankCanvas,
  lastInkRatio,
} from '@features/media/lib/design-export'

const W = 100
const H = 100

/**
 * canvas وهمي: `getImageData` يُرجع بكسلاً واحداً في كل مرة، وقيمته تحدّدها
 * الدالة `pixel(x, y)`. كافٍ لقياس نسبي دقيق بلا متصفح حقيقي.
 */
function canvasWith(pixel: (x: number, y: number) => [number, number, number]) {
  const canvas = {
    width: W,
    height: H,
    getContext: () => ({
      getImageData: (x: number, y: number) => {
        const [r, g, b] = pixel(x, y)
        return { data: [r, g, b, 255] }
      },
    }),
  } as unknown as HTMLCanvasElement
  return canvas
}

const WHITE = canvasWith(() => [255, 255, 255])

/** تقرير حقيقي: نص أسود في جزء، ورأس ملوّن في جزء */
const REAL_REPORT = canvasWith((x, y) => {
  if (y < 10) return [0, 95, 141] // شريط الرأس الأزرق
  if (x % 7 === 0 && y % 11 === 0) return [17, 17, 17] // نص أسود متفرّق
  return [255, 255, 255]
})

/** ورقة فيها نص خفيف فقط — أسوأ حالة واقعية */
const LIGHT_TEXT = canvasWith((x, y) => (x === 3 && y > 20 && y < 80 ? [120, 120, 120] : [255, 255, 255]))

beforeEach(() => {
  vi.restoreAllMocks()
})

describe('isBlankCanvas — قياس البكسلات لا الافتراض', () => {
  it('ورقة بيضاء تماماً ⇒ فارغة', () => {
    expect(isBlankCanvas(WHITE)).toBe(true)
    expect(lastInkRatio()).toBe(0)
  })

  it('ورقة تقرير حقيقية (رأس ملوّن + نص) ⇒ ليست فارغة', () => {
    expect(isBlankCanvas(REAL_REPORT)).toBe(false)
    expect(lastInkRatio()).toBeGreaterThan(BLANK_PAGE_PIXEL_RATIO)
  })

  it('نص خفيف رمادي ⇒ ليست فارغة (لا نرفض تقريراً باهت الألوان)', () => {
    expect(isBlankCanvas(LIGHT_TEXT)).toBe(false)
  })

  it('canvas بلا أبعاد ⇒ فارغة (فشل ذاكرة معروف على iOS)', () => {
    const zero = { width: 0, height: 0, getContext: () => ({}) } as unknown as HTMLCanvasElement
    expect(isBlankCanvas(zero)).toBe(true)
  })

  it('canvas مسموم/غير قابل للقراءة ⇒ **ليست** فارغة (لا نمنع تصديراً سليماً بالشك)', () => {
    const tainted = {
      width: W,
      height: H,
      getContext: () => ({
        getImageData: () => {
          throw new DOMException('tainted', 'SecurityError')
        },
      }),
    } as unknown as HTMLCanvasElement
    expect(isBlankCanvas(tainted)).toBe(false)
  })
})

describe('assertPageNotBlank — رسالة صريحة بدل ملف فارغ', () => {
  it('الورقة البيضاء ترمي بخطأ يحمل رقم الورقة', () => {
    expect(() => assertPageNotBlank(WHITE, 4)).toThrow('BLANK_PAGE:5')
  })

  it('الورقة الحقيقية تمرّ بلا استثناء', () => {
    expect(() => assertPageNotBlank(REAL_REPORT, 0)).not.toThrow()
  })
})
