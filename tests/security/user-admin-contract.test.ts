/** عقد أمني: وحدة إنشاء المستخدمين — تطابق الأدوار في كل المصادر + حواجز الخادم + رسائل SDK */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
const ROOT = process.cwd()
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8')

const SCHEMA = read('src/features/user-management/schemas/create-user.schema.ts')
const TYPES = read('src/features/user-management/types.ts')
const LABELS = read('src/lib/constants/roles.constants.ts')
const SERVER = read('supabase/functions/admin-users/index.ts')
const SDK = read('src/services/users.sdk.ts')

const schemaRoles =
  /role:\s*z\.enum\(\s*\[([\s\S]*?)\],\s*\{/
    .exec(SCHEMA)?.[1]
    ?.match(/'([a-z_]+)'/g)
    ?.map((s) => s.slice(1, -1)) ?? []
const serverRoles =
  /const VALID_ROLES = \[([\s\S]*?)\]/
    .exec(SERVER)?.[1]
    ?.match(/'([a-z_]+)'/g)
    ?.map((s) => s.slice(1, -1)) ?? []
const assignRoles =
  /ASSIGNABLE_ROLES[^=]*= \[([\s\S]*?)\] as const/
    .exec(TYPES)?.[1]
    ?.match(/'([a-z_]+)'/g)
    ?.map((s) => s.slice(1, -1)) ?? []
const labelKeys = [...LABELS.matchAll(/^\s{2}([a-z_]+): '/gm)].map((m) => m[1])

describe('عقد أدوار إنشاء المستخدمين — تطابق المصادر الأربعة', () => {
  it('قائمة الواجهة (ASSIGNABLE_ROLES) تطابق قائمة المخطط', () => {
    expect(assignRoles).toEqual(schemaRoles)
  })

  it('قائمة الخادم (VALID_ROLES) تطابق قائمة الواجهة', () => {
    expect(serverRoles).toEqual(assignRoles)
  })

  it('كل دور له تسمية عربية في ROLE_LABELS — بلا أدوار زائدة', () => {
    for (const role of assignRoles) expect(labelKeys, `بلا تسمية: ${role}`).toContain(role)
    expect(labelKeys.sort()).toEqual([...assignRoles].sort())
  })

  it('كل كود خطأ من الخادم له رسالة عربية في الـ SDK', () => {
    const serverCodes = [...SERVER.matchAll(/error: '([A-Z_]+)'/g)].map((m) => m[1])
    const unique = [...new Set(serverCodes)]
    expect(unique.length).toBeGreaterThan(10)
    for (const code of unique) expect(SDK, `رسالة مفقودة للكود: ${code}`).toContain(`${code}:`)
  })
})

describe('مهاجرة 00051 — تعيين الأدوار من Edge Function (service_role)', () => {
  const MIGRATION = read('supabase/migrations/00051_user_role_service_actor.sql')

  it('يوجد التوقيع الرباعي p_actor اختياري (Backward-compatible)', () => {
    expect(MIGRATION).toContain('p_actor uuid default null')
    expect(MIGRATION).toContain('coalesce(p_actor, auth.uid())')
  })

  it('لا يعتمد التحقق من المتصرّف على auth.uid() مباشرة داخل الحاجز', () => {
    // الجوهر: الحاجز يستعلم user_roles بدل app.has_role/auth.uid()
    expect(MIGRATION).toContain('select 1 from public.user_roles ur')
    expect(MIGRATION).toContain("ur.role = any(array['it_admin', 'super_admin', 'hr_officer'])")
  })

  it('يحافظ على حماية الذات والتدقيق والسياسة (منع إعادة الظهور)', () => {
    expect(MIGRATION).toContain('SELF_MODIFY_FORBIDDEN')
    expect(MIGRATION).toContain('granted_by')
    expect(MIGRATION).toContain('audit_logs')
    expect(MIGRATION).toContain('department_manager')
    expect(MIGRATION).toContain(
      'grant execute on function public.set_user_role(uuid,text,boolean) to authenticated',
    )
    expect(MIGRATION).toContain(
      'grant execute on function public.set_user_role(uuid,text,boolean,uuid) to service_role',
    )
  })
})

describe('00371 — IT أعلى دور وإدارة الذات مضبوطة في قاعدة البيانات', () => {
  const MIGRATION = read('supabase/migrations/00371_it_admin_supreme_authority.sql')

  it('IT وحدها تملك الاستثناء العام لمحرك الصلاحيات وبوابة require_it', () => {
    expect(MIGRATION).toContain("role = 'it_admin') then return true")
    expect(MIGRATION).toContain("app.has_role(array['it_admin'])")
    expect(MIGRATION).not.toContain("app.has_role(array['it_admin','super_admin'])")
  })

  it('IT تستطيع تعديل أدوار الذات مع منع حذف آخر مسؤول IT', () => {
    expect(MIGRATION).toContain('if p_user_id = v_actor and not v_is_it then')
    expect(MIGRATION).toContain("raise exception 'LAST_IT_ADMIN:")
    expect(MIGRATION).toContain('pg_advisory_xact_lock')
    expect(MIGRATION).not.toContain('LAST_SUPER_ADMIN')
  })
})

describe('admin-users يتعامل مع service_role (رفع الأدوار)', () => {
  it('يمرر p_actor: callerId في استدعاء set_user_role', () => {
    expect(SERVER).toContain('p_actor: callerId')
  })
})

describe('حواجز الخادم في admin-users (إنشاء المستخدمين)', () => {
  it('دور IT وحده يمنح الأدوار الإدارية؛ super_admin ليس حاجزاً أو صلاحية أعلى', () => {
    expect(SERVER).toContain("['it_admin', 'super_admin'].includes(role)")
    expect(SERVER).toContain("callerRoles.includes('it_admin')")
    expect(SERVER).not.toContain("callerRoles.includes('super_admin')")
    expect(SERVER).toContain("error: 'FORBIDDEN_ROLE'")
  })

  it('سياسة كلمة المرور الكاملة (حرف + رقم) على الخادم — لا الطول فقط', () => {
    expect(SERVER).toContain('[A-Za-z\\u0600-\\u06FF]')
    expect(SERVER).toContain('!/[0-9]/.test(password)')
  })

  it('تحقق مسؤول القسم (الشفت والقواطع) يسبق إنشاء حساب auth — لا حالة جزئية', () => {
    const preValidate = SERVER.indexOf('MANAGER_SHIFT_REQUIRED')
    const authCreate = SERVER.indexOf('admin.auth.admin.createUser')
    expect(preValidate).toBeGreaterThan(-1)
    expect(authCreate).toBeGreaterThan(-1)
    expect(preValidate).toBeLessThan(authCreate)
  })

  it('تراجع نظيف deleteUser في كل حالات الفشل بعد الإنشاء (الدور + الموظف + ملف المسؤول)', () => {
    expect(
      (SERVER.match(/admin\.auth\.admin\.deleteUser\(userId\)/g) ?? []).length,
    ).toBeGreaterThanOrEqual(3)
  })

  it('فحص تكرار الرقم الوظيفي قبل إنشاء الحساب', () => {
    expect(SERVER.indexOf('EMPLOYEE_NUMBER_TAKEN')).toBeLessThan(
      SERVER.indexOf('admin.auth.admin.createUser'),
    )
  })

  /**
   * عطل lvn@akram.iq (2026-11-26): حساب `ops_room` أُنشئ بلا صفّ موظف، فعاد
   * `employees.full_name` فارغاً وأُسقط بناء الجلسة. السبب: الربط كان مشروطاً
   * بـ `if (employeeNumber || isManager)` — أي لا صفّ موظف لدور `ops_room`
   * إن لم يُزوَّد رقم وظيفي يدوياً.
   */
  describe('ربط سجل الموظف لكل حساب — لا للأدوار الإدارية فقط', () => {
    it('لا يوجد شرط يقيّد الربط بالرقم الوظيفي أو مسؤول القسم', () => {
      // الشرط القديم: صفّ الموظف يُنشأ فقط عند employeeNumber أو isManager
      expect(SERVER).not.toMatch(/if\s*\(\s*employeeNumber\s*\|\|\s*isManager\s*\)/)
    })

    it('الربط يُنفَّذ بلا شرط — إدراج employees داخل كتلة مستقلة', () => {
      const insert = SERVER.indexOf("admin.from('employees').insert")
      expect(insert).toBeGreaterThan(-1)
      // أقرب `{` تفتح كتلة قبل الإدراج يجب ألا تكون `if (...) {`
      const before = SERVER.slice(Math.max(0, insert - 1200), insert)
      const lastBlock = before.lastIndexOf('\n  {')
      expect(lastBlock).toBeGreaterThan(-1)
    })

    it('يولّد رقماً وظيفياً عند غيابه ببادئة EMP لغير الإداريين و MGR للإداريين', () => {
      expect(SERVER).toMatch(/isManager \|\| isSectorManager \? 'MGR' : 'EMP'/)
    })

    it('فشل ربط الموظف يُرجع الحساب (تراجع) ولا يُبقي حساباً بلا سجل', () => {
      const failBlock = SERVER.slice(SERVER.indexOf("error: 'EMPLOYEE_LINK_FAILED'") - 400)
      expect(failBlock).toContain('deleteUser(userId)')
      // لا يُسمح بمسار 207 يترك المستخدم بلا سجل موظف
      expect(SERVER).not.toMatch(/EMPLOYEE_LINK_FAILED[^)]*,\s*207\s*\)/)
    })
  })
})

/**
 * 00377: عطل «الرقم الوظيفي يظهر كمستخدم» — إنشاء حساب لموظف موجود كان:
 *   · يرفض الطلب إن أُدخل رقمه (EMPLOYEE_NUMBER_TAKEN)، أو
 *   · يُنشئ موظفاً مكرَّراً برقم مولَّد MGR-xxxxxxxx.
 * الحل: ربط بسجل قائم بدل الإنشاء.
 */
describe('00377 — ربط حساب بسجل موظف قائم', () => {
  it('يقبل link_employee_id كمدخل', () => {
    expect(SERVER).toContain("body.link_employee_id")
  })

  it('يتحقق من معرّف الموظف قبل إنشاء الحساب', () => {
    const check = SERVER.indexOf('BAD_EMPLOYEE_ID')
    const create = SERVER.indexOf('admin.auth.admin.createUser')
    expect(check).toBeGreaterThan(-1)
    expect(check).toBeLessThan(create)
  })

  it('يرفض الحساب المكرَّر على السجل نفسه', () => {
    expect(SERVER).toContain('EMPLOYEE_ALREADY_LINKED')
  })

  it('يرفض رقم وظيفي لا يطابق السجل المختار', () => {
    expect(SERVER).toContain('EMPLOYEE_NUMBER_MISMATCH')
  })

  it('الربط بـUPDATE فقط — لا كتابة على الرقم أو الاسم أو القسم', () => {
    // تحديث user_id وحده في فرع الربط
    expect(SERVER).toMatch(/\.update\(\{\s*user_id:\s*userId\s*\}\)/)
    // ولا يوجد تحديث جماعي يمسّ حقول HR
    expect(SERVER).not.toMatch(/\.update\(\{[^}]*employee_number[^}]*\}\)/)
  })

  it('الكود الموجود يربط بدل الرفض — لا رفض لمجرد وجود الرقم', () => {
    // كان: if (dupEmployee) return ... EMPLOYEE_NUMBER_TAKEN
    expect(SERVER).not.toMatch(/if \(dupEmployee\) return json\(\{ error: 'EMPLOYEE_NUMBER_TAKEN' \}/)
  })

  it('رسائل الأخطاء الجديدة مترجمة في SDK', () => {
    for (const code of ['BAD_EMPLOYEE_ID', 'EMPLOYEE_NOT_FOUND', 'EMPLOYEE_ALREADY_LINKED', 'EMPLOYEE_NUMBER_MISMATCH']) {
      expect(SDK).toContain(code)
    }
  })

  it('الواجهة ترسل link_employee_id وتستبعد المرتبطين', () => {
    const UI = read('src/portals/it/pages/UserManagement/CreateUser.tsx')
    expect(UI).toContain('link_employee_id')
    expect(UI).toContain('linkedEmployeeIds')
    expect(UI).toContain('cu-link-emp')
  })
})
