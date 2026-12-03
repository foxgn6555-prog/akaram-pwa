/**
 * 00412ب — «تعذر التحقق الآمن من حالة الدخول» لا يجوز أن يمنع دخولاً صحيحاً.
 *
 * ## العطل الحقيقي (بلاغ المستخدم)
 * كان `staff-login` يُرجع `503 LOGIN_GUARD_UNAVAILABLE` عند **أي** فشل في قراءة
 * عدّاد الإساءة (`login_guard_status`) أو تصفيره (`login_guard_record_success`)،
 * فيرى المستخدم «تعذر التحقق الآمن من حالة الدخول» مع أن كلمة مروره صحيحة.
 *
 * قِيس على قاعدة الإنتاج أثناء التحقيق: خدمة PostgREST تتعثّر دقائق ثم تعود
 * (`rest` = UNHEALTHY بينما `db` و`auth` = ACTIVE_HEALTHY)، فتُغلق كل عمليات
 * الدخول طوال تلك الدقائق بلا سبب أمني حقيقي — ولا حساب مقفول واحد:
 * `login_source_locks` كلها `locked_until = null`.
 *
 * ## القاعدة التي يثبتها هذا الاختبار
 * القفل عدّاد إساءة استخدام، **لا بوابة مصادقة**. تعذّره ⇒ نُكمل ونُسجّل
 * `login_guard_degraded`، ولا نمنع الدخول. أما «مقفول فعلاً» ⇒ يُمنع كما هو.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const SRC = readFileSync('supabase/functions/staff-login/index.ts', 'utf8')

describe('00412ب — عدّاد القفل لا يحجب الدخول عند تعذّره', () => {
  it('❌ لم يبقَ أي `return 503` بسبب عدّاد القفل', () => {
    // النمط القديم: فشل العدّاد ⇒ رفض الدخول. ممنوع أن يعود.
    expect(SRC).not.toMatch(/if \(statusError\) return json\(req, \{ error: 'LOGIN_GUARD_UNAVAILABLE' \}, 503\)/)
    expect(SRC).not.toMatch(/if \(failureError\) return json\(req, \{ error: 'LOGIN_GUARD_UNAVAILABLE' \}, 503\)/)
    expect(SRC).not.toMatch(/if \(clearError\)[\s\S]{0,120}LOGIN_GUARD_UNAVAILABLE/)
  })

  it('✅ قراءة حالة القفل داخل try مع مسار متدهور', () => {
    const block = SRC.slice(SRC.indexOf("admin.rpc('login_guard_status'"), SRC.indexOf("admin.rpc('login_guard_status'") + 700)
    expect(block).toContain('login_guard_degraded')
  })

  it('✅ البوابة تبقى مطبَّقة عند وجود قفل حقيقي (لم نُعطّل الحماية)', () => {
    expect(SRC).toContain("if (current?.locked_until && new Date(current.locked_until).getTime() > Date.now())")
    expect(SRC).toContain("error: 'SOURCE_LOCKED'")
  })

  it('✅ خطأ كلمة المرور يبقى 401 مع العدّاد أو بدونه', () => {
    // حتى لو تعذّر تسجيل الإخفاق، الإبلاغ يبقى «بيانات دخول غير صحيحة» لا 503.
    const idx = SRC.indexOf("error: 'INVALID_CREDENTIALS'")
    expect(idx).toBeGreaterThan(0)
    const block = SRC.slice(Math.max(0, idx - 1800), idx)
    expect(block).toContain('catch {')
  })

  it('✅ سياسة حدّ الجلسات لم تُمسّ (قراءة مستقلة تبقى مفروضة)', () => {
    expect(SRC).toContain("admin.rpc('session_gate_check'")
    expect(SRC).toContain("error: 'SESSION_LIMIT_REACHED'")
    expect(SRC).toContain("error: 'DEVICE_CODE_REQUIRED'")
  })

  it('✅ لا كلمة مرور ولا جسم طلب في السجلات', () => {
    // `via: 'password'` تسمية وسيلة مصادقة لا قيمة سرّية — نتحقق من القيمة لا الكلمة.
    expect(SRC).not.toMatch(/p_detail:\s*\{[^}]*\bpassword\s*[:,]/)
    expect(SRC).not.toMatch(/p_detail:\s*\{[^}]*\bbody\b/)
    expect(SRC).not.toMatch(/console\.log\(.*password/)
  })
})
