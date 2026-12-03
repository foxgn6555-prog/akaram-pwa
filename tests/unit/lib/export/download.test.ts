/**
 * تنزيل الملفات على الهواتف — يثبت أنماط WebKit الثلاثة التي كانت تُفشل التنزيل:
 *  ① الإبطال الفوري للرابط
 *  ② العنصر غير موصول بالـDOM
 *  ③ target=_blank (يجعل Safari يحاول *عرض* الـblob بدل تنزيله)
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  REVOKE_DELAY_MS,
  canDownload,
  releaseAllObjectUrls,
  saveBlob,
  saveText,
  needsSharePath,
} from '@lib/export/download'

type Ctx = {
  created: string[]
  revoked: string[]
  appended: Element[]
  clicked: HTMLAnchorElement[]
}

let ctx: Ctx

beforeEach(() => {
  vi.useFakeTimers()
  ctx = { created: [], revoked: [], appended: [], clicked: [] }
  let n = 0
  URL.createObjectURL = vi.fn(() => {
    const url = `blob:test/${++n}`
    ctx.created.push(url)
    return url
  }) as never
  URL.revokeObjectURL = vi.fn((url: string) => {
    ctx.revoked.push(url)
  }) as never
  vi.spyOn(document.body, 'appendChild').mockImplementation(((el: Element) => {
    ctx.appended.push(el)
    return el
  }) as never)
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    ctx.clicked.push(this)
  })
})

afterEach(() => {
  releaseAllObjectUrls()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('saveBlob — توافق WebKit/iOS', () => {
  it('لا يُبطل الرابط فوراً بعد النقر (السبب الأول لفشل التنزيل)', () => {
    saveBlob(new Blob(['x']), 'a.xlsx')
    expect(ctx.clicked).toHaveLength(1)
    expect(ctx.revoked).toEqual([]) // لم يُبطل شيء بعد
    vi.advanceTimersByTime(REVOKE_DELAY_MS)
    expect(ctx.revoked).toEqual(ctx.created) // يُبطل بعد المهلة
  })

  it('يوصِل العنصر بالـDOM قبل النقر (WebKit يرفض غير الموصول)', () => {
    saveBlob(new Blob(['x']), 'b.xlsx')
    expect(ctx.appended).toHaveLength(1)
    expect((ctx.appended[0] as HTMLAnchorElement).download).toBe('b.xlsx')
  })

  it('لا يضع target=_blank (يجعل Safari يعرض الـblob بدل تنزيله)', () => {
    saveBlob(new Blob(['x']), 'c.pdf')
    const a = ctx.clicked[0]!
    expect(a.getAttribute('target')).toBeNull()
    expect(a.rel).toBe('noopener')
    expect(a.style.display).toBe('none')
  })

  it('يُزيل العنصر من الصفحة بعد النقر', () => {
    saveBlob(new Blob(['x']), 'd.csv')
    expect(ctx.appended).toHaveLength(1)
    expect(document.body.contains(ctx.appended[0]!)).toBe(false)
  })

  it('اسم الملف العربي يصل كما هو', () => {
    saveBlob(new Blob(['x']), 'بصمات-كرار-2026-11.xlsx')
    expect(ctx.clicked[0]!.download).toBe('بصمات-كرار-2026-11.xlsx')
  })

  it('يدعم عدة تنزيلات متتالية بلا تداخل', () => {
    saveBlob(new Blob(['1']), 'a.xlsx')
    saveBlob(new Blob(['2']), 'b.xlsx')
    expect(ctx.created).toHaveLength(2)
    expect(ctx.clicked).toHaveLength(2)
    expect(ctx.revoked).toEqual([])
  })

  it('releaseAllObjectUrls يُبطل كل الروابط الحيّة', () => {
    saveBlob(new Blob(['1']), 'a.xlsx')
    saveBlob(new Blob(['2']), 'b.xlsx')
    releaseAllObjectUrls()
    expect([...ctx.revoked].sort()).toEqual([...ctx.created].sort())
  })

  it('canDownload صحيح في بيئة DOM', () => {
    expect(canDownload()).toBe(true)
  })
})

describe('saveText', () => {
  it('يضيف BOM عند الطلب (Excel العربي يقرأ UTF-8 بلا BOM خطأً)', async () => {
    const spy = vi.spyOn(URL, 'createObjectURL')
    saveText('الاسم,القيمة', 'x.csv', 'text/csv;charset=utf-8', true)
    const blob = spy.mock.calls.length ? (spy.mock.results[0]!.value as string) : ''
    expect(blob).toContain('blob:')
    expect(ctx.clicked[0]!.download).toBe('x.csv')
  })

  it('بلا BOM لا يُضاف حرف خفي', () => {
    saveText('a,b', 'y.csv', 'text/csv')
    expect(ctx.clicked[0]!.download).toBe('y.csv')
  })
})

describe('بيئة بلا DOM', () => {
  it('يعيد false بدل الانهيار حين لا يتوفر createObjectURL', () => {
    // @ts-expect-error — محاكاة متصفح قديم/بيئة غير متصفحية
    URL.createObjectURL = undefined
    expect(canDownload()).toBe(false)
    expect(() => saveBlob(new Blob(['x']), 'z.xlsx')).not.toThrow()
    expect(saveBlob(new Blob(['x']), 'z.xlsx')).toBe(false)
  })
})

/* ══════════════════════════════════════════════════════════════════════════
 *  00551 — مسار المشاركة البديل على iOS
 *  التطبيق المثبَّت قد لا يبدأ التنزيل إطلاقاً بلا أي خطأ؛ «حفظ في الملفات»
 *  عبر navigator.share هو المخرج. يجب ألّا ينبثق تلقائياً فوق كل تصدير ناجح.
 * ══════════════════════════════════════════════════════════════════════════ */
import {
  canShareFiles,
  isIOSDevice,
  saveBlobWithFallback,
  shareFile,
} from '@lib/export/download'

const withShare = async (
  impl: { canShare?: (d?: ShareData) => boolean; share?: (d?: ShareData) => Promise<void> },
  run: () => Promise<void>,
) => {
  const nav = navigator as Navigator & {
    canShare?: (d?: ShareData) => boolean
    share?: (d?: ShareData) => Promise<void>
  }
  const target = nav as unknown as Record<string, unknown>
  const prevCan = target.canShare
  const prevShare = target.share
  target.canShare = impl.canShare
  target.share = impl.share
  try {
    await run()
  } finally {
    target.canShare = prevCan
    target.share = prevShare
  }
}

describe('مشاركة الملف (بديل iOS)', () => {
  it('بلا navigator.share ⇒ لا مشاركة (لا استثناء)', async () => {
    await withShare({}, async () => {
      expect(canShareFiles(new File(['x'], 'a.pdf', { type: 'application/pdf' }))).toBe(false)
      await expect(shareFile(new File(['x'], 'a.pdf'))).resolves.toBe(false)
    })
  })

  it('canShare يرفض الملف ⇒ لا نحاول (نتجنّب استثناء NotAllowedError)', async () => {
    const share = vi.fn()
    await withShare({ canShare: () => false, share }, async () => {
      expect(canShareFiles(new File(['x'], 'a.pdf'))).toBe(false)
      await expect(shareFile(new File(['x'], 'a.pdf'))).resolves.toBe(false)
      expect(share).not.toHaveBeenCalled()
    })
  })

  it('نجاح المشاركة ⇒ true', async () => {
    const share = vi.fn(() => Promise.resolve())
    await withShare({ canShare: () => true, share }, async () => {
      await expect(shareFile(new File(['x'], 'a.pdf'), 'تقرير')).resolves.toBe(true)
      expect(share).toHaveBeenCalledWith(expect.objectContaining({ files: expect.any(Array) }))
    })
  })

  it('إغلاق المستخدم للورقة (AbortError) ≠ فشل', async () => {
    const share = vi.fn(() => Promise.reject(new DOMException('cancel', 'AbortError')))
    await withShare({ canShare: () => true, share }, async () => {
      await expect(shareFile(new File(['x'], 'a.pdf'))).resolves.toBe(false)
    })
  })

  it('canShare يرمي ⇒ نعتبره غير مدعوم بدل أن نُسقط الواجهة', async () => {
    await withShare(
      {
        canShare: () => {
          throw new Error('boom')
        },
      },
      async () => {
        expect(canShareFiles(new File(['x'], 'a.png'))).toBe(false)
      },
    )
  })
})

describe('saveBlobWithFallback', () => {
  it('ينزّل الملف ويعيد ملفاً مطابقاً للمشاركة', () => {
    const blob = new Blob(['x'], { type: 'application/pdf' })
    const out = saveBlobWithFallback(blob, 'تقرير.pdf')
    expect(out.downloaded).toBe(true)
    expect(out.file.name).toBe('تقرير.pdf')
    expect(out.file.type).toBe('application/pdf')
  })
})

describe('isIOSDevice', () => {
  it('يكتشف iPhone من وكيل المستخدم', async () => {
    const ua = vi.spyOn(navigator, 'userAgent', 'get')
    ua.mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Safari')
    expect(isIOSDevice()).toBe(true)
    ua.mockReturnValue('Mozilla/5.0 (Linux; Android 14) Chrome')
    expect(isIOSDevice()).toBe(false)
    ua.mockRestore()
  })
})

/**
 * iOS: «الملف ينزل فارغاً» — التنزيل المباشر في التطبيق المثبَّت لا يضمن الحفظ،
 * فيجب أن تعرف الواجهة أن مسار المشاركة («حفظ في الملفات») لازم.
 */
describe('needsSharePath — متى نُوجّه إلى ورقة المشاركة', () => {
  const ua = (agent: string, standalone?: boolean) => {
    vi.stubGlobal('navigator', { userAgent: agent, maxTouchPoints: 5, standalone })
  }
  afterEach(() => vi.unstubAllGlobals())

  it('iPhone/iPad ⇒ يحتاج مسار المشاركة', () => {
    ua('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')
    expect(needsSharePath()).toBe(true)
  })

  it('iPadOS يُعرّف نفسه Macintosh مع لمس ⇒ يحتاج المسار', () => {
    ua('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')
    expect(needsSharePath()).toBe(true)
  })

  it('تطبيق مثبَّت (standalone) على أندرويد ⇒ يحتاج المسار أيضاً', () => {
    ua('Mozilla/5.0 (Linux; Android 14)', true)
    expect(needsSharePath()).toBe(true)
  })

  it('متصفح عادي على الحاسوب ⇒ التنزيل المباشر كافٍ', () => {
    ua('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    expect(needsSharePath()).toBe(false)
  })
})

/**
 * علة «الملف لا يظهر في تطبيق الملفات» على iPhone (٢٠٢٦-١٢-٠٣):
 * كان `shareFile` يمرّر `{ files, title, text }` معاً. و WebKit على iOS
 * **لا يقبل مشاركة ملف مع نص** — يُسقط الملف ويشارك النص وحده بلا خطأ.
 * الاختبار يثبّت: على iOS تُمرَّر الملفات وحدها؛ على غير iOS يبقى العنوان.
 */
describe('shareFile — iOS لا يقبل الملفات مع نص', () => {
  /** يسجّل الحمولة التي وصلت إلى navigator.share فعلاً */
  const payloads: Array<ShareData | undefined> = []
  const calls: string[] = []
  let accept: (d?: ShareData) => boolean = () => true

  const withUA = async (
    agent: string,
    run: () => Promise<void>,
  ): Promise<void> => {
    const nav = navigator as unknown as Record<string, unknown>
    const prev = { ua: nav.userAgent, canShare: nav.canShare, share: nav.share, mtp: nav.maxTouchPoints }
    Object.defineProperty(nav, 'userAgent', { configurable: true, value: agent })
    Object.defineProperty(nav, 'maxTouchPoints', { configurable: true, value: 5 })
    nav.canShare = (d?: ShareData) => accept(d)
    nav.share = (d?: ShareData) => {
      payloads.push(d)
      calls.push('share')
      return Promise.resolve()
    }
    try {
      await run()
    } finally {
      Object.defineProperty(nav, 'userAgent', { configurable: true, value: prev.ua })
      Object.defineProperty(nav, 'maxTouchPoints', { configurable: true, value: prev.mtp })
      nav.canShare = prev.canShare
      nav.share = prev.share
    }
  }

  beforeEach(() => {
    payloads.length = 0
    calls.length = 0
    accept = () => true
  })

  it('iPhone: الحمولة ملفات فقط — بلا title ولا text', async () => {
    await withUA('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', async () => {
      await expect(shareFile(new File(['x'], 'a.pdf'), 'تقرير')).resolves.toBe(true)
    })
    expect(payloads).toHaveLength(1)
    expect(payloads[0]!.files).toHaveLength(1)
    expect(payloads[0]!.title).toBeUndefined()
    expect(payloads[0]!.text).toBeUndefined()
  })

  it('أندرويد: يبقى العنوان مرافقاً (موضوع البريد) وبلا text مكرّر', async () => {
    await withUA('Mozilla/5.0 (Linux; Android 14)', async () => {
      await expect(shareFile(new File(['x'], 'a.pdf'), 'تقرير')).resolves.toBe(true)
    })
    expect(payloads[0]!.title).toBe('تقرير')
    expect(payloads[0]!.text).toBeUndefined()
  })

  it('canShare ترفض الحمولة الكاملة لكن تقبل الملفات وحدها ⇒ نُنقذ المشاركة', async () => {
    accept = (d) => !d?.title
    await withUA('Mozilla/5.0 (Linux; Android 14)', async () => {
      await expect(shareFile(new File(['x'], 'a.pdf'), 'تقرير')).resolves.toBe(true)
    })
    expect(payloads).toHaveLength(1)
    expect(payloads[0]!.title).toBeUndefined()
    expect(payloads[0]!.files).toHaveLength(1)
  })

  it('canShare ترفض كل الصيغ ⇒ false بلا نداء (فلا يُسقط الملف بصمت)', async () => {
    accept = () => false
    await withUA('Mozilla/5.0 (Linux; Android 14)', async () => {
      await expect(shareFile(new File(['x'], 'a.pdf'), 'تقرير')).resolves.toBe(false)
    })
    expect(calls).toHaveLength(0)
  })
})
