/**
 * «عندما أسجل الدخول يستمر بالتحميل ولا يدخل» — يمنع عودة التعليق الأبدي.
 *
 * العطل: مسار الدخول ينتظر نداءين شبكيين بلا سقف زمني. عند تعثّر PostgREST
 * تبقى الطلبات معلّقة (لا استجابة ولا خطأ) بدل أن تُرفض، فيبقى `isLoading`
 * صحيحاً إلى الأبد: دوّارة بلا رسالة ولا نهاية.
 *
 * هذه الاختبارات تُثبت أن كل وعد معلّق على مسار الدخول يُحسم بمهلة صريحة
 * برسالة عربية مفهومة — لا يُترك المستخدم ينتظر.
 *
 * ملاحظة: تُستخدم مهل قصيرة عبر fake timers كي لا يطول الاختبار، والمهل
 * الحقيقية تُقاس بقيمها المعلنة.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@sdk/client', () => ({
  sdkGuard: vi.fn(),
  sdkMaybe: vi.fn(),
  sdkVoid: vi.fn(),
  supabase: {
    functions: { invoke: vi.fn() },
    auth: { setSession: vi.fn(), getSession: vi.fn(), signOut: vi.fn() },
    from: vi.fn(),
  },
}))

import {
  auth,
  LoginGatewayError,
  LOGIN_REQUEST_TIMEOUT_MS,
  SESSION_BOOT_TIMEOUT_MS,
} from '@sdk/auth.sdk'
import { supabase } from '@sdk/client'

/** وعد لا يُحلّ ولا يُرفض أبداً — يحاكي طلباً شبكياً معلّقاً */
const neverSettles = <T>() => new Promise<T>(() => { /* لا شيء */ })

describe('مسار الدخول لا يعلّق أبداً', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('المهل معلنة وقيمها معقولة (لا انتظار أبدي)', () => {
    expect(LOGIN_REQUEST_TIMEOUT_MS).toBeGreaterThan(5_000)
    expect(LOGIN_REQUEST_TIMEOUT_MS).toBeLessThanOrEqual(30_000)
    expect(SESSION_BOOT_TIMEOUT_MS).toBeGreaterThan(5_000)
    expect(SESSION_BOOT_TIMEOUT_MS).toBeLessThanOrEqual(30_000)
  })

  it('staff-login معلّق ⇒ مهلة AUTH_TIMEOUT بدل دوّارة أبدية', async () => {
    vi.useFakeTimers()
    vi.mocked(supabase.functions.invoke).mockReturnValueOnce(neverSettles() as never)

    const attempt = auth.login('user@akram.iq', 'Password1')
    const assertion = expect(attempt).rejects.toMatchObject({
      code: 'AUTH_TIMEOUT',
      message: expect.stringContaining('لم تستجب خدمة الدخول'),
    })

    await vi.advanceTimersByTimeAsync(LOGIN_REQUEST_TIMEOUT_MS + 10)
    await assertion

    // لم نصل إلى تثبيت جلسة على بيانات لم تصل
    expect(supabase.auth.setSession).not.toHaveBeenCalled()
  })

  it('setSession معلّق ⇒ مهلة AUTH_SESSION_TIMEOUT والصفحة لا تبقى دوّارة', async () => {
    vi.useFakeTimers()
    vi.mocked(supabase.functions.invoke).mockResolvedValueOnce({
      data: { session: { access_token: 'a', refresh_token: 'r' } },
      error: null,
    } as never)
    vi.mocked(supabase.auth.setSession).mockReturnValueOnce(neverSettles() as never)

    const attempt = auth.login('user@akram.iq', 'Password1')
    const assertion = expect(attempt).rejects.toMatchObject({
      code: 'AUTH_SESSION_TIMEOUT',
      message: expect.stringContaining('تأخر تثبيت الجلسة'),
    })

    await vi.advanceTimersByTimeAsync(SESSION_BOOT_TIMEOUT_MS + 10)
    await assertion
  })

  it('المهل لا تُفسد المسار الناجح: الدخول يكتمل بلا انتظار المهلة', async () => {
    vi.useFakeTimers()
    vi.mocked(supabase.functions.invoke).mockResolvedValueOnce({
      data: { session: { access_token: 'a', refresh_token: 'r' } },
      error: null,
    } as never)
    vi.mocked(supabase.auth.setSession).mockResolvedValueOnce({
      data: { user: { id: 'u1', email: 'user@akram.iq' } },
      error: null,
    } as never)
    // سلسلة from() مزيّفة: buildSessionUser يقرأ user_roles قبل sdkGuard
    vi.mocked(supabase.from).mockReturnValue({
      select: () => ({
        eq: () => ({
          // مسار الأدوار: thenable
          then: (res: (v: unknown) => void) => res({ data: [], error: null }),
          // مسار الاسم الكامل: maybeSingle
          maybeSingle: () => Promise.resolve({ data: null, error: null }),
        }),
      }),
    } as never)
    const { sdkGuard, sdkMaybe } = await import('@sdk/client')
    vi.mocked(sdkGuard).mockResolvedValueOnce([{ role: 'employee' }] as never)
    vi.mocked(sdkMaybe).mockResolvedValueOnce(null as never)

    const attempt = auth.login('user@akram.iq', 'Password1')
    await vi.advanceTimersByTimeAsync(0)
    const user = await attempt

    expect(user.id).toBe('u1')
    expect(user.primaryRole).toBe('employee')
  })

  it('رسالة المهلة لا تحمل كلمة المرور ولا جسم الطلب', async () => {
    vi.useFakeTimers()
    vi.mocked(supabase.functions.invoke).mockReturnValueOnce(neverSettles() as never)

    const attempt = auth.login('user@akram.iq', 'SuperSecret123')
    const assertion = expect(attempt).rejects.toSatisfy((error: unknown) => {
      const text = String((error as Error).message) + JSON.stringify(error)
      expect(text).not.toContain('SuperSecret123')
      return error instanceof LoginGatewayError && error.code === 'AUTH_TIMEOUT'
    })

    await vi.advanceTimersByTimeAsync(LOGIN_REQUEST_TIMEOUT_MS + 10)
    await assertion
  })
})

describe('قراءة الأدوار: مهلة قصيرة ومحاولة ثانية', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
  })
  afterEach(() => vi.useRealTimers())

  const primeSuccessfulLogin = () => {
    vi.mocked(supabase.functions.invoke).mockResolvedValueOnce({
      data: { session: { access_token: 'a', refresh_token: 'r' } },
      error: null,
    } as never)
    vi.mocked(supabase.auth.setSession).mockResolvedValueOnce({
      data: { user: { id: 'u1', email: 'user@akram.iq' } },
      error: null,
    } as never)
  }

  it('مهلة قراءة الأدوار أقصر من مهلة تثبيت الجلسة (لا انتظار مزدوج)', async () => {
    const { ROLES_TIMEOUT_MS } = await import('@sdk/auth.sdk')
    expect(ROLES_TIMEOUT_MS).toBeLessThan(SESSION_BOOT_TIMEOUT_MS)
    expect(ROLES_TIMEOUT_MS).toBeLessThanOrEqual(10_000)
  })

  it('تعثّر PostgREST مرة واحدة ⇒ محاولة ثانية تنجح ولا يُفقد الدخول', async () => {
    vi.useFakeTimers()
    primeSuccessfulLogin()

    const { sdkGuard, sdkMaybe, supabase: client } = await import('@sdk/client')
    const { ROLES_TIMEOUT_MS } = await import('@sdk/auth.sdk')

    // المحاولة الأولى: thenable لا يحسم أبداً (تعثّر PostgREST)
    ;(client.from as unknown as ReturnType<typeof vi.fn>).mockReturnValueOnce({
      select: () => ({ eq: () => new Promise(() => { /* معلّق */ }) }),
    } as never)
    // المحاولة الثانية: تنجح
    ;(client.from as unknown as ReturnType<typeof vi.fn>).mockReturnValueOnce({
      select: () => ({
        eq: () => ({ then: (res: (v: unknown) => void) => res({ data: [], error: null }) }),
      }),
    } as never)

    // sdkGuard الحقيقي يُرجع data؛ نُبقيه على ذلك مع تمرير الوعد المزيّف.
    vi.mocked(sdkGuard).mockImplementation((async (op: unknown) => {
      const settled = await (op as Promise<{ data: unknown }>)
      return settled.data
    }) as never)
    vi.mocked(sdkMaybe).mockResolvedValueOnce(null as never)

    const attempt = auth.login('user@akram.iq', 'Password1')
    await vi.advanceTimersByTimeAsync(ROLES_TIMEOUT_MS + 10)
    const user = await attempt

    expect(user.id).toBe('u1')
    // محاولتان لقراءة الأدوار + قراءة الاسم الكامل = ثلاث قراءات
    expect(client.from).toHaveBeenCalledTimes(3)
    expect(client.from).toHaveBeenNthCalledWith(1, 'user_roles')
    expect(client.from).toHaveBeenNthCalledWith(2, 'user_roles')
    expect(client.from).toHaveBeenNthCalledWith(3, 'employees')
  })
})
