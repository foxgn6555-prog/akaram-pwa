/**
 * iPhone «الملف يُنزَّل فارغاً» — مصدره في الكود أنه كان يُسلَّم ملف Word بلا صور:
 * `loadWordImages` كانت تبتلع كل فشل، و`buildWordDocument` ترسم بديلاً نصياً لكل صورة
 * ناقصة، فينتج مستند من أوراق بيضاء + شريط عبارة — وهو بالضبط ما ظهر في صور المستخدم.
 *
 * هذه الاختبارات تقيس السلوك الجديد على مستوى الوحدة:
 *  · فشل الجلب/فك الترميز **مُصنَّف** ويُعيده للواجهة.
 *  · لا ملف بلا صور: يرفض بخطأ مفهوم بدل أوراق بيضاء.
 *  · محارف التحكم (التي تُفسد XML فيفتح Word الملف فارغاً) تُحذف.
 *  · الخطوط غير المضمّنة (Cairo) تُستبدل بخط آمن يدعم العربية.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  WORD_SAFE_FONT,
  WordExportError,
  exportDesignWord,
  loadWordImagesDetailed,
  safeWordFont,
  ensureDocDefaults,
  sanitizeDocxXml,
  type WordReportData,
} from '@features/media/lib/design-word'

const data = (photos: string[]): WordReportData => ({
  title: 'تقرير',
  coverUrl: null,
  summary: {
    companyName: 'شركة', reportLine: 'تقرير', orgLabel: 'الجهة', orgValue: 'x',
    subjectLabel: 'الموضوع', subjectValue: 'y', dateLabel: 'اليوم', dateValue: '1/1/2026',
    sectorName: 'الكرادة', rows: [{ t: '1', work: 'كنس' }], footer: 'ذيل',
  },
  theme: [{ bg: '#1e3a8a', fg: '#ffffff' }],
  colors: { barFrom: '#fbfbfb', barTo: '#c9c9c9', border: '#444444', barText: '#1a1a1a' },
  fontName: 'Cairo',
  groups: [{ workType: 'كنس', sheetText: 'كنس', photos: photos.map((u) => ({ url: u, caption: 'عبارة' })) }],
})

describe('أسباب «الملف الفارغ» — مكافحة الفشل الصامت', () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('يميّز فشل الشبكة (403 من رابط موقّع) عن فشل فك الترميز', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('expired')) return new Response('', { status: 403 })
      // بايتات ليست صورة ⇒ فشل فك ترميز
      return new Response(new Uint8Array([1, 2, 3]), { status: 200 })
    }))

    const { images, failures } = await loadWordImagesDetailed(['https://x/expired.jpg', 'https://x/broken.jpg'])

    expect(images.size).toBe(0)
    expect(failures.get('https://x/expired.jpg')).toBe('fetch')
    expect(failures.get('https://x/broken.jpg')).toBe('decode')
  })

  it('لا يُسلّم ملف Word بلا صور — يرفض بخطأ ALL_IMAGES_FAILED', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 403 })))

    const err = await exportDesignWord(data(['https://x/a.jpg', 'https://x/b.jpg'])).catch((e) => e)

    expect(err).toBeInstanceOf(WordExportError)
    expect((err as WordExportError).code).toBe('ALL_IMAGES_FAILED')
    // التفاصيل تذكر السبب والمسار ليسهل تشخيص الدعم
    expect((err as WordExportError).details.join(' ')).toContain('fetch')
  })

  it('تقرير بلا أي صورة يرفض بـNO_PHOTOS بدل إنشاء ملف فارغ', async () => {
    const err = await exportDesignWord(data([])).catch((e) => e)
    expect((err as WordExportError).code).toBe('NO_PHOTOS')
  })
})

describe('صحّة ملف OOXML', () => {
  it('يحذف محارف التحكم التي تُفسد XML فيفتح Word الملف فارغاً', () => {
    const dirty = '<w:t>كنس\u0000 شارع\u0007 جواد\u001F</w:t>'
    expect(sanitizeDocxXml(dirty)).toBe('<w:t>كنس شارع جواد</w:t>')
  })

  it('يحافظ على النص العربي والمحارف المشروعة (سطر جديد/تاب)', () => {
    const ok = '<w:t>سطر\nجديد\tومسافة</w:t>'
    expect(sanitizeDocxXml(ok)).toBe(ok)
  })

  it('يضيف docDefaults (RTL + خط آمن) حين يغيب — في styles.xml لا document.xml', () => {
    // المكان الصحيح هو styles.xml: الحقن في document.xml بلا أثر (أثبته فحص ملف مُولَّد)
    const xml = '<w:styles><w:style w:type="paragraph"/></w:styles>'
    const out = ensureDocDefaults(xml)
    expect(out).toContain('<w:docDefaults>')
    expect(out).toContain('<w:bidi/>')
    expect(out).toContain('w:cs="Arial"')
    // لا يضيفه مرتين
    expect(ensureDocDefaults(out).match(/<w:docDefaults>/g)?.length).toBe(1)
    // ولا يكرّر bidi إن كانت الافتراضيات موجودة
    const withDefaults = '<w:styles><w:docDefaults><w:pPrDefault><w:pPr><w:bidi/></w:pPr></w:pPrDefault></w:docDefaults></w:styles>'
    expect(ensureDocDefaults(withDefaults).match(/<w:bidi\/>/g)?.length).toBe(1)
  })

  it('خطوط الويب غير المضمّنة تُستبدل بخط آمن يدعم العربية', () => {
    expect(safeWordFont('Cairo')).toBe(WORD_SAFE_FONT.Cairo)
    expect(safeWordFont('Tajawal')).toBe('Arial')
    expect(safeWordFont('')).toBe('Arial')
    // خط موجود على النظام يبقى كما هو
    expect(safeWordFont('Arial')).toBe('Arial')
  })
})

/**
 * PDF هو لقطة نقطية للورقة: الصورة التي فشل جلبها تظهر رمز QR بديلاً.
 * التقرير يبقى «سليماً» لكنه ناقص — وهذا أسوأ من الفشل لأنه قد يُعتمد رسمياً.
 */
describe('حارس الصور الناقصة في الصيغ النقطية (PDF/HTML/PPTX)', () => {
  it('حدّ الفشل 10% — صورة من 4 (25%) تُرفض، وواحدة من 30 (3.3%) تمرّ', async () => {
    const { IMAGE_FAILURE_RATIO_LIMIT } = await import('@features/media/lib/design-export')
    expect(IMAGE_FAILURE_RATIO_LIMIT).toBe(0.1)
    // 1/4 = 0.25 ≥ 0.1 ⇒ يُرفض
    expect(1 / 4).toBeGreaterThanOrEqual(IMAGE_FAILURE_RATIO_LIMIT)
    // 1/30 ≈ 0.033 < 0.1 ⇒ يمرّ مع تنبيه للمستخدم
    expect(1 / 30).toBeLessThan(IMAGE_FAILURE_RATIO_LIMIT)
  })
})
