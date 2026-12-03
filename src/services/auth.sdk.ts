/**
 * SDK المصادقة: session + user + الأدوار + تحديد البوابة.
 * دخول الموظفين يمر عبر staff-login: عدّاد خادمي 10/15 دقيقة وقفل 5 دقائق
 * لكل بريد + مصدر جهاز، مع بقاء جلسة Supabase محفوظة كما كانت.
 */
import { sdkGuard, sdkMaybe, sdkVoid, supabase } from './client'
import { ROLE_PRIORITY, type Role } from '@lib/constants/roles.constants'
import { AuthError } from '@lib/errors/AuthError'
import { getLoginSourceId } from '@features/auth/security/login-source'
import { withTimeout, TimeoutError } from '@lib/async/withTimeout'

export interface SessionUser {
  id: string
  email: string | null
  fullName: string | null
  roles: Role[]
  primaryRole: Role
}

export interface ActiveSessionInfo {
  id?: string
  ip?: string | null
  user_agent?: string | null
  created_at?: string | null
}

/**
 * ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 *  لماذا مهلتان صريحتان على مسار الدخول؟
 * ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 * عطل الإنتاج: «عندما أسجل الدخول يستمر بالتحميل ولا يدخل».
 *
 * مسار الدخول ينتظر نداءين شبكيين متتاليين بلا سقف زمني:
 *  ① staff-login (POST) — يُنتظر حتى يُعيد الخادم أو ترفض الشبكة.
 *  ② buildSessionUser → قراءة `user_roles` من PostgREST.
 *
 * عند تعثّر PostgREST تبقى الطلبات معلّقة (لا استجابة ولا خطأ) بدل أن
 * تُرفض سريعاً، فيبقى `isLoading` صحيحاً إلى الأبد: الشاشة دوّارة، ولا رسالة،
 * ولا يُفكّ الزر. واختفت الرسالة التي كانت تظهر لأن `503` كانت تُرفض فوراً.
 *
 * الحل: سقف زمني صريح يُحوّل «تعليقاً أبدياً» إلى فشل مفهوم قابل لإعادة
 * المحاولة — وهو نمط `withTimeout` المعتمد في المشروع لعمليات المتصفح التي
 * لا تحسم وعدها أبداً.
 */
export const LOGIN_REQUEST_TIMEOUT_MS = 20_000
/** قراءة الأدوار بعد نجاح الدخول — أسرع من النداء نفسه لكن لها سقف أيضاً */
export const SESSION_BOOT_TIMEOUT_MS = 15_000
/**
 * قراءة الأدوار قراءة قاعدة بيانات رخيصة: إن لم تصل في ٨ ثوانٍ فهي لن تصل
 * اليوم. انتظار ١٥ ثانية بعد دخول ناجح يطيل التعليق بلا فائدة — والمستخدم
 * يرى دوّارة بدل بوابة.
 */
export const ROLES_TIMEOUT_MS = 8_000

export class LoginGatewayError extends AuthError {
  readonly lockedUntil?: string
  readonly failuresLeft?: number
  /** الجولة ٣: الحساب بلغ حد الأجهزة المسموح */
  readonly maxSessions?: number
  readonly activeSessions?: number
  readonly activeList?: ActiveSessionInfo[]
  /** الحساب حسّاس: يحتاج رمز موافقة من الجهاز الحالي */
  readonly requiresDeviceCode?: boolean

  constructor(
    message: string,
    code: string,
    details: {
      lockedUntil?: string
      failuresLeft?: number
      maxSessions?: number
      activeSessions?: number
      activeList?: ActiveSessionInfo[]
      requiresDeviceCode?: boolean
    } = {},
  ) {
    super(message, code)
    this.name = 'LoginGatewayError'
    this.lockedUntil = details.lockedUntil
    this.failuresLeft = details.failuresLeft
    this.maxSessions = details.maxSessions
    this.activeSessions = details.activeSessions
    this.activeList = details.activeList
    this.requiresDeviceCode = details.requiresDeviceCode
  }
}

async function toLoginGatewayError(error: unknown): Promise<LoginGatewayError> {
  let body: {
    error?: string
    locked_until?: string
    failures_left?: number
    max?: number
    active?: number
    others?: ActiveSessionInfo[]
    requires_code?: boolean
  } = {}
  const context = (error as { context?: Response } | null)?.context
  if (context && typeof context.clone === 'function') {
    try { body = await context.clone().json() as typeof body } catch { /* no response payload */ }
  }
  const code = body.error ?? ''
  if (code === 'INVALID_CREDENTIALS') {
    return new LoginGatewayError('البريد الإلكتروني أو كلمة المرور غير صحيحة', code, { failuresLeft: body.failures_left })
  }
  if (code === 'SOURCE_LOCKED') {
    return new LoginGatewayError('أُوقف الدخول مؤقتاً من هذا الجهاز لمدة خمس دقائق. يمكنك التواصل مع الدعم.', code, { lockedUntil: body.locked_until })
  }
  if (code === 'SESSION_LIMIT_REACHED') {
    return new LoginGatewayError(
      'الحساب مفتوح على جهاز آخر — يمكنك إنهاء الجلسة السابقة والانتقال إلى هذا الجهاز',
      code,
      {
        maxSessions: body.max,
        activeSessions: body.active,
        activeList: body.others ?? [],
        requiresDeviceCode: body.requires_code === true,
      },
    )
  }
  if (code === 'DEVICE_CODE_REQUIRED') {
    return new LoginGatewayError(
      'هذا حساب حسّاس: لن يتم الانتقال إلا برمز الموافقة من جهازك الحالي',
      'SESSION_LIMIT_REACHED',
      { maxSessions: body.max, activeSessions: body.active, activeList: body.others ?? [], requiresDeviceCode: true },
    )
  }
  if (code === 'AUTH_THROTTLED') return new LoginGatewayError('الخدمة قيّدت المحاولات مؤقتاً — انتظر قليلاً ثم أعد المحاولة', code)
  // المهلة ليست دليل شبكة سيئة: القياس يُظهر أن خادم المنصّة نفسه يتعثّر بينما
  // المصادقة سليمة. لذا لا نلوم شبكة المستخدم — نقول ما حدث ونطلب إعادة المحاولة.
  if (code === 'AUTH_TIMEOUT') return new LoginGatewayError('لم تستجب خدمة الدخول خلال 20 ثانية — قد يكون انقطاعاً مؤقتاً في الخادم. أعد المحاولة بعد لحظات', code)
  if (code === 'AUTH_SESSION_TIMEOUT') return new LoginGatewayError('تأخر تثبيت الجلسة على هذا الجهاز — أعد المحاولة', code)
  if (code === 'AUTH_UNAVAILABLE') return new LoginGatewayError('خدمة الدخول غير متاحة الآن (انقطاع مؤقت في الخادم) — أعد المحاولة بعد قليل', code)
  if (code === 'LOGIN_GUARD_UNAVAILABLE' || code === 'CONFIGURATION') return new LoginGatewayError('تعذر التحقق الآمن من حالة الدخول — حاول لاحقاً', code)
  if (code === 'INVALID_INPUT') return new LoginGatewayError('تحقق من البريد الإلكتروني وكلمة المرور', code)
  if (code === 'EMPTY_RESULT' || code === 'ROLES_UNAVAILABLE') return new LoginGatewayError('تعذر قراءة صلاحيات الحساب الآن — أعد المحاولة بعد لحظات', 'ROLES_UNAVAILABLE')
  return new LoginGatewayError('تعذر الاتصال بخدمة الدخول — حاول مرة أخرى', 'AUTH_NETWORK')
}

export const auth = {
  async login(
    email: string,
    password: string,
    options: { switchDevice?: boolean; deviceCode?: string } = {},
  ): Promise<SessionUser> {
    const normalizedEmail = email.trim().toLowerCase()
    let data: { session?: { access_token: string; refresh_token: string; user?: { id: string; email?: string | null } } | null } | null = null
    let error: unknown = null

    try {
      const result = await withTimeout(
        supabase.functions.invoke<{ session?: { access_token: string; refresh_token: string; user?: { id: string; email?: string | null } } }>('staff-login', {
          body: {
            email: normalizedEmail,
            password,
            source_id: getLoginSourceId(),
            ...(options.switchDevice ? { switch: true } : {}),
            ...(options.deviceCode ? { device_code: options.deviceCode.trim() } : {}),
          },
        }),
        LOGIN_REQUEST_TIMEOUT_MS,
        'LOGIN_TIMEOUT',
      )
      data = result.data
      error = result.error
    } catch (thrown) {
      // لا نمرر خطأ الشبكة الخام إلى logger؛ قد يحوي تفاصيل طلب المصادقة.
      if (thrown instanceof TimeoutError) {
        throw new LoginGatewayError('لم تستجب خدمة الدخول خلال 20 ثانية — تحقق من الشبكة ثم أعد المحاولة', 'AUTH_TIMEOUT')
      }
      throw new LoginGatewayError('تعذر الاتصال بخدمة الدخول — تحقق من الشبكة ثم أعد المحاولة', 'AUTH_NETWORK')
    }

    if (error || !data?.session?.access_token || !data.session.refresh_token) {
      throw await toLoginGatewayError(error)
    }

    let sessionData: Awaited<ReturnType<typeof supabase.auth.setSession>>['data']
    try {
      const setResult = await withTimeout(
        supabase.auth.setSession({
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token,
        }),
        SESSION_BOOT_TIMEOUT_MS,
        'AUTH_SESSION_TIMEOUT',
      )
      sessionData = setResult.data
      if (setResult.error || !sessionData?.user) {
        throw new LoginGatewayError('تعذر حفظ جلسة الدخول — أعد المحاولة', 'AUTH_SESSION_FAILED')
      }
    } catch (thrown) {
      if (thrown instanceof LoginGatewayError) throw thrown
      if (thrown instanceof TimeoutError) {
        throw new LoginGatewayError('تأخر تثبيت الجلسة على هذا الجهاز — أعد المحاولة', 'AUTH_SESSION_TIMEOUT')
      }
      throw new LoginGatewayError('تعذر حفظ جلسة الدخول — أعد المحاولة', 'AUTH_SESSION_FAILED')
    }

    return auth.buildSessionUser(sessionData.user.id, sessionData.user.email ?? null)
  },

  async logout(): Promise<void> {
    await sdkVoid(supabase.auth.signOut())
  },

  async getSession(): Promise<SessionUser | null> {
    const { data } = await supabase.auth.getSession()
    if (!data.session?.user) return null
    return auth.buildSessionUser(data.session.user.id, data.session.user.email ?? null)
  },

  /** رمز الوصول الحالي (JWT) — لتمرير هوية المستخدم لتضمينات محمية */
  async getAccessToken(): Promise<string | null> {
    const { data } = await supabase.auth.getSession()
    return data.session?.access_token ?? null
  },

  /**
   * مستمع تغيّر الجلسة (تسجيل دخول/تحديث توكن/خروج) — لتحديث تضمينات
   * تحتاج رمزاً حياً (مثل iframe مصمم التدفقات). يعيد دالة الإلغاء.
   */
  onAuthStateChange(callback: (accessToken: string | null) => void): () => void {
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      callback(session?.access_token ?? null)
    })
    return () => data.subscription.unsubscribe()
  },

  /**
   * يبني SessionUser من الحساب + أدواره في user_roles
   *
   * ## عطل الإنتاج الذي يمنعه `sdkMaybe` هنا
   * كان الاسم الكامل يُقرأ بـ `sdkGuard(...maybeSingle())`. و`maybeSingle`
   * **تُرجع `data: null` بلا خطأ** حين لا يوجد صفّ — وهو نتيجة مشروعة لا
   * فشل. لكن `sdkGuard` يرفض `null` صراحةً ويُطلق `EMPTY_RESULT`، فينفجر
   * بناء الجلسة **كله** لمستخدم حسابه بلا صفّ في `employees`: لا أدوار، لا
   * بوابة، وشاشة خطأ بدل التطبيق.
   *
   * الحساب بلا صفّ موظف حالة واقعية ومتوقعة (حسابات إدارية/متعاقدين/مدير
   * نظام لم يُربط بموظف). الاسم الكامل تكميلي — غيابه لا يجوز أن يمنع الدخول.
   * لذا يُقرأ بـ `sdkMaybe` الذي يتيح `null` ويُبقي توحيد أخطاء الشبكة.
   *
   * الأدوار تُقرأ بـ `sdkGuard` كما هي: مصفوفة فارغة ليست `null`، وفشل
   * قراءتها فعلاً فشل — لا نُخفيه.
   */
  async buildSessionUser(userId: string, email: string | null): Promise<SessionUser> {
    /** قراءة الأدوار: مهلة قصيرة + محاولة ثانية واحدة قبل الاستسلام */
    const readRoles = async (): Promise<Array<{ role: Role }>> =>
      sdkGuard(
        withTimeout(
          // المُنشئ thenable لا Promise — يُغلَّف ليصلح للمهلة بلا تغيير سلوكه.
          Promise.resolve(supabase.from('user_roles').select('role').eq('user_id', userId)),
          ROLES_TIMEOUT_MS,
          'ROLES_TIMEOUT',
        ),
      )

    // سقف زمني صريح: تعثّر PostgREST كان يُبقي الوعد معلّقاً ⇒ دوّارة أبدية.
    // محاولة ثانية واحدة لأن تعثّر PostgREST متقطّع بطبيعته (يثبت ويعود في ثوانٍ).
    let rolesData: unknown
    try {
      rolesData = await readRoles()
    } catch (firstFailure) {
      if (firstFailure instanceof TimeoutError) rolesData = await readRoles()
      else throw firstFailure
    }
    // دفاع: شكل غير متوقّع لا يجوز أن ينفجر في وجه مستخدم سجّل دخوله للتوّ.
    const roles = (Array.isArray(rolesData) ? (rolesData as Array<{ role: Role }>) : [])
      .map((r) => r?.role)
      .filter((role): role is Role => typeof role === 'string' && role.length > 0)

    const fullNameData = await sdkMaybe<{ full_name: string }>(
      supabase.from('employees').select('full_name').eq('user_id', userId).maybeSingle(),
    )

    return {
      id: userId,
      email,
      fullName: fullNameData?.full_name ?? null,
      roles,
      primaryRole: ROLE_PRIORITY.find((r) => roles.includes(r)) ?? 'employee',
    }
  },
}
