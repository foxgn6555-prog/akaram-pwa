import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'

const h = vi.hoisted(() => ({ sync: vi.fn() }))
vi.mock('@sdk/gps-lvn.sdk', () => ({ gpsLvn: { sync: h.sync } }))

import { useGpsAutoSync } from '@features/gps-lvn/hooks'

const wrap = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  )
}

describe('00377-I — مزامنة GPS التلقائية', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    h.sync.mockReset()
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
  })
  afterEach(() => vi.useRealTimers())

  it('تتوقف نهائياً عند 403 بدل محاولة كل ثانية', async () => {
    h.sync.mockRejectedValue(Object.assign(new Error('GPS_SYNC_FORBIDDEN'), { code: 'GPS_SYNC_FORBIDDEN', status: 403 }))
    const { result } = renderHook(() => useGpsAutoSync(true), { wrapper: wrap() })

    await act(async () => { await vi.advanceTimersByTimeAsync(6_000) })
    const afterFirst = h.sync.mock.calls.length
    expect(afterFirst).toBeGreaterThan(0)
    expect(result.current.blocked).toBe('forbidden')

    // ٣٠ ثانية إضافية — لا محاولة واحدة
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
    expect(h.sync.mock.calls.length).toBe(afterFirst)
  })

  it('تتوقف عند 401 (جلسة ميتة) وتعطي سبباً مختلفاً عن الدور', async () => {
    h.sync.mockRejectedValue(Object.assign(new Error('LVN_SESSION_INVALID'), { code: 'LVN_SESSION_INVALID', status: 401 }))
    const { result } = renderHook(() => useGpsAutoSync(true), { wrapper: wrap() })
    await act(async () => { await vi.advanceTimersByTimeAsync(6_000) })
    expect(result.current.blocked).toBe('session')
  })

  it('تستمر عند خطأ شبكي مؤقت (لا تتوقف)', async () => {
    h.sync.mockRejectedValue(Object.assign(new Error('LVN_NETWORK'), { code: 'LVN_NETWORK' }))
    const { result } = renderHook(() => useGpsAutoSync(true), { wrapper: wrap() })
    await act(async () => { await vi.advanceTimersByTimeAsync(6_000) })
    const first = h.sync.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(16_000) })
    expect(h.sync.mock.calls.length).toBeGreaterThan(first)
    expect(result.current.blocked).toBeNull()
  })

  it('تفصل بين الدورات ٥ ثوانٍ لا ثانية', async () => {
    h.sync.mockResolvedValue({ ok: true })
    renderHook(() => useGpsAutoSync(true), { wrapper: wrap() })
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000) })
    expect(h.sync).not.toHaveBeenCalled()          // المؤقت القديم كان يستدعي هنا
    await act(async () => { await vi.advanceTimersByTimeAsync(4_100) })
    expect(h.sync).toHaveBeenCalledTimes(1)
  })

  it('لا تعمل حين enabled=false', async () => {
    h.sync.mockResolvedValue({ ok: true })
    renderHook(() => useGpsAutoSync(false), { wrapper: wrap() })
    await act(async () => { await vi.advanceTimersByTimeAsync(12_000) })
    expect(h.sync).not.toHaveBeenCalled()
  })
})
