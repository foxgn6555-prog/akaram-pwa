import { createClient } from 'npm:@supabase/supabase-js@2'

const ALLOWED_ORIGINS = (Deno.env.get('ALLOWED_ORIGINS') ?? 'http://localhost:5173,http://localhost:3000,https://akram.example.iq,https://arena.ai').split(',').map((value) => value.trim())
function headersFor(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? ''
  const preview = /^https:\/\/[0-9]+-[a-z0-9-]+\.e2b\.app$/i.test(origin)
  const allowed = ALLOWED_ORIGINS.includes(origin) || preview
  return { 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Vary': 'Origin', ...(allowed ? { 'Access-Control-Allow-Origin': origin } : {}) }
}
function handleCors(req: Request): Response | null {
  const origin = req.headers.get('origin') ?? ''
  if (req.method === 'OPTIONS') return new Response('ok', { headers: headersFor(req) })
  if (origin && !headersFor(req)['Access-Control-Allow-Origin']) return new Response('Origin not allowed', { status: 403 })
  return null
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const json = (req: Request, body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...headersFor(req), 'Content-Type': 'application/json' } })

/**
 * ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 *  سقف زمني لكل نداء إداري — وإلا صار الدخول رهينة نظام لا يخصّه
 * ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 * كل `admin.rpc` يمرّ عبر PostgREST. حين تتعثّر هذه الخدمة على مستوى
 * المنصّة (قِيس: `rest` = UNHEALTHY بينما `db` و`auth` سليمان) فإن الطلب
 * **لا يُرفض** بل يبقى معلّقاً حتى يقطع الوسيط الاتصال. تُقاس النتيجة
 * بالثانية على العميل: «لم تستجب خدمة الدخول خلال 20 ثانية» — مع أن كلمة
 * المرور صحيحة وGoTrue سليم.
 *
 * هذه المساعدات تجعل كل قراءة إدارية **اختيارية بسقف زمني**: تعود
 * `null` عند الفشل أو التجاوز فوراً. لا نداء إداري واحد يجوز أن يُسقط
 * دخولاً صحيحاً — المصادقة نفسها (GoTrue) لا تمرّ من هنا.
 */
const ADMIN_RPC_TIMEOUT_MS = 2_500

type RpcResult<T> = { data: T | null; error: unknown }

/** نداء RPC إداري بمهلة صريحة: فشل/تجاوز ⇒ { data: null, error } بلا استثناء. */
async function guardedRpc<T = unknown>(
  run: PromiseLike<RpcResult<T>>,
  timeoutMs = ADMIN_RPC_TIMEOUT_MS,
): Promise<RpcResult<T>> {
  let timer: number | undefined
  try {
    const timeout = new Promise<RpcResult<T>>((resolve) => {
      timer = setTimeout(() => resolve({ data: null, error: { message: 'ADMIN_RPC_TIMEOUT' } }), timeoutMs)
    })
    return await Promise.race([Promise.resolve(run), timeout])
  } catch (error) {
    return { data: null, error }
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

// ── الجولة ١: تسجيل الأحداث الأمنية (لا يمنع أي دخول — كل السياسات معطّلة افتراضياً) ──
const IPV4_RE = /^(\d{1,3}\.){3}\d{1,3}$/
const IPV6_RE = /^[0-9a-f:]+$/i
/** IP العميل من ترويسة الوسيط — بلا تحقق مسبق تُرفض القيمة بدل تمرير نص غير صالح إلى inet. */
function clientIp(req: Request): string | null {
  const raw = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim()
  if (IPV4_RE.test(raw) && raw.split('.').every((part) => Number(part) <= 255)) return raw
  if (IPV6_RE.test(raw) && raw.includes(':')) return raw
  return null
}
/** معرّف جلسة GoTrue من داخل رمز الوصول (claim: session_id) — بلا أي قراءة لبيانات المستخدم. */
function sessionIdFromToken(token: string | null | undefined): string | null {
  if (!token) return null
  try {
    const payload = token.split('.')[1]
    if (!payload) return null
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/')
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
    const claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(padded), (c) => c.charCodeAt(0))))
    const sid = typeof claims?.session_id === 'string' ? claims.session_id : ''
    return UUID_RE.test(sid) ? sid : null
  } catch {
    return null
  }
}

async function hmac(value: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value))
  return [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

Deno.serve(async (req: Request) => {
  const corsResponse = handleCors(req)
  if (corsResponse) return corsResponse
  if (req.method !== 'POST') return json(req, { error: 'METHOD_NOT_ALLOWED' }, 405)

  try {
    const url = Deno.env.get('SUPABASE_URL')
    const serviceRole = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
    if (!url || !serviceRole || !anonKey) return json(req, { error: 'CONFIGURATION' }, 503)

    const body = await req.json().catch(() => null) as { email?: unknown; password?: unknown; source_id?: unknown; switch?: unknown } | null
    const email = String(body?.email ?? '').trim().toLowerCase()
    const password = typeof body?.password === 'string' ? body.password : ''
    const sourceId = String(body?.source_id ?? '')
    const wantsSwitch = body?.switch === true
    if (!EMAIL_RE.test(email) || email.length > 254 || password.length < 1 || password.length > 1024 || !UUID_RE.test(sourceId)) {
      return json(req, { error: 'INVALID_INPUT' }, 400)
    }

    // Hash the browser identifier server-side; raw device identifiers are never persisted.
    const sourceHash = await hmac(`login-device:v1:${sourceId}`, serviceRole)
    const admin = createClient(url, serviceRole, { auth: { persistSession: false, autoRefreshToken: false } })
    const ip = clientIp(req)
    const userAgent = req.headers.get('user-agent') ?? ''
    // تسجيل أمني غير حاجب: أي فشل هنا (ترحيلة غير مطبّقة · شبكة) لا يُفشل الدخول إطلاقاً.
    const logEvent = async (params: Record<string, unknown>): Promise<void> => {
      // سقف زمني: الأحداث الأمنية مهمة لكنها لا تشتري ثانية واحدة من انتظار المستخدم.
      await guardedRpc(admin.rpc('security_event_record', { p_ip: ip, p_user_agent: userAgent, p_source_hash: sourceHash, ...params }))
    }
    // ── حراسة القفل: **لا تحجب الدخول إن تعذّر فحصها** ──
    //
    // ## العطل الذي أصلحه هذا (بلاغ المستخدم: «تعذر التحقق الآمن من حالة الدخول»)
    // كان أي خطأ من هذه القراءة يُرجع 503 برمز حجب العدّاد، فيرى
    // المستخدم «تعذر التحقق الآمن من حالة الدخول» ولا يدخل — **بينما كلمة مروره
    // صحيحة تماماً**. وقد قِيس فعلياً: خدمة PostgREST تتعثّر دقائق ثم تعود
    // (`rest` = UNHEALTHY بينما `db` و`auth` سليمان)، فتتوقف كل عمليات الدخول
    // طوال تلك الدقائق بلا سبب حقيقي — الحساب غير مقفول أصلاً.
    //
    // الموازنة الأمنية: القفل عدّاد إساءة استخدام، وليس بوابة مصادقة. تعذّر
    // قراءته لا يجوز أن يُقفل الجميع؛ وسياسة حجم الجلسات تبقى مفروضة أدناه
    // لأنها قراءة مستقلة. عند تعذّر القراءة نُكمل بلا قفل، ونُسجّل الحدث.
    let current: { failure_count?: number; locked_until?: string | null } | undefined
    try {
      const { data: statusRows, error: statusError } = await guardedRpc<Array<{ failure_count?: number; locked_until?: string | null }>>(
        admin.rpc('login_guard_status', { p_email: email, p_source_hash: sourceHash }),
      )
      if (statusError) {
        await logEvent({ p_event: 'login_guard_degraded', p_outcome: 'allowed', p_email: email, p_detail: { reason: 'status_unavailable', code: statusError.code ?? null } })
      } else {
        current = Array.isArray(statusRows) ? statusRows[0] as { failure_count?: number; locked_until?: string | null } | undefined : undefined
      }
    } catch {
      await logEvent({ p_event: 'login_guard_degraded', p_outcome: 'allowed', p_email: email, p_detail: { reason: 'status_threw' } })
    }
    if (current?.locked_until && new Date(current.locked_until).getTime() > Date.now()) {
      await logEvent({ p_event: 'login_failed', p_outcome: 'blocked', p_email: email, p_detail: { reason: 'source_locked' } })
      return json(req, { error: 'SOURCE_LOCKED', locked_until: current.locked_until }, 429)
    }

    const authClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
    const { data, error } = await authClient.auth.signInWithPassword({ email, password })
    if (error || !data.session || !data.user) {
      // Count only credential rejections. Service errors and Auth throttles are not user failures.
      const status = Number((error as { status?: number } | null)?.status ?? 0)
      if (status === 400 || status === 401 || status === 422) {
        // عدّاد الإخفاق: تعذّر تسجيله لا يجوز أن يحوّل «كلمة مرور خاطئة» إلى
        // «تعذر التحقق الآمن». نُبلغ بالخطأ الحقيقي (401) ونُكمل.
        let failure: { failure_count?: number; locked_until?: string | null } | undefined
        try {
          const { data: failureRows, error: failureError } = await guardedRpc<Array<{ failure_count?: number; locked_until?: string | null }>>(
            admin.rpc('login_guard_record_failure', { p_email: email, p_source_hash: sourceHash }),
          )
          if (!failureError) {
            failure = Array.isArray(failureRows) ? failureRows[0] as { failure_count?: number; locked_until?: string | null } | undefined : undefined
          }
        } catch { /* العدّاد ليس شرطاً للإبلاغ بالإخفاق */ }
        const failuresLeft = Math.max(0, 10 - Number(failure?.failure_count ?? 0))
        if (failure?.locked_until) {
          await logEvent({ p_event: 'login_failed', p_outcome: 'blocked', p_email: email, p_detail: { reason: 'source_locked_after_failure' } })
          return json(req, { error: 'SOURCE_LOCKED', locked_until: failure.locked_until }, 429)
        }
        await logEvent({ p_event: 'login_failed', p_outcome: 'blocked', p_email: email, p_detail: { reason: 'invalid_credentials', failures_left: failuresLeft } })
        return json(req, { error: 'INVALID_CREDENTIALS', failures_left: failuresLeft }, 401)
      }
      if (status === 429) {
        await logEvent({ p_event: 'login_failed', p_outcome: 'blocked', p_email: email, p_detail: { reason: 'auth_throttled' } })
        return json(req, { error: 'AUTH_THROTTLED' }, 429)
      }
      // خطأ خدمة لا خطأ بيانات: يُعاد كما هو كي يراه المستخدم فوراً — لا يُترك
      // الطلب معلّقاً حتى تنتهي مهلة العميل، ولا يُنسب إلى كلمة المرور.
      // (القيم الشائعة: 401/403 من GoTrue عند تعطيل الدخول بالبريد، 5xx عند سقوطه)
      return json(req, { error: 'AUTH_UNAVAILABLE', upstream_status: status || null }, 503)
    }

    // تصفير العدّاد: **شرط راحة لا شرط دخول**. كان فشله يُلغي جلسة صحيحة تماماً
    // (signOut + 503) فيمنع المستخدم من الدخول بسبب عدّاد إساءة استخدام. الآن
    // تعذّر التصفير يُسجَّل ويُكمل — الجلسة صحيحة وقد تحقّقت كلمة المرور للتوّ.
    try {
      const { error: clearError } = await guardedRpc(
        admin.rpc('login_guard_record_success', { p_email: email, p_source_hash: sourceHash }),
      )
      if (clearError) {
        await logEvent({ p_event: 'login_guard_degraded', p_outcome: 'allowed', p_email: email, p_detail: { reason: 'clear_failed', code: clearError.code ?? null } })
      }
    } catch {
      await logEvent({ p_event: 'login_guard_degraded', p_outcome: 'allowed', p_email: email, p_detail: { reason: 'clear_threw' } })
    }

    const sessionId = sessionIdFromToken(data.session?.access_token)

    // ── الجولة ٣: حد الجلسات لكل حساب (لا يعمل إلا بسياسة مفروضة: enforce=true) ──
    type Gate = { enforce?: boolean; max?: number; active?: number; blocked?: boolean; others?: unknown[] }
    let gate: Gate | null = null
    try {
      const { data: gateData, error: gateError } = await guardedRpc<Gate>(
        admin.rpc('session_gate_check', { p_user: data.user.id, p_session: sessionId }),
      )
      if (!gateError && gateData) gate = gateData as Gate
    } catch { /* تعذّر الفحص لا يحجب الدخول */ }

    if (gate?.blocked && sessionId) {
      // الجولة ٣-ب: الحسابات الحساسة لا تنتقل بكلمة المرور وحدها
      let sensitive = false
      try {
        const { data: sens } = await guardedRpc<boolean>(admin.rpc('session_is_sensitive', { p_user: data.user.id }))
        sensitive = sens === true
      } catch { /* تعذّر الفحص لا يغيّر السلوك الافتراضي */ }

      const deviceCode = typeof body?.device_code === 'string' ? body.device_code.trim() : ''

      if (wantsSwitch) {
        let codeOk = true
        if (sensitive) {
          codeOk = false
          try {
            const { data: verified } = await guardedRpc<boolean>(
              admin.rpc('device_switch_code_verify', { p_user: data.user.id, p_code: deviceCode, p_session: sessionId }),
            )
            codeOk = verified === true
          } catch { codeOk = false }
        }

        if (!codeOk) {
          await guardedRpc(admin.rpc('session_revoke_new', { p_user: data.user.id, p_session: sessionId }))
          await logEvent({
            p_event: 'switch_denied', p_outcome: 'blocked',
            p_user: data.user.id, p_email: email, p_session_id: sessionId,
            p_detail: { reason: 'device_code', has_code: deviceCode.length > 0 },
          })
          return json(req, {
            error: 'DEVICE_CODE_REQUIRED',
            max: gate.max ?? 1,
            active: gate.active ?? 0,
            others: gate.others ?? [],
          }, 403)
        }

        const { data: revoked } = await guardedRpc<number>(admin.rpc('session_switch_apply', { p_user: data.user.id, p_keep: sessionId }))
        await logEvent({
          p_event: 'switch_approved', p_outcome: 'allowed',
          p_user: data.user.id, p_email: email, p_session_id: sessionId,
          p_detail: { revoked: revoked ?? 0, max: gate.max ?? null, via: sensitive ? 'device_code' : 'password' },
        })
      } else {
        await guardedRpc(admin.rpc('session_revoke_new', { p_user: data.user.id, p_session: sessionId }))
        await logEvent({
          p_event: 'limit_exceeded', p_outcome: 'blocked',
          p_user: data.user.id, p_email: email, p_session_id: sessionId,
          p_detail: { max: gate.max ?? null, active: gate.active ?? null, sensitive },
        })
        return json(req, {
          error: 'SESSION_LIMIT_REACHED',
          max: gate.max ?? 1,
          active: gate.active ?? 0,
          others: gate.others ?? [],
          requires_code: sensitive,
        }, 409)
      }
    }

    await logEvent({
      p_event: 'login_success',
      p_outcome: 'allowed',
      p_user: data.user.id,
      p_email: email,
      p_session_id: sessionId,
      p_detail: { via: 'staff-login' },
    })

    // The access/refresh tokens are returned only to the caller so the existing
    // Supabase client can persist the session exactly as it does today.
    return json(req, { session: data.session })
  } catch {
    // Never log request bodies or passwords.
    return json(req, { error: 'INTERNAL' }, 500)
  }
})
