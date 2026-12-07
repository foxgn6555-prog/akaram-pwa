/**
 * 20261206000300 — عقد دليل السائقين الكامل وعزل القاطع.
 *
 * يعقد على **نص الترحيل** لأن ما يحرسه لا يمكن اختباره من الواجهة:
 *
 *  ① دليل السائقين ينطلق من `employees` (سائق) لا من الإسنادات وحدها.
 *     20261206000100 كان ينطلق من الإسنادات، فـ٦٢ من ٩٥ سائقاً غير مرئيين.
 *  ② عزل القاطع في الفرع الأساسي (`base`) لا في `agg` وحده.
 *     هذا هو الخطر الحقيقي: `employees` بلا sector_id، فبدون شرط صريح يصير
 *     `p_link_state='unassigned'` كاشفاً لأسماء وهواتف سائقي القواطع الأخرى
 *     بمجرد تعيين parent_sector لأي ضابط كراج.
 *  ③ التصدير يحترم الفلاتر (كان بلا معاملات ⇒ ٩٠ آلية دائماً).
 *  ④ الترتيب من القاعدة لا من المتصفح، وقائمته مغلقة.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const sql = readFileSync(
  'supabase/migrations/20261206000300_garage_sort_and_full_driver_directory.sql',
  'utf8',
)
const drivers = sql.slice(
  sql.indexOf('create function public.garage_drivers_overview'),
  sql.indexOf('comment on function public.garage_drivers_overview'),
)
const search = sql.slice(
  sql.indexOf('create function public.garage_search_vehicles'),
  sql.indexOf('-- ─── ② خيارات الفلاتر (تشمل غير المُسنَدين) ───'),
)
const exportFn = sql.slice(
  sql.indexOf('create function public.fleet_vehicles_export'),
  sql.indexOf('-- ─── ⑤ فحص ذاتي ثابت ───'),
)

describe('دليل السائقين — المصدر والنطاق', () => {
  it('ينطلق من employees لا من الإسنادات وحدها', () => {
    // الفرع الأساسي يقرأ من employees بشرط السائق
    expect(drivers).toMatch(/from public\.employees e\b/)
    expect(drivers).toMatch(/e\.job_title = 'سائق'/)
    // ويضمّ من له إسناد مفتوح ولو لم يكن في HR بهذا العنوان
    expect(drivers).toMatch(/union\s+select e2\.id/)
  })

  it('الفرع الأساسي محكوم بنطاق القاطع — لا يكفي تقييد agg', () => {
    const base = drivers.slice(drivers.indexOf('with base as ('), drivers.indexOf('agg as ('))
    // يجب أن يظهر شرط النطاق داخل base نفسه
    expect(base).toMatch(/garage_parent/)
    expect(base).toMatch(/v1\.garage_parent_sector = garage_parent/)
    // ويجب أن يشترط «يرى كل القواطع» لإدراج السائق المتاح بلا إسناد
    expect(base).toMatch(/garage_parent is null or app\.has_role\(array\['ops_room','super_admin'\]\)/)
  })

  it('كل المسارات تبدأ بفحص الأدوار الجديدة قبل بياناتها', () => {
    expect(drivers).toMatch(/GARAGE_FORBIDDEN/)
    expect(drivers).toMatch(/GARAGE_PROFILE_NOT_CONFIGURED/)
  })

  it('حالة الإسناد قائمة مغلقة والعدّ من الإسنادات المفتوحة', () => {
    expect(drivers).toMatch(/p_link_state not in \('assigned','unassigned','multi'\)/)
    expect(drivers).toMatch(/GARAGE_LINK_STATE_INVALID/)
    expect(drivers).toMatch(/a\.ends_at is null/)
  })

  it('يُرجع مجاميع الآليات وعدّها الكلي لا صفاً لكل إسناد', () => {
    expect(drivers).toMatch(/string_agg\(distinct v\.db_number/)
    expect(drivers).toMatch(/count\(distinct a\.vehicle_id\)/)
    expect(drivers).toMatch(/count\(\*\) over\(\)/)
  })
})

describe('ترتيب الأسطول', () => {
  it('قائمة المفاتيح مغلقة في القاعدة (لا تُترك للمتصفح)', () => {
    expect(search).toMatch(/p_sort not in \('created','db','sector','category','drivers','shift','updated'\)/)
    expect(search).toMatch(/GARAGE_SORT_INVALID/)
    expect(search).toMatch(/p_dir not in \('asc','desc'\)|lower\(p_dir\) not in \('asc','desc'\)/)
  })

  it('ترتيب رقم DB يقارن الجزء الرقمي لا النص (وإلا سبق DB-10 الصنف DB-9)', () => {
    expect(search).toMatch(/regexp_replace\(v\.db_number, '\\D', '', 'g'\)/)
    expect(search).toMatch(/lpad\(/)
  })

  it('لكل مفتاح ترتيب فرعان: تصاعدي وتنازلي', () => {
    for (const key of ['created', 'db', 'sector', 'category', 'shift', 'drivers']) {
      const hits = search.match(new RegExp(`p_sort = '${key}'`, 'g')) ?? []
      expect(hits.length, key).toBeGreaterThanOrEqual(2)
    }
  })

  it('فرز المعاملات قبل فحص الهوية كي يعمل الفحص الذاتي بلا jwt', () => {
    const sortAt = search.indexOf("p_sort not in (")
    const authAt = search.indexOf('GARAGE_FORBIDDEN')
    expect(sortAt).toBeGreaterThan(0)
    expect(sortAt).toBeLessThan(authAt)
  })
})

describe('تصدير يحترم الفلاتر', () => {
  it('يقبل نفس فلاتر الشاشة بدل تصدير الأسطول كله', () => {
    expect(exportFn).toMatch(/p_driver_state text default null/)
    expect(exportFn).toMatch(/p_ownership text default null/)
    expect(exportFn).toMatch(/p_category text default null/)
    expect(exportFn).toMatch(/p_driver uuid default null/)
  })

  it('يطبّق الفلاتر فعلاً على الاستعلام', () => {
    expect(exportFn).toMatch(/p_driver_state = 'none'/)
    expect(exportFn).toMatch(/p_ownership is null or v\.ownership_type = p_ownership/)
    expect(exportFn).toMatch(/vc\.vehicle_id = v\.id|counts c on c\.vehicle_id = v\.id/)
  })

  it('يُحذف التوقيع القديم قبل الإنشاء — وإلا بقيتا معاً ووقع 42725', () => {
    const dropAt = sql.indexOf('drop function if exists public.fleet_vehicles_export()')
    const createAt = sql.indexOf('create function public.fleet_vehicles_export')
    expect(dropAt).toBeGreaterThan(0)
    expect(dropAt).toBeLessThan(createAt)
  })
})

describe('سلامة الترحيل', () => {
  it('لا يستخدم create or replace لدالة يزيد عدد معاملاتها', () => {
    // الدالتان تغيّران التوقيع ⇒ create or replace كانت ستُبقي نسخة قديمة
    expect(sql).toMatch(/drop function if exists public\.garage_search_vehicles/)
    expect(sql).toMatch(/drop function if exists public\.garage_drivers_overview/)
    expect(sql).not.toMatch(/create or replace function public\.garage_drivers_overview/)
    expect(sql).not.toMatch(/create or replace function public\.fleet_vehicles_export/)
  })

  it('ملفوف بمعاملة واحدة — أي خطأ يتراجع كاملاً', () => {
    expect(sql.trim().includes('begin;')).toBe(true)
    expect(sql.trim().endsWith('commit;')).toBe(true)
    expect(sql.match(/^begin;/gm)?.length).toBe(1)
    expect(sql.match(/^commit;/gm)?.length).toBe(1)
  })

  it('يفشل إن بقيت النسخة القديمة من التصدير', () => {
    expect(sql).toMatch(/GARAGE_EXPORT_GUARD/)
    expect(sql).toMatch(/pronargs = 0/)
  })
})

/**
 * الترحيل يجب أن ينجح على **قاعدة فارغة** لا على الإنتاج فقط.
 *
 * عطل حقيقي وقع: الفحص الذاتي كان يرفع استثناءً إذا كان عدد السائقين صفراً
 * (`GARAGE_DRIVER_GUARD`)، وقاعدة `supabase db reset` فيها صفر موظفين ⇒
 * `migrations-on-empty-db` يفشل. الترحيل كان يصلح للإنتاج ويُسقط CI.
 *
 * والعطل الثاني في المحاولة الأولى للإصلاح: استدعيتُ الدوال فعلياً في الفحص،
 * وهي تبدأ بـ`auth.uid()` فترمي GARAGE_FORBIDDEN بلا جلسة ⇒ فشل دائم.
 */
describe('الفحص الذاتي يعمل على قاعدة فارغة', () => {
  const check = sql.slice(sql.indexOf('-- ─── ⑤ فحص ذاتي ثابت ───'))

  it('لا يشترط وجود بيانات في الجداول', () => {
    // لا يجوز رفع استثناء عند صفر سائقين/آليات
    expect(check).not.toMatch(/v_driver = 0 then raise exception/)
    expect(check).not.toMatch(/if v_unassigned = 0 then\s*raise exception/)
  })

  it('لا ينفّذ دوالاً تفحص الهوية بلا جلسة', () => {
    // تنفيذ هذه الدوال في الفحص يرمي GARAGE_FORBIDDEN دائماً
    expect(check).not.toMatch(/perform \* from public\.garage_fleet_filters\(\)/)
    expect(check).not.toMatch(/perform \* from public\.garage_drivers_overview/)
    // البديل: التحقق من الصلاحية تحليلاً
    expect(check).toMatch(/has_function_privilege\('authenticated'/)
  })

  it('يتحقق من صلاحية execute للدوال الثلاث', () => {
    expect(check).toMatch(/garage_fleet_filters\(\)/)
    expect(check).toMatch(/garage_drivers_overview\(smallint,text,text,integer,integer,text,text,text\)/)
    expect(check).toMatch(/garage_search_vehicles\(text,smallint,text,integer,integer,boolean,text,uuid,text,text,text,text\)/)
  })
})
