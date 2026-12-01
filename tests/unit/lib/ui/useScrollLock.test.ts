/**
 * قفل تمرير الخلفية — كان 74 من 76 طبقة `fixed inset-0` بلا قفل،
 * فيتحرك المحتوى خلف النافذة عند السحب بالإصبع (أسوأ على iOS).
 */
import { afterEach, describe, expect, it } from 'vitest'
import { renderHook } from '@testing-library/react'
import { __scrollLockState, useScrollLock } from '@lib/ui/useScrollLock'

const reset = () => {
  document.body.style.overflow = ''
  document.body.style.position = ''
  document.body.style.top = ''
  document.body.style.width = ''
}

afterEach(reset)

describe('useScrollLock', () => {
  it('يقفل overflow عند الفتح ويُعيده عند الإغلاق', () => {
    const { unmount } = renderHook(() => useScrollLock(true))
    expect(document.body.style.overflow).toBe('hidden')
    unmount()
    expect(document.body.style.overflow).toBe('')
  })

  it('لا يقفل شيئاً حين يكون مغلقاً', () => {
    renderHook(() => useScrollLock(false))
    expect(document.body.style.overflow).toBe('')
    expect(__scrollLockState().locked).toBe(false)
  })

  it('طبقتان متداخلتان: القفل يبقى حتى إغلاق الأخيرة (لا يُفتح بينهما)', () => {
    const a = renderHook(() => useScrollLock(true))
    const b = renderHook(() => useScrollLock(true))
    expect(__scrollLockState().count).toBe(2)
    a.unmount()
    // الطبقة الثانية ما زالت مفتوحة ⇒ القفل قائم
    expect(document.body.style.overflow).toBe('hidden')
    b.unmount()
    expect(document.body.style.overflow).toBe('')
  })

  it('يعيد كل الأنماط الأصلية لا قيمة ثابتة', () => {
    document.body.style.overflow = 'auto'
    const { unmount } = renderHook(() => useScrollLock(true))
    expect(document.body.style.overflow).toBe('hidden')
    unmount()
    expect(document.body.style.overflow).toBe('auto')
  })

  it('العدّاد لا يصير سالباً عند إغلاق غير مسبوق بفتح', () => {
    const { unmount } = renderHook(() => useScrollLock(true))
    unmount()
    unmount()
    expect(__scrollLockState().count).toBe(0)
  })
})
