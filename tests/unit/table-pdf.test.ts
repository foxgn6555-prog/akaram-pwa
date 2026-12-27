/**
 * اختبار منطق PDF الجدولي — بلا canvas (بيئة jsdom لا ترسم).
 *
 * ## ما نحميه
 * منطقان رياضيان يُخطئان بصمت: توزيع عرض الأعمدة، وتقطيع الصفحات.
 *   · نسبة خاطئة ⇒ جدول منكمش في نصف الصفحة أو أعمدة تُقصّ خارجها
 *   · تقطيع خاطئ ⇒ صفحة أخيرة فارغة أو صفوف مفقودة في ملف رسمي
 *
 * الرسم نفسه (canvas) لا يُختبر هنا — يُختبر بصرياً. لكن كل قرار رقمي
 * يُتّخذ قبله يُختبر، وهذا ما يكسر التقارير فعلاً.
 */
import { describe, expect, it } from 'vitest'
import {
  cellText,
  chunkRows,
  columnWidths,
  ellipsize,
  pageSlices,
  textAnchor,
} from '@lib/export/table-pdf'

describe('cellText — العرض الموحّد للفراغ', () => {
  it('الفراغات الثلاثة كلها «—» لا فراغ صامت', () => {
    expect(cellText(null)).toBe('—')
    expect(cellText(undefined)).toBe('—')
    expect(cellText('')).toBe('—')
  })

  it('الصفر قيمة لا فراغ', () => {
    // ⚠ `0` فalsy — لو استُخدم `if (!v)` لظهرت «—» بدل صفر زيارة
    expect(cellText(0)).toBe('0')
  })

  it('الأرقام تُحوَّل نصاً بلا تنسيق مفاجئ', () => {
    expect(cellText(42)).toBe('42')
    expect(cellText('٣٠١')).toBe('٣٠١')
  })
})

describe('columnWidths — التوزيع على عرض الورقة', () => {
  it('المجموع يساوي عرض الجدول دائماً', () => {
    const widths = columnWidths([{ width: 10 }, { width: 30 }, { width: 60 }])
    const sum = widths.reduce((a, b) => a + b, 0)
    expect(Math.round(sum)).toBe(1180)
  })

  it('النسب محفوظة — العمود الأعرض يبقى الأعرض', () => {
    const [narrow, wide] = columnWidths([{ width: 25 }, { width: 75 }])
    expect(wide!).toBeGreaterThan(narrow!)
    expect(wide! / narrow!).toBeCloseTo(3, 5)
  })

  it('عمود بلا عرض يأخذ الافتراضي 100 لا صفراً', () => {
    // عمود بعرض صفر يعني عموداً غير مرئي — أسوأ من عدم تحديد العرض
    const widths = columnWidths([{}, {}])
    expect(widths[0]).toBeGreaterThan(0)
    expect(widths[0]).toBeCloseTo(widths[1]!)
  })

  it('قائمة فارغة لا تُنتج NaN ولا تنفجر', () => {
    expect(columnWidths([])).toEqual([])
  })

  it('كل الأعمدة بعرض صفر لا تُنتج NaN', () => {
    const widths = columnWidths([{ width: 0 }, { width: 0 }])
    for (const w of widths) {
      expect(Number.isFinite(w)).toBe(true)
      expect(w).toBeGreaterThan(0)
    }
  })

  it('عرض ورقة مخصّص يُحترم', () => {
    const widths = columnWidths([{ width: 50 }, { width: 50 }], 800)
    expect(widths.reduce((a, b) => a + b, 0)).toBeCloseTo(800, 5)
  })
})

describe('pageSlices — تقطيع الصفحات', () => {
  it('ورقة قصيرة = صفحة واحدة كاملة', () => {
    const slices = pageSlices(200, 1236)
    expect(slices).toHaveLength(1)
    expect(slices[0]?.y0).toBe(0)
    expect(slices[0]?.h).toBe(200)
  })

  it('الصفحات تغطي كامل الارتفاع بلا فجوة ولا تداخل', () => {
    const slices = pageSlices(5000, 1236)
    expect(slices.length).toBeGreaterThan(1)
    // لا فجوة: كل شريحة تبدأ حيث انتهت السابقة
    for (let i = 1; i < slices.length; i += 1) {
      const prev = slices[i - 1]!
      expect(slices[i]!.y0).toBeCloseTo(prev.y0 + prev.h, 6)
    }
  })

  it('مجموع الارتفاعات = ارتفاع الورقة (لا صفّ يضيع)', () => {
    const height = 4321
    const slices = pageSlices(height, 1236)
    const sum = slices.reduce((a, s) => a + s.h, 0)
    expect(sum).toBeCloseTo(height, 6)
  })

  it('الصفحة الأخيرة لا تتجاوز الارتفاع المتاح', () => {
    const height = 4321
    const slices = pageSlices(height, 1236)
    const last = slices[slices.length - 1]!
    expect(last.h).toBeLessThanOrEqual(height - last.y0 + 1e-9)
  })

  it('ارتفاع صفر لا ينفجر ويُنتج صفحة واحدة', () => {
    const slices = pageSlices(0, 1236)
    expect(slices).toHaveLength(1)
  })
})

describe('chunkRows — تقطيع تقرير كبير إلى صفحات محدودة الارتفاع', () => {
  it('يحافظ على كل الصفوف وترتيبها دون تكرار أو فقد', () => {
    const rows = Array.from({ length: 53 }, (_, index) => index)
    const chunks = chunkRows(rows, 20)
    expect(chunks.map((chunk) => chunk.length)).toEqual([20, 20, 13])
    expect(chunks.flat()).toEqual(rows)
  })

  it('يضمن حجماً أدنى موجباً عند إدخال حد غير صالح', () => {
    expect(chunkRows([1, 2, 3], 0)).toEqual([[1], [2], [3]])
  })
})

/**
 * مسارات إضافية في بناء الجدول — بلا canvas.
 *
 * `buildTablePdf` ترفض المدخل الفارغ **قبل** لمس canvas، وهذا فحص حقيقي:
 * لو رُفض بعد الرسم لكان المستخدم ينتظر طويلاً ليرى «لا بيانات».
 */
describe('buildTablePdf — الرفض المبكر', () => {
  it('يرفض الصفوف الفارغة برسالة صريحة لا بانهيار', async () => {
    const { buildTablePdf } = await import('@lib/export/table-pdf')
    await expect(
      buildTablePdf({
        title: 'ت',
        columns: [{ header: 'أ', key: 'a' }],
        rows: [],
        fileName: 'x.pdf',
      }),
    ).rejects.toThrow(/PDF_EMPTY/)
  })

  it('يرفض قبل لمس canvas — لا استثناء رسم غامض', async () => {
    const { buildTablePdf } = await import('@lib/export/table-pdf')
    const err = await buildTablePdf({
      title: 'ت',
      columns: [],
      rows: [],
      fileName: 'x.pdf',
    }).catch((e: unknown) => e as Error)
    expect(err).toBeInstanceOf(Error)
    expect((err as Error).message).toContain('PDF_EMPTY')
  })
})

describe('ترويسة الورقة — أنواع الأعمدة', () => {
  it('العرض والترويسة يُقبلان كما هما لكل محاذاة', async () => {
    const { columnWidths } = await import('@lib/export/table-pdf')
    // المحاذاة لا تؤثر على العرض — تُدار في الرسم، والعرض يجب أن يبقى ثابتاً
    const a = columnWidths([{ width: 20 }, { width: 80 }])
    expect(a).toHaveLength(2)
    expect(a[1]!).toBeGreaterThan(a[0]!)
  })
})

describe('textAnchor — موضع النص بحسب المحاذاة', () => {
  it('اليمين يلتصق بالحافة اليمنى للخلية', () => {
    const a = textAnchor('right', 100, 50)
    expect(a.textAlign).toBe('right')
    expect(a.tx).toBe(146) // 100 + 50 − 4 هامش
  })

  it('اليسار يلتصق بالحافة اليسرى بهامش صغير', () => {
    const a = textAnchor('left', 100, 50)
    expect(a.textAlign).toBe('left')
    expect(a.tx).toBe(104)
  })

  it('المركز = منتصف الخلية بالضبط', () => {
    for (const align of ['center', undefined] as const) {
      const a = textAnchor(align, 100, 50)
      expect(a.textAlign).toBe('center')
      expect(a.tx).toBe(125)
    }
  })
})

describe('ellipsize — القصر بلا قطع أعمى', () => {
  /** مقياس وهمي: كل حرف 10px — يجعل الحساب قابلاً للتنبؤ */
  const measure = (t: string) => t.length * 10

  it('النص القصير يمرّ كما هو', () => {
    expect(ellipsize('زقاق', 100, measure)).toBe('زقاق')
  })

  it('النص الطويل يُقصّ ويُعلَّم بـ«…»', () => {
    const out = ellipsize('زقاق طويل جداً جداً', 100, measure)
    expect(out.endsWith('…')).toBe(true)
    expect(measure(out)).toBeLessThanOrEqual(100)
  })

  it('لا يُنتج نصاً فارغاً أبداً — حرف واحد على الأقل', () => {
    // عرض ضيّق جداً لا يجوز أن يُخرج «…» وحدها بلا معنى
    expect(ellipsize('زقاق', 1, measure).length).toBeGreaterThan(0)
  })

  it('النص الفارغ لا ينفجر', () => {
    expect(ellipsize('', 100, measure)).toBe('')
  })

  it('العرض الكافي يمنع أي قص', () => {
    const text = 'محمد علي حسن'
    expect(ellipsize(text, 10_000, measure)).toBe(text)
  })
})
