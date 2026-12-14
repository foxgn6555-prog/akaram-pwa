/** SDK البوابة التقنية: RPCs الصحيحة + رسائل أخطاء آمنة */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const { rpcMock, invokeMock } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  invokeMock: vi.fn(),
}))

vi.mock('@sdk/client', () => ({
  sdkGuard: undefined,
  isNetworkError: (e: unknown) => e instanceof TypeError,
}))

// sdkGuard حقيقي يعتمد على supabase — نمسخر العميل فقط ونمرر عبر النتيجة
vi.mock('@sdk/client', async () => {
  const { SDKError } = await import('@lib/errors/SDKError')
  return {
    supabase: {
      rpc: rpcMock,
      functions: { invoke: invokeMock },
      from: vi.fn(),
      auth: { getSession: vi.fn(async () => ({ data: { session: null } })) },
    },
    isNetworkError: (e: unknown) => e instanceof TypeError,
    async sdkVoid(operation: PromiseLike<{ error?: { message: string; code?: string } | null }>) {
      const { error } = await operation
      if (error) throw new SDKError(error.message, error.code ?? 'UNKNOWN', error)
    },
    async sdkMaybe(operation: PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>) {
      const { data, error } = await operation
      if (error) throw new SDKError(error.message, error.code ?? 'UNKNOWN', error)
      return data
    },
    async sdkGuard(operation: PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>) {
      const { data, error } = await operation
      if (error) throw new SDKError(error.message, error.code ?? 'UNKNOWN', error)
      if (data === null || data === undefined) throw new SDKError('لا بيانات', 'EMPTY_RESULT')
      return data
    },
  }
})

import { users } from '@sdk/users.sdk'
import { system } from '@sdk/system.sdk'

describe('users.sdk', () => {
  beforeEach(() => {
    rpcMock.mockReset()
    invokeMock.mockReset()
  })

  it('ملف الكراج الاختياري: يقبل null ويُظهر الخطأ الفعلي', async () => {
    rpcMock.mockResolvedValueOnce({ data: null, error: null })
    await expect(users.garageProfileForUser('u')).resolves.toBeNull()
    rpcMock.mockResolvedValueOnce({ data: 'karrada', error: null })
    await expect(users.garageProfileForUser('u')).resolves.toBe('karrada')
    rpcMock.mockResolvedValueOnce({ data: null, error: { message: 'denied', code: '42501' } })
    await expect(users.garageProfileForUser('u')).rejects.toThrow('denied')
  })

  it('list يستدعي list_platform_users مع البحث', async () => {
    rpcMock.mockResolvedValueOnce({ data: [], error: null })
    await users.list('أحمد')
    expect(rpcMock).toHaveBeenCalledWith('list_platform_users', { p_query: 'أحمد' })
  })

  it('list بلا بحث يمرر null', async () => {
    rpcMock.mockResolvedValueOnce({ data: [], error: null })
    await users.list()
    expect(rpcMock).toHaveBeenCalledWith('list_platform_users', { p_query: null })
  })

  it('setUserRole يمرر المعاملات الثلاثة بالترتيب الصحيح', async () => {
    rpcMock.mockResolvedValueOnce({ data: null, error: null })
    await users.setUserRole('uid-1', 'hr_officer', true)
    expect(rpcMock).toHaveBeenCalledWith('set_user_role', {
      p_user_id: 'uid-1',
      p_role: 'hr_officer',
      p_grant: true,
    })
  })

  it('create يستدعي admin-users ويعيد user_id', async () => {
    invokeMock.mockResolvedValueOnce({ data: { user_id: 'uid-9' }, error: null })
    const result = await users.create({
      email: 'a@b.iq', password: 'Passw0rd1', full_name: 'أحمد', role: 'employee',
    })
    expect(invokeMock).toHaveBeenCalledWith('admin-users', { body: expect.objectContaining({ email: 'a@b.iq' }) })
    expect(result.user_id).toBe('uid-9')
  })

  it('create يحوّل خطأ الدالة إلى SDKError برسالة عربية', async () => {
    invokeMock.mockResolvedValueOnce({ data: null, error: { message: 'Edge error', code: 'EMAIL_TAKEN' } })
    await expect(
      users.create({ email: 'a@b.iq', password: 'Passw0rd1', full_name: 'أحمد', role: 'employee' }),
    ).rejects.toThrow('البريد الإلكتروني مستخدم مسبقاً')
  })

  it('updateEmployeeProfile يستدعي set_employee_profile بكل المعاملات', async () => {
    rpcMock.mockResolvedValueOnce({ data: null, error: null })
    await users.updateEmployeeProfile({
      user_id: 'uid-1', full_name: 'أحمد علي', phone: '0770',
      job_title: 'موظف', department_id: 'd1', employee_number: 'EMP-1',
    })
    expect(rpcMock).toHaveBeenCalledWith('set_employee_profile', {
      p_user_id: 'uid-1', p_full_name: 'أحمد علي', p_phone: '0770',
      p_job_title: 'موظف', p_department_id: 'd1', p_employee_number: 'EMP-1',
    })
  })

  it('عمليات الحساب ترسل action الصحيح لـ admin-users', async () => {
    invokeMock.mockResolvedValueOnce({ data: { ok: true }, error: null })
    await users.setBanned('uid-1', true)
    expect(invokeMock).toHaveBeenCalledWith('admin-users', {
      body: { action: 'set_ban', user_id: 'uid-1', banned: true },
    })

    invokeMock.mockResolvedValueOnce({ data: { ok: true }, error: null })
    await users.resetPassword('uid-1', 'NewPass1')
    expect(invokeMock).toHaveBeenCalledWith('admin-users', {
      body: { action: 'reset_password', user_id: 'uid-1', password: 'NewPass1' },
    })

    invokeMock.mockResolvedValueOnce({ data: { ok: true }, error: null })
    await users.updateEmail('uid-1', 'new@x.iq')
    expect(invokeMock).toHaveBeenCalledWith('admin-users', {
      body: { action: 'update_email', user_id: 'uid-1', email: 'new@x.iq' },
    })
  })

  it('خطأ SELF_FORBIDDEN يُترجم لرسالة عربية واضحة', async () => {
    invokeMock.mockResolvedValueOnce({ data: null, error: { message: 'x', code: 'SELF_FORBIDDEN' } })
    await expect(users.setBanned('uid-1', true)).rejects.toThrow('لا يمكنك تنفيذ هذه العملية على حسابك')
  })

  it('يقرأ كود الخطأ من جسم FunctionsHttpError الحقيقي (error.context)', async () => {
    // الشكل الفعلي من supabase-js: Response غير المقروء داخل context — بلا خاصية code
    invokeMock.mockResolvedValueOnce({
      data: null,
      error: { context: { json: async () => ({ error: 'EMAIL_TAKEN' }) } },
    })
    await expect(
      users.create({ email: 'a@b.iq', password: 'Passw0rd1', full_name: 'أحمد', role: 'employee' }),
    ).rejects.toThrow('البريد الإلكتروني مستخدم مسبقاً')
  })

  it('FORBIDDEN_ROLE يُترجم لرسالة منع تصعيد الصلاحيات', async () => {
    invokeMock.mockResolvedValueOnce({
      data: null,
      error: { context: { json: async () => ({ error: 'FORBIDDEN_ROLE' }) } },
    })
    await expect(
      users.create({ email: 'a@b.iq', password: 'Passw0rd1', full_name: 'أحمد', role: 'super_admin' }),
    ).rejects.toThrow('متاح لتقنية المعلومات فقط')
  })

  it('جسم غير JSON أو كود مجهول يعطي الرسالة العامة دون انفجار', async () => {
    invokeMock.mockResolvedValueOnce({
      data: null,
      error: { context: { json: async () => { throw new Error('not json') } } },
    })
    await expect(users.setBanned('uid-2', true)).rejects.toThrow('فشلت العملية — حاول مجدداً')
  })
})

describe('system.sdk', () => {
  beforeEach(() => rpcMock.mockReset())

  it('dbStats يستدعي db_stats', async () => {
    rpcMock.mockResolvedValueOnce({ data: [], error: null })
    await system.dbStats()
    expect(rpcMock).toHaveBeenCalledWith('db_stats')
  })

  it('dbOverview يستدعي db_overview', async () => {
    rpcMock.mockResolvedValueOnce({ data: { allowed: true }, error: null })
    await system.dbOverview()
    expect(rpcMock).toHaveBeenCalledWith('db_overview')
  })

  it('consoleReport آمن الفشل — بلا جلسة يعيد 0 ولا يستدعي الخادم', async () => {
    // F-05 (ظهر مع Vitest 4): محاكاة «رفض الشبكة» هنا تُنشئ وعداً مرفوضاً بلا معالج فيُسقط
    // المشغّل الاختبار كـ«unhandled rejection»، مع أن الشرط المُختبَر هو «بلا جلسة لا يُستدعى
    // الخادم إطلاقاً». أُبدلت بمحاكاة خطأ خادم صريحة: إن استُدعي الـrpc سهواً يعود 0 أيضاً،
    // و«لم يُستدعَ» يبقى مؤكَّداً في السطر التالي.
    rpcMock.mockResolvedValue({ data: null, error: { message: 'boom' } })
    await expect(system.consoleReport([{ message: 'boom' }])).resolves.toBe(0)
    expect(rpcMock).not.toHaveBeenCalled()
  })

  it('consoleFeed يستدعي console_feed بالمعاملات الكاملة (الافتراضي: غير المحلولة)', async () => {
    rpcMock.mockResolvedValueOnce({ data: [], error: null })
    await system.consoleFeed({ portal: 'media', q: 'x' })
    expect(rpcMock).toHaveBeenCalledWith('console_feed', {
      p_level: null, p_portal: 'media', p_kind: null, p_resolved: false, p_since: null, p_q: 'x', p_limit: 200,
    })
  })

  it('consoleResolve يستدعي console_resolve ويمرر الملاحظة', async () => {
    rpcMock.mockResolvedValueOnce({ data: { id: 7, resolved: true }, error: null })
    await system.consoleResolve(7, true, 'أُصلح')
    expect(rpcMock).toHaveBeenCalledWith('console_resolve', { p_id: 7, p_resolved: true, p_note: 'أُصلح' })
  })
})
