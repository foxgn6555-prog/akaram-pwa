/**
 * حُرّاس المهلة — يثبت أن نقاط الانتظار التي كانت «تعلّق» التصدير على iPhone
 * صارت تنتهي دائماً بنتيجة (نجاح أو رفض) بدل وعد معلّق للأبد.
 *
 * العطل المرجعي (§١١-ب في docs/rounds/mobile-pwa-audit-2026-11-24.md):
 *   `new Promise(r => canvas.toBlob(r))` — Safari لا يستدعي الـcallback إطلاقاً
 *   عند ضغط الذاكرة ⇒ التصدير يتجمّد بلا رسالة.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CANVAS_TO_BLOB_TIMEOUT_MS,
  TimeoutError,
  canvasToBlob,
  createImageBitmapSafe,
  isTimeout,
  readBlobAsDataUrl,
  safeDecode,
  withTimeout,
} from '@lib/async/withTimeout'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('withTimeout', () => {
  it('يمرّر النتيجة عند النجاح قبل المهلة', async () => {
    await expect(withTimeout(Promise.resolve(7), 1_000)).resolves.toBe(7)
  })

  it('يمرّر الرفض الأصلي كما هو (لا يحوّله إلى مهلة)', async () => {
    await expect(withTimeout(Promise.reject(new Error('BOOM')), 1_000)).rejects.toThrow('BOOM')
  })

  it('وعد لا يُحلّ ولا يُرفض ⇒ يُرفض بمهلة بدل التعليق الأبدي', async () => {
    vi.useFakeTimers()
    const never = new Promise<number>(() => undefined)
    const job = withTimeout(never, 500, 'TEST_TIMEOUT')
    const assertion = expect(job).rejects.toThrow('TEST_TIMEOUT')
    await vi.advanceTimersByTimeAsync(499)
    await vi.advanceTimersByTimeAsync(2)
    await assertion
  })

  it('الخطأ يحمل الوسم والمدة ويُعرَف بـ isTimeout', async () => {
    vi.useFakeTimers()
    const job = withTimeout(new Promise<void>(() => undefined), 10, {
      tag: 'PAGE_RENDER_TIMEOUT',
      message: 'رسالة عربية',
    })
    const caught = job.catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(20)
    const err = await caught
    expect(isTimeout(err)).toBe(true)
    expect(err).toBeInstanceOf(TimeoutError)
    expect((err as TimeoutError).tag).toBe('PAGE_RENDER_TIMEOUT')
    expect((err as Error).message).toBe('رسالة عربية')
    expect(isTimeout(new Error('x'))).toBe(false)
  })

  it('onTimeout يُستدعى مرة واحدة عند انتهاء المهلة (لتحرير الموارد)', async () => {
    vi.useFakeTimers()
    const onTimeout = vi.fn()
    const job = withTimeout(new Promise<void>(() => undefined), 10, { onTimeout })
    const assertion = expect(job).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(50)
    await assertion
    expect(onTimeout).toHaveBeenCalledTimes(1)
  })

  it('لا يُبلّغ عن المهلة إن وصلت النتيجة قبلها', async () => {
    vi.useFakeTimers()
    const onTimeout = vi.fn()
    const job = withTimeout(Promise.resolve('ok'), 1_000, { onTimeout })
    await vi.advanceTimersByTimeAsync(2_000)
    await expect(job).resolves.toBe('ok')
    expect(onTimeout).not.toHaveBeenCalled()
  })
})

describe('canvasToBlob — السبب القاطع لتعليق التصدير', () => {
  const fakeCanvas = (impl: (cb: (b: Blob | null) => void) => void) =>
    ({ toBlob: impl }) as unknown as HTMLCanvasElement

  it('يعيد الـBlob عند النجاح', async () => {
    const blob = new Blob(['x'], { type: 'image/jpeg' })
    const canvas = fakeCanvas((cb) => cb(blob))
    await expect(canvasToBlob(canvas)).resolves.toBe(blob)
  })

  it('callback يُستدعى بـnull ⇒ يرفض CANVAS_EMPTY (لا نجاح صامت)', async () => {
    const canvas = fakeCanvas((cb) => cb(null))
    await expect(canvasToBlob(canvas)).rejects.toThrow('CANVAS_EMPTY')
  })

  it('callback لا يُستدعى إطلاقاً (سلوك Safari) ⇒ مهلة بدل تعليق أبدي', async () => {
    vi.useFakeTimers()
    const canvas = fakeCanvas(() => undefined)
    const job = canvasToBlob(canvas)
    const assertion = expect(job).rejects.toBeInstanceOf(TimeoutError)
    await vi.advanceTimersByTimeAsync(CANVAS_TO_BLOB_TIMEOUT_MS + 10)
    await assertion
  })

  it('يفتح الـcallback نفسه (لا يصلّب نوع الصورة)', async () => {
    let seen: [string | undefined, number | undefined] = [undefined, undefined]
    const canvas = {
      toBlob: (cb: (b: Blob | null) => void, type?: string, quality?: number) => {
        seen = [type, quality]
        cb(new Blob(['x']))
      },
    } as unknown as HTMLCanvasElement
    await canvasToBlob(canvas, 'image/jpeg', 0.86)
    expect(seen).toEqual(['image/jpeg', 0.86])
  })
})

describe('safeDecode', () => {
  it('لا يرمي عندما لا يمكن فك ترميز الصورة', async () => {
    const img = { decode: () => Promise.reject(new Error('bad')) } as unknown as HTMLImageElement
    await expect(safeDecode(img)).resolves.toBeUndefined()
  })

  it('لا يرمي عندما يرفض decode() بشكل متزامن', async () => {
    const img = {
      decode: () => {
        throw new Error('sync')
      },
    } as unknown as HTMLImageElement
    await expect(safeDecode(img)).resolves.toBeUndefined()
  })

  it('وعد decode لا ينتهي ⇒ مهلة قصيرة ثم نكمل', async () => {
    vi.useFakeTimers()
    const img = { decode: () => new Promise<void>(() => undefined) } as unknown as HTMLImageElement
    const job = safeDecode(img, 100)
    await vi.advanceTimersByTimeAsync(150)
    await expect(job).resolves.toBeUndefined()
  })
})

describe('readBlobAsDataUrl', () => {
  it('يعيد null بدل التعليق عندما لا يُستدعى أي حدث', async () => {
    vi.useFakeTimers()
    // FileReader في jsdom يعمل فعلياً؛ نستبدله بنسخة «صامتة» تحاكي Safari
    const original = globalThis.FileReader
    class SilentReader {
      result: string | null = null
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      onabort: (() => void) | null = null
      readAsDataURL(): void {
        /* لا شيء — لا onload ولا onerror */
      }
    }
    ;(globalThis as { FileReader: unknown }).FileReader = SilentReader
    try {
      const job = readBlobAsDataUrl(new Blob(['x']), 200)
      await vi.advanceTimersByTimeAsync(300)
      await expect(job).resolves.toBeNull()
    } finally {
      ;(globalThis as { FileReader: unknown }).FileReader = original
    }
  })

  it('بلا مهلة عند الفشل الفوري لا يُعلّق (onabort يُغطّى)', async () => {
    const original = globalThis.FileReader
    class AbortReader {
      result: string | null = null
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      onabort: (() => void) | null = null
      readAsDataURL(): void {
        setTimeout(() => this.onabort?.(), 0)
      }
    }
    ;(globalThis as { FileReader: unknown }).FileReader = AbortReader
    try {
      await expect(readBlobAsDataUrl(new Blob(['x']), 500)).resolves.toBeNull()
    } finally {
      ;(globalThis as { FileReader: unknown }).FileReader = original
    }
  })
})

describe('createImageBitmapSafe', () => {
  it('يعيد null في بيئة لا تدعم createImageBitmap', async () => {
    const original = (globalThis as { createImageBitmap?: unknown }).createImageBitmap
    delete (globalThis as { createImageBitmap?: unknown }).createImageBitmap
    try {
      await expect(createImageBitmapSafe(new Blob(['x']))).resolves.toBeNull()
    } finally {
      ;(globalThis as { createImageBitmap?: unknown }).createImageBitmap = original
    }
  })

  it('يعيد null عند رفض فك الترميز (صورة HEIC تالفة)', async () => {
    const original = globalThis.createImageBitmap
    ;(globalThis as { createImageBitmap: unknown }).createImageBitmap = () =>
      Promise.reject(new Error('decode fail'))
    try {
      await expect(createImageBitmapSafe(new Blob(['x']))).resolves.toBeNull()
    } finally {
      ;(globalThis as { createImageBitmap?: unknown }).createImageBitmap = original
    }
  })

  it('وعد لا ينتهي ⇒ null بعد المهلة (لا تعليق لمسار الرفع)', async () => {
    vi.useFakeTimers()
    const original = globalThis.createImageBitmap
    ;(globalThis as { createImageBitmap: unknown }).createImageBitmap = () =>
      new Promise(() => undefined)
    try {
      const job = createImageBitmapSafe(new Blob(['x']), undefined, 100)
      await vi.advanceTimersByTimeAsync(150)
      await expect(job).resolves.toBeNull()
    } finally {
      ;(globalThis as { createImageBitmap?: unknown }).createImageBitmap = original
    }
  })
})
