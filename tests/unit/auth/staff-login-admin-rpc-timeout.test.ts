/**
 * staff-login — كل نداء إداري اختياري ومسقوف زمنياً.
 *
 * العطل المقيس: خدمة PostgREST على المنصّة كانت UNHEALTHY بينما `db` و`auth`
 * سليمان. كل `admin.rpc` يمرّ عبرها، فكانت الطلبات تبقى معلّقة حتى يقطع
 * الوسيط الاتصال — فيرى المستخدم «لم تستجب خدمة الدخول خلال 20 ثانية» مع أن
 * كلمة المرور صحيحة وGoTrue يعمل.
 *
 * هذه الاختبارات تفحص المصدر (تحليل نصي) لأن الدالة تعمل على Deno ولا تُحمَّل
 * في بيئة vitest بلا شبكة — والحارس المطلوب هو **غياب النمط الخطر**:
 * أي `admin.rpc(` بلا `guardedRpc` حوله.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const source = readFileSync(
  resolve(process.cwd(), 'supabase/functions/staff-login/index.ts'),
  'utf-8',
)

describe('staff-login: لا نداء إداري بلا سقف زمني', () => {
  it('كل admin.rpc مغلّف بـguardedRpc', () => {
    const lines = source.split('\n')
    const offenders = lines
      .map((line, index) => ({ line, number: index + 1 }))
      .filter(({ line }) => line.includes('admin.rpc('))
      // الغلاف يُكتب عادةً في السطر نفسه أو السابق
      .filter(({ line, number }) => {
        const previous = lines[number - 2] ?? ''
        return !line.includes('guardedRpc') && !previous.includes('guardedRpc')
      })

    expect(offenders.map((o) => `${o.number}: ${o.line.trim()}`)).toEqual([])
  })

  it('المساعد guardedRpc موجود وبمهلة صريحة قصيرة', () => {
    expect(source).toContain('async function guardedRpc')
    expect(source).toContain('ADMIN_RPC_TIMEOUT_MS')
    // أقل بكثير من مهلة العميل (20 ثانية) — القراءة الاختيارية لا تُطيل الدخول
    // الرقم قد يُكتب بفاصل آلاف (2_500)
    expect(source).toMatch(/ADMIN_RPC_TIMEOUT_MS\s*=\s*\d[\d_]*/)
    const declared = Number(
      (source.match(/ADMIN_RPC_TIMEOUT_MS\s*=\s*(\d[\d_]*)/)?.[1] ?? '0').replace(/_/g, ''),
    )
    expect(declared).toBeGreaterThan(0)
    expect(declared).toBeLessThanOrEqual(5_000)
  })

  it('كل المساعدات تُرجع نتيجة بدل أن ترمي استثناءً', () => {
    expect(source).toContain('catch (error)')
    expect(source).toContain('data: null, error')
  })
})

describe('staff-login: المصادقة نفسها لا تمرّ من PostgREST', () => {
  it('signInWithPassword يستخدم عميل anon (GoTrue) لا العميل الإداري', () => {
    expect(source).toContain('authClient.auth.signInWithPassword')
    expect(source).not.toMatch(/admin\.auth\.signInWithPassword/)
  })

  it('خطأ خدمة المصادقة يُعاد بـ503 فوراً بلا انتظار مهلة', () => {
    expect(source).toContain("error: 'AUTH_UNAVAILABLE'")
    expect(source).toContain('upstream_status')
  })
})

describe('staff-login: لا 503 من عدّاد القفل (منع النكوص)', () => {
  it('لا يوجد return 503 لسبب LOGIN_GUARD_UNAVAILABLE', () => {
    expect(source).not.toContain('LOGIN_GUARD_UNAVAILABLE')
  })

  it('تصفير العدّاد لا يُلغي الجلسة الصحيحة', () => {
    // كان signOut هنا يُفقد المستخدم جلسة تحقّقت للتوّ
    const clearBlock = source.slice(source.indexOf('login_guard_record_success'))
    expect(clearBlock).not.toContain('signOut')
  })
})
