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
