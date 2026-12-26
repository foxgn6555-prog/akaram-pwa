/**
 * Edge Function: admin-users — عمليات إدارة المستخدمين (وحدة إدارة المستخدمين)
 * الأكشنات (body.action):
 *  · create         (افتراضي) — إنشاء حساب + دور + ربط موظف
 *  · update_email   — تغيير بريد الحساب بواسطة تقنية المعلومات، بما فيه حسابها
 *  · set_ban        — تعطيل/تفعيل حساب بواسطة تقنية المعلومات (منع الذات)
 *  · reset_password — إعادة تعيين كلمة المرور بواسطة تقنية المعلومات، بما فيه حسابها
 * الأمان:
 *  1) JWT إلزامي من المتصل (supabase.functions.invoke يرسله)
 *  2) إدارة النظام لتقنية المعلومات؛ HR ينشئ الحسابات العادية فقط
 *  3) service_role مستخدم داخل الدالة فقط — لا يلمسه العميل أبداً
 *  4) تدقيق: كل عملية تُسجَّل في audit_logs
 */
import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders, handleCors } from '../_shared/cors.ts'

/* mirror لـ ASSIGNABLE_ROLES في src/features/user-management/types.ts */
const VALID_ROLES = [
  'employee',
  'hr_officer',
  'department_manager',
  'finance_officer',
  'it_admin',
  'super_admin',
  'field_ops',
  'admin_ops',
  'maintenance',
  'transfer_station',
  'executive_director',
  'deputy_director',
  'ops_room',
  'ops_room_manager',   // 00400: بوابة مدير غرفة العمليات
  'complaints_officer',
  'media_officer',
  'central_garage_officer',
  'follow_up',
  'baghdad_amanah',
]
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/* ~100 سنة — للتعطيل الدائم عبر ban_duration */
const PERMANENT_BAN = '876000h'

const createAdminClient = (url: string, key: string) =>
  createClient(url, key, { auth: { persistSession: false } })
type AdminClient = ReturnType<typeof createAdminClient>
type Body = Record<string, unknown>

Deno.serve(async (req: Request) => {
  const corsResponse = handleCors(req)
  if (corsResponse) return corsResponse

  try {
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
    const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return json({ error: 'NO_AUTH' }, 401)
    }

    const admin = createAdminClient(SUPABASE_URL, SERVICE_ROLE)

    // ① من هو المتصل؟
    const { data: callerData, error: callerError } = await admin.auth.getUser(
      authHeader.replace('Bearer ', ''),
    )
    if (callerError || !callerData.user) return json({ error: 'INVALID_CALLER' }, 401)
    const callerId = callerData.user.id

    // ② هل يملك دوراً مصرحاً؟
    const { data: roleRows } = await admin.from('user_roles').select('role').eq('user_id', callerId)
    const callerRoles: string[] = (roleRows ?? []).map((r: { role: string }) => r.role)
    if (!callerRoles.some((r) => ['it_admin', 'hr_officer'].includes(r))) {
      return json({ error: 'FORBIDDEN' }, 403)
    }

    // ③ التوجيه حسب الأكشن: صلاحيات الحسابات الحساسة لتقنية المعلومات الأعلى فقط.
    const body: Body = await req.json()
    const action = String(body.action ?? 'create')

    if (action === 'create') return await createUser(admin, callerId, callerRoles, body)
    if (['update_email', 'set_ban', 'reset_password'].includes(action) && !callerRoles.includes('it_admin')) {
      return json({ error: 'FORBIDDEN' }, 403)
    }
    if (action === 'update_email') return await updateEmail(admin, callerId, callerRoles, body)
    if (action === 'set_ban') return await setBan(admin, callerId, body)
    if (action === 'reset_password') return await resetPassword(admin, callerId, body)
    return json({ error: 'BAD_ACTION' }, 400)
  } catch {
    return json({ error: 'INTERNAL' }, 500)
  }
})

/** تدقيق موحّد لكل عمليات auth (الجداول الحساسة) */
async function audit(
  admin: AdminClient,
  actorId: string,
  action: string,
  targetUserId: string,
  detail: Record<string, unknown>,
): Promise<void> {
  await admin.from('audit_logs').insert({
    table_name: 'auth_users',
    record_id: targetUserId,
    operation: 'UPDATE',
    new_row: { action, ...detail },
    actor_id: actorId,
    actor_role: 'edge:admin-users',
  })
}

/**
 * create — إنشاء حساب جديد: auth + دور + ربط موظف
 * (نفس العقد السابق — backward compatible، مع قائمة أدوار كاملة)
 */
async function createUser(
  admin: AdminClient,
  callerId: string,
  callerRoles: string[],
  body: Body,
): Promise<Response> {
  const email = String(body.email ?? '')
    .trim()
    .toLowerCase()
  const password = String(body.password ?? '')
  const role = String(body.role ?? '')
  const fullName = String(body.full_name ?? '').trim()
  const employeeNumber = String(body.employee_number ?? '').trim()
  // 00377: ربط بسجل موظف قائم — المسار الصحيح لحساب موظف موجود في الموارد البشرية
  const linkEmployeeId = String(body.link_employee_id ?? '').trim()
  const departmentId = body.department_id ? String(body.department_id) : null
  const jobTitle = body.job_title ? String(body.job_title).trim() : null
  const isManager = role === 'department_manager'
  const isGarageOfficer = role === 'central_garage_officer'
  const garageParentSector = String(body.garage_parent_sector ?? '')
  // 00158: حساب المتعهد (role = employee) يُسند إلى مسؤول قسم؛ المنطقة من مناطقه (تلقائية إن كانت واحدة)
  const isContractor = role === 'employee'
  const contractorManagerId = body.contractor_manager_id ? String(body.contractor_manager_id) : ''
  const contractorSectorRaw = Number(body.contractor_sector_id)
  const contractorSectorId = Number.isInteger(contractorSectorRaw) && contractorSectorRaw >= 1 && contractorSectorRaw <= 8 ? contractorSectorRaw : null
  // 00160: مسؤول القاطع (role = admin_ops) — القواطع الأم (متعددة) + ربط HR إلزامي
  const isSectorManager = role === 'admin_ops'
  const smParents = Array.isArray(body.sector_manager_parent_sectors) ? (body.sector_manager_parent_sectors as unknown[]).map(String) : []

  if (!EMAIL_RE.test(email)) return json({ error: 'BAD_EMAIL' }, 400)
  if (password.length < 8 || !/[A-Za-z\u0600-\u06FF]/.test(password) || !/[0-9]/.test(password))
    return json({ error: 'WEAK_PASSWORD' }, 400)
  if (!VALID_ROLES.includes(role)) return json({ error: 'BAD_ROLE' }, 400)
  // 00161: العمليات الميدانية موظف — ربط HR إلزامي (لطلباته وسلاسل الموافقات)
  if (role === 'field_ops' && !employeeNumber) return json({ error: 'FIELD_OPS_EMPLOYEE_REQUIRED' }, 400)
  if (!fullName) return json({ error: 'NAME_REQUIRED' }, 400)
  if (departmentId && !UUID_RE.test(departmentId)) return json({ error: 'BAD_DEPARTMENT' }, 400)
  if (jobTitle && jobTitle.length > 100) return json({ error: 'JOB_TITLE_TOO_LONG' }, 400)

  // IT هي أعلى صلاحية؛ المدير المفوض دور بوابة عادي ولا يمنح الأدوار العليا.
  if (['it_admin', 'super_admin'].includes(role) && !callerRoles.includes('it_admin')) {
    return json({ error: 'FORBIDDEN_ROLE' }, 403)
  }

  if (isGarageOfficer && !['karrada', 'zaafaraniya'].includes(garageParentSector)) {
    return json({ error: 'GARAGE_PARENT_SECTOR_REQUIRED' }, 400)
  }
  if (isSectorManager) {
    if (smParents.length === 0 || smParents.some((p) => !['karrada', 'zaafaraniya'].includes(p))) return json({ error: 'SECTOR_MANAGER_SECTORS_REQUIRED' }, 400)
    if (!employeeNumber) return json({ error: 'SECTOR_MANAGER_EMPLOYEE_REQUIRED' }, 400)
  }
  let contractorSector: number | null = contractorSectorId
  if (isContractor) {
    if (!UUID_RE.test(contractorManagerId)) return json({ error: 'CONTRACTOR_MANAGER_REQUIRED' }, 400)
    const { data: mp } = await admin.from('manager_profiles').select('sectors').eq('user_id', contractorManagerId).maybeSingle()
    const sectors: number[] = (mp?.sectors as number[] | undefined) ?? []
    if (!mp || sectors.length === 0) return json({ error: 'CONTRACTOR_MANAGER_INVALID' }, 400)
    if (contractorSector === null) {
      if (sectors.length !== 1) return json({ error: 'CONTRACTOR_SECTOR_REQUIRED' }, 400)
      contractorSector = sectors[0]
    }
    if (!sectors.includes(contractorSector)) return json({ error: 'CONTRACTOR_SECTOR_NOT_MANAGERS' }, 400)
    const { data: taken } = await admin.from('contractor_profiles').select('user_id').eq('sector_id', contractorSector).eq('is_active', true).maybeSingle()
    if (taken) return json({ error: 'CONTRACTOR_SECTOR_TAKEN' }, 409)
  }

  // تحقق مسؤول القسم قبل أي إنشاء — شفت صالح ومنطقة واحدة حتى جميع المناطق الثماني
  const managerShift = String(body.manager_shift ?? '')
  const managerSectors = [
    ...new Set(
      Array.isArray(body.manager_sectors)
        ? (body.manager_sectors as unknown[])
            .map(Number)
            .filter((n) => Number.isInteger(n) && n >= 1 && n <= 8)
        : [],
    ),
  ].sort((a, b) => a - b)
  if (isManager) {
    // 00376: الشفت من شفتات الموارد البشرية (hr_shifts.code) لا قائمة ثابتة
    const { data: shiftRow } = managerShift
      ? await admin.from('hr_shifts').select('code').eq('code', managerShift).eq('is_active', true).maybeSingle()
      : { data: null }
    if (!shiftRow) {
      return json({ error: 'MANAGER_SHIFT_REQUIRED' }, 400)
    }
    if (managerSectors.length < 1 || managerSectors.length > 8) {
      return json({ error: 'MANAGER_SECTORS_REQUIRED' }, 400)
    }
  }

  // ─── ربط سجل موظف (00377) ────────────────────────────────────────────────
  //
  // عطل «الرقم الوظيفي يظهر كمستخدم»: كان أي رقم وظيفي موجود يرفض الإنشاء
  // (EMPLOYEE_NUMBER_TAKEN)، والفراغ يولّد EMP/MGR-xxxxxxxx وينشئ موظفاً
  // مكرَّراً. فلم يكن هناك أي مسار لربط حساب بموظف قائم.
  //
  // المسارات الآن، بهذا الترتيب:
  //   ① link_employee_id  ⇒ ربط صريح بسجل قائم (يفوز على كل شيء)
  //   ② employee_number   ⇒ يبحث عن السجل: موجود؟ يُربط. غير موجود؟ يُنشأ به.
  //   ③ لا شيء            ⇒ يُولَّد رقم — لكن فقط للأدوار التي لا يُتوقع لها
  //                          سجل HR مسبق (حسابات البوابات/المزوّدين).
  //
  // القيود تحمي الباقي: employees_user_id_key (موظف واحد لكل حساب)
  // و employees_employee_number_key (رقم واحد لكل سجل) كلاهما UNIQUE.
  type LinkTarget = { id: string; employee_number: string; full_name: string; user_id: string | null }
  let linkTarget: LinkTarget | null = null

  if (linkEmployeeId) {
    if (!UUID_RE.test(linkEmployeeId)) return json({ error: 'BAD_EMPLOYEE_ID' }, 400)
    const { data: row } = await admin
      .from('employees')
      .select('id, employee_number, full_name, user_id')
      .eq('id', linkEmployeeId)
      .maybeSingle()
    if (!row) return json({ error: 'EMPLOYEE_NOT_FOUND' }, 404)
    if (row.user_id && row.user_id !== callerId) {
      return json({ error: 'EMPLOYEE_ALREADY_LINKED' }, 409)
    }
    // الرقم الوظيفي المذكور يجب أن يطابق السجل — لا نسمح برقمين لحساب واحد
    if (employeeNumber && employeeNumber !== row.employee_number) {
      return json({ error: 'EMPLOYEE_NUMBER_MISMATCH' }, 400)
    }
    linkTarget = row as LinkTarget
  } else if (employeeNumber) {
    const { data: row } = await admin
      .from('employees')
      .select('id, employee_number, full_name, user_id')
      .eq('employee_number', employeeNumber)
      .maybeSingle()
    if (row) {
      // السجل موجود ⇒ نربطه بدل رفض الطلب أو إنشاء نسخة مكرَّرة
      if (row.user_id && row.user_id !== callerId) {
        return json({ error: 'EMPLOYEE_ALREADY_LINKED' }, 409)
      }
      linkTarget = row as LinkTarget
    }
  }

  // إنشاء مستخدم auth
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  })
  if (createError || !created.user) {
    const code = (createError?.message ?? '').includes('already') ? 'EMAIL_TAKEN' : 'CREATE_FAILED'
    return json({ error: code, detail: createError?.message }, 409)
  }
  const userId = created.user.id

  // تعيين الدور (يمر عبر RPC ليُدقَّن في audit_logs)
  // p_actor = المتصل الحقيقي المصادق عليه في الدالة — مصدره JWT العميل
  // (بدونه auth.uid() = NULL تحت service_role فيرفض app.set_user_role)
  const { error: roleError } = await admin.rpc('set_user_role', {
    p_user_id: userId,
    p_role: role,
    p_grant: true,
    p_actor: callerId,
  })
  if (roleError) {
    // تراجع نظيف: لا نترك مستخدماً بلا دور
    await admin.auth.admin.deleteUser(userId)
    return json({ error: 'ROLE_ASSIGN_FAILED', detail: roleError.message }, 500)
  }

  // ربط سجل موظف — **كل حساب**، لا الأدوار الإدارية فقط.
  // مسؤول القسم يُربط دائماً لأن اسمه في كتب الطلبات يُشتق من employees.full_name.
  //
  // ## لماذا كل حساب (عطل lvn@akram.iq)
  // كان الشرط «رقم وظيفي أو مسؤول قسم»: أي أن `ops_room` وحسابات
  // البوابات الأخرى تُنشأ **بلا صفّ موظف** ما لم يُزوَّد رقم وظيفي يدوياً.
  // وحينها `buildSessionUser` يقرأ `employees.full_name` فيعود `null`، واسم
  // المستخدم يصير فارغاً في كل الواجهة، وتفشل الاستعلامات المرتبطة بالموظف.
  // (وكان ذلك يُسقط الجلسة كلياً قبل إصلاح sdkMaybe/sdkGuard.)
  //
  // الربط الآن غير مشروط، لكن مصدره يتغيّر (00377):
  //   · سجل قائم (بـlink_employee_id أو برقم وظيفي موجود) ⇒ UPDATE للربط فقط
  //   · لا سجل ⇒ رقم مولَّد: مسؤول قسم/قاطع ⇒ MGR-<8>، غيره ⇒ EMP-<8>
  // المُعرّف UUID فريد، فالبادئة + 8 أحرف تكفي عملياً، ونمنع التصادم بفحص
  // مسبق احترازي بدل الاعتماد على قيد UNIQUE لينفجر الطلب.
  {
    if (linkTarget) {
      // ①/② سجل قائم ⇒ UPDATE للربط فقط. لا نلمس الرقم ولا الاسم ولا القسم —
      // بيانات الموارد البشرية هي المرجع، وشاشة المستخدمين تعرضها كما هي.
      const { error: linkError } = await admin
        .from('employees')
        .update({ user_id: userId })
        .eq('id', linkTarget.id)
      if (linkError) {
        await admin.auth.admin.deleteUser(userId)
        return json({ error: 'EMPLOYEE_LINK_FAILED', detail: linkError.message }, 500)
      }
    } else {
      // ③ لا سجل ⇒ رقم مولَّد (حسابات إدارية/بوابات بلا سجل HR مسبق).
      let empNumber = employeeNumber
      if (!empNumber) {
        const prefix = isManager || isSectorManager ? 'MGR' : 'EMP'
        empNumber = `${prefix}-${userId.replace(/-/g, '').slice(0, 8).toUpperCase()}`
        for (let len = 8; len < 32; len += 4) {
          const { data: clash } = await admin
            .from('employees')
            .select('id')
            .eq('employee_number', empNumber)
            .maybeSingle()
          if (!clash) break
          empNumber = `${prefix}-${userId.replace(/-/g, '').slice(0, len + 4).toUpperCase()}`
        }
      }
      const { error: empError } = await admin.from('employees').insert({
        user_id: userId,
        employee_number: empNumber,
        full_name: fullName,
        department_id: departmentId,
        job_title: jobTitle ?? (isManager ? 'مسؤول قسم' : null),
      })
      if (empError) {
        // الربط إلزامي لكل الأدوار: حساب بلا صفّ موظف = حساب بلا اسم ولا
        // بيانات وظيفية (عطل lvn@akram.iq). لا نُبقي حساباً نصف مُنشأ.
        await admin.auth.admin.deleteUser(userId)
        return json({ error: 'EMPLOYEE_LINK_FAILED', detail: empError.message }, 500)
      }
    }
  }

  // إسناد مسؤول القسم: ملف الشفت والقواطع (تحققه المسبق تم أعلاه قبل الإنشاء)
  if (isManager) {
    const { error: profileError } = await admin.from('manager_profiles').insert({
      user_id: userId,
      shift: managerShift,
      sectors: managerSectors,
    })
    if (profileError) {
      // مسؤول بلا ملف قواطع = حساب معطّل فعلياً — تراجع نظيف
      await admin.auth.admin.deleteUser(userId)
      return json({ error: 'MANAGER_PROFILE_FAILED', detail: profileError.message }, 500)
    }
  }

  if (isContractor) {
    // المنطقة/الشفت يُتحقق منهما ويُشتقان أيضاً في trigger app.contractor_profile_validate
    const { error: contractorError } = await admin.from('contractor_profiles').insert({
      user_id: userId,
      manager_user_id: contractorManagerId,
      sector_id: contractorSector,
      assigned_by: callerId,
    })
    if (contractorError) {
      await admin.auth.admin.deleteUser(userId)
      return json({ error: 'CONTRACTOR_PROFILE_FAILED', detail: contractorError.message }, 500)
    }
    await admin.from('contractor_audit_log').insert({ actor_id: callerId, action: 'assign', contractor_user_id: userId, sector_id: contractorSector, after_data: { manager_user_id: contractorManagerId, sector_id: contractorSector } })
  }

  if (isSectorManager) {
    const { error: smError } = await admin.from('sector_manager_profiles').insert({ user_id: userId, parent_sectors: [...new Set(smParents)].sort(), created_by: callerId })
    if (smError) {
      await admin.auth.admin.deleteUser(userId)
      return json({ error: 'SECTOR_MANAGER_PROFILE_FAILED', detail: smError.message }, 500)
    }
  }

  if (isGarageOfficer) {
    const { error: garageProfileError } = await admin.from('garage_user_profiles').insert({
      user_id: userId,
      parent_sector: garageParentSector,
    })
    if (garageProfileError) {
      await admin.auth.admin.deleteUser(userId)
      return json({ error: 'GARAGE_PROFILE_FAILED', detail: garageProfileError.message }, 500)
    }
  }

  await audit(admin, callerId, 'create', userId, {
    email,
    role,
    ...(isGarageOfficer ? { garage_parent_sector: garageParentSector } : {}),
    ...(isContractor ? { contractor_manager_id: contractorManagerId, contractor_sector_id: contractorSector } : {}),
    ...(isSectorManager ? { sector_manager_parent_sectors: smParents } : {}),
  })
  return json({ user_id: userId, email, role }, 200)
}

/** update_email — تغيير بريد أي حساب، بما فيه حساب IT نفسها */
async function updateEmail(admin: AdminClient, callerId: string, callerRoles: string[], body: Body): Promise<Response> {
  const userId = String(body.user_id ?? '')
  const email = String(body.email ?? '')
    .trim()
    .toLowerCase()
  if (!callerRoles.includes('it_admin')) return json({ error: 'FORBIDDEN' }, 403)
  if (!userId) return json({ error: 'USER_REQUIRED' }, 400)
  if (!EMAIL_RE.test(email)) return json({ error: 'BAD_EMAIL' }, 400)

  const { error } = await admin.auth.admin.updateUserById(userId, {
    email,
    email_confirm: true,
  })
  if (error) {
    const code =
      error.message.includes('already been registered') || error.message.includes('already')
        ? 'EMAIL_TAKEN'
        : 'UPDATE_FAILED'
    return json({ error: code, detail: error.message }, 409)
  }

  await audit(admin, callerId, 'update_email', userId, { email })
  return json({ ok: true, email }, 200)
}

/** set_ban — تعطيل/تفعيل حساب (الذات ممنوع — منع قفل النظام) */
async function setBan(admin: AdminClient, callerId: string, body: Body): Promise<Response> {
  const userId = String(body.user_id ?? '')
  const banned = body.banned === true
  if (!userId) return json({ error: 'USER_REQUIRED' }, 400)
  if (userId === callerId) return json({ error: 'SELF_FORBIDDEN' }, 403)

  const { error } = await admin.auth.admin.updateUserById(userId, {
    ban_duration: banned ? PERMANENT_BAN : 'none',
  })
  if (error) return json({ error: 'BAN_FAILED', detail: error.message }, 500)

  await audit(admin, callerId, banned ? 'ban' : 'unban', userId, { banned })
  return json({ ok: true, banned }, 200)
}

/** reset_password — إعادة تعيين كلمة مرور (نفس سياسة القوة) */
async function resetPassword(admin: AdminClient, callerId: string, body: Body): Promise<Response> {
  const userId = String(body.user_id ?? '')
  const password = String(body.password ?? '')
  if (!userId) return json({ error: 'USER_REQUIRED' }, 400)
  if (password.length < 8 || !/[A-Za-z\u0600-\u06FF]/.test(password) || !/[0-9]/.test(password)) {
    return json({ error: 'WEAK_PASSWORD' }, 400)
  }

  const { error } = await admin.auth.admin.updateUserById(userId, { password })
  if (error) return json({ error: 'RESET_FAILED', detail: error.message }, 500)

  await audit(admin, callerId, 'reset_password', userId, {})
  return json({ ok: true }, 200)
}

function json(payload: unknown, status: number): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}
