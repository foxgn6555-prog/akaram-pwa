/**
 * 00412 — حارس الترحيل: الاستبدال يجب أن يطابق نص `pg_get_functiondef` الحقيقي.
 *
 * ## العطل الذي أمسكه CI قبل الدمج
 * كتبتُ في المسودة الأولى:
 *
 *     pat := $pat$'ops_room', 'department_manager'$pat$;   -- بمسافة بعد الفاصلة
 *
 * لكن `pg_get_functiondef` **تطبّع المسافات**: النص الفعلي هو
 * `'ops_room','department_manager'` بلا مسافة. فكان `replace()` يُرجع النص نفسه،
 * ويُطلق الترحيل استثناءً `00412: لم يُعثر على النمط` ⇒ **يفشل الترحيل كاملاً**.
 *
 * لاحظ خطورة هذا النوع من العيوب: الترحيل لا يظهر خطؤه إلا عند تشغيله على قاعدة
 * حقيقية — لا في `tsc` ولا في `eslint` ولا في اختبارات الواجهة. لو نُفِّذ على
 * الإنتاج لفشل. أمسكه `DB SQL Tests` في CI لأنه يشغّل الترحيلات فعلياً.
 *
 * ## ما يقيسه هذا الاختبار
 * يأخذ **نص التعريف الحقيقي** المقروء من قاعدة الإنتاج (أدناه، مُثبَّت) ويُطبّق
 * عليه أنماط الترحيل نفسها، ثم يؤكد أن الدور أُضيف فعلاً في الدوال الثلاث.
 * أي أن الاختبار يفشل فوراً لو عاد أحد إلى `replace()` بنمط حسّاس للمسافات.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const MIGRATION = 'supabase/migrations/00412_gbs_zones_role_gate.sql'

/** أنماط الترحيل — تبقى مطابقة لما في الملف (يتحقق منه اختبار أدناه) */
const PAT_DEPARTMENT = /'ops_room'\s*,\s*'department_manager'/g
const PAT_SUPER_ADMIN = /'ops_room'\s*,\s*'super_admin'/g

/**
 * تعريفات الدوال **كما تُرجعها قاعدة الإنتاج فعلياً** (`pg_get_functiondef`).
 * لاحظ: بلا مسافة بعد الفاصلة، وبـ`\r\n` — وهذا بالضبط ما كسر المسودة الأولى.
 */
const REAL_DEFS = {
  gbs_zones_list: `CREATE OR REPLACE FUNCTION public.gbs_zones_list()\r
 LANGUAGE plpgsql\r
AS $function$\r
begin\r
  if auth.uid() is null or not app.has_role(array['ops_room','department_manager','follow_up','super_admin']) then\r
    raise exception 'GBS_FORBIDDEN';\r
  end if;\r
end$function$\r
`,
  gbs_containers_list: `CREATE OR REPLACE FUNCTION public.gbs_containers_list(...)\r
 LANGUAGE plpgsql\r
AS $function$\r
begin\r
  if not app.has_role(array['ops_room','department_manager','follow_up','super_admin']) then\r
    raise exception 'GBS_FORBIDDEN';\r
  end if;\r
end$function$\r
`,
  // نمطها مختلف: 'ops_room','super_admin' — ويجب ألا تُنسى (تُرجع {} لغير المعروفين)
  gbs_read_sectors: `CREATE OR REPLACE FUNCTION app.gbs_read_sectors(p_user uuid DEFAULT auth.uid())\r
 LANGUAGE sql\r
AS $function$\r
  select case\r
    when app.has_role(array['ops_room','super_admin']) then null::smallint[]\r
    when app.has_role(array['department_manager']) then app.gbs_manager_sectors(p_user)\r
    else '{}'::smallint[] end\r
$function$\r
`,
}

describe('00412 — أنماط الترحيل تطابق التعريفات الحقيقية', () => {
  it('① النمط بلا مسافة يُستبدل فعلاً (وكان العطل: لا يستبدل شيئاً)', () => {
    const out = REAL_DEFS.gbs_zones_list.replace(
      PAT_DEPARTMENT,
      "'ops_room','ops_room_manager','department_manager'",
    )
    expect(out).toContain("'ops_room_manager'")
    // والأدوار القديمة محفوظة — لا منح كتابة، ولا حذف صلاحية
    expect(out).toContain("'ops_room'")
    expect(out).toContain("'department_manager'")
    expect(out).toContain("'follow_up'")
    expect(out).toContain("'super_admin'")
  })

  it('② الدالتان الأوليان تُصلَحان بالنمط الأول', () => {
    for (const key of ['gbs_zones_list', 'gbs_containers_list'] as const) {
      const out = REAL_DEFS[key].replace(
        PAT_DEPARTMENT,
        "'ops_room','ops_room_manager','department_manager'",
      )
      expect(out).toContain("'ops_room_manager'")
    }
  })

  it('③ gbs_read_sectors نمطها مختلف ولا تُنسى', () => {
    // بالنمط الأول لا تتغيّر شيئاً — وهذا سبب وجود الخطوة الثانية مستقلة
    const untouched = REAL_DEFS.gbs_read_sectors.replace(
      PAT_DEPARTMENT,
      "'ops_room','ops_room_manager','department_manager'",
    )
    expect(untouched).toBe(REAL_DEFS.gbs_read_sectors)

    const fixed = REAL_DEFS.gbs_read_sectors.replace(
      PAT_SUPER_ADMIN,
      "'ops_room','ops_room_manager','super_admin'",
    )
    expect(fixed).toContain("'ops_room_manager'")
  })

  it('④ النمط الغاشم لا يُعيد الكتابة مرتين (إعادة تشغيل آمنة)', () => {
    // بعد الاستبدال الأول يُضاف 'ops_room_manager' قبل department_manager،
    // فلم يبقَ نمط `'ops_room','department_manager'` ⇒ تشغيل ثانٍ لا يضيف تكراراً
    const once = REAL_DEFS.gbs_zones_list.replace(
      PAT_DEPARTMENT,
      "'ops_room','ops_room_manager','department_manager'",
    )
    const twice = once.replace(PAT_DEPARTMENT, "'ops_room','ops_room_manager','department_manager'")
    expect(twice).toBe(once)
    expect((twice.match(/'ops_room_manager'/g) ?? []).length).toBe(1)
  })
})

describe('00412 — الملف نفسه لا يعود إلى replace الحسّاس للمسافات', () => {
  const sql = readFileSync(MIGRATION, 'utf8')

  it('يستعمل regexp_replace لا replace الحرفي', () => {
    expect(sql).toContain('regexp_replace')
    // لا استبدال حرفي على قائمة الأدوار (كان سبب فشل الترحيل).
    // نستثني `regexp_replace` لأن اسمها يحوي `replace`.
    const literalReplace = /(?<!regexp_)replace\(\s*def\s*,/
    expect(sql).not.toMatch(literalReplace)
  })

  it('الأنماط تستعمل \\s* لكلا جانبي الفاصلة', () => {
    // النمط في الملف: $pat$'ops_room'\s*,\s*'department_manager'$pat$
    expect(sql).toContain("'ops_room'\\s*,\\s*'department_manager'")
    expect(sql).toContain("'ops_room'\\s*,\\s*'super_admin'")
  })

  it('يفشل صراحةً إن لم يجد النص (لا يمرّ صامتاً بلا أثر)', () => {
    expect(sql).toContain('raise exception')
    expect(sql).toContain('لم يُعثر على نمط')
  })

  it('يحوي تحققاً نهائياً أن الدور دخل كل بوابة', () => {
    expect(sql).toContain('لم تُضمّن ops_room_manager بعد الترحيل')
  })

  it('قراءة فقط — لا DDL على الجداول ولا منح كتابة', () => {
    expect(sql).not.toMatch(/grant\s+(insert|update|delete|all)/i)
    expect(sql).not.toMatch(/create\s+policy|alter\s+table|drop\s+table/i)
  })
})
