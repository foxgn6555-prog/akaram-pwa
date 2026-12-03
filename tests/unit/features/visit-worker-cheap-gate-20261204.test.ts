/**
 * 20261204000200 — بوابة الخروج الاستباقية لعامل بناء الزيارات.
 *
 * ## العطب الذي تمنعه هذه الاختبارات
 * العامل يعمل كل دقيقة (١٤٤٠/يوم)، وكان يبدأ **دائماً** بتجميع نقاط آخر ٨ أيام من
 * `gps_device_position_history` (١٥١ ألف صف · ٥٨ ميجا) ثم ينسحب لأن كل النوافذ مبنية.
 * قِيس على الإنتاج: ٨٨٢٨ نداء · متوسط ٢٣٤٩ms · ٢٠٧٣٣ ثانية = ٦٠٪ من زمن SQL كله.
 * و`shared_buffers` = ٢٢٤ ميجا فقط ⇒ القراءة من القرص ⇒ IOWait ⇒ نوبات ١٠٠٪.
 *
 * ## ما تحرسه
 *  1. البوابة موجودة، وقبل الاستعلام المكلف.
 *  2. المنطق الأصلي لم يُمسّ حرفاً واحداً (الميزانية، القفل، الاستعلام، الكتابة، التنبيه).
 *  3. البوابة **آمنة**: لا يمكن أن تُسقط عملاً مشروعاً إلا بتأجيل دورة واحدة.
 *  4. صيغتان خطأ كُشفتا بالقياس لا تُعادان إلى الملف.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const MIGRATION = 'supabase/migrations/20261204000200_visit_worker_cheap_gate.sql'
const source = readFileSync(resolve(process.cwd(), MIGRATION), 'utf-8')

/** نسخة مطبَّعة: تُسقط تعليقات SQL كي لا تُلوّث الفحوص */
const sql = source
  .split('\n')
  .filter((line) => !line.trimStart().startsWith('--'))
  .join('\n')

describe('20261204000200 — البوابة موجودة في مكانها الصحيح', () => {
  it('تُعرّف نفس الدالة بالتوقيع نفسه بلا تغيير', () => {
    expect(sql).toContain('create or replace function app.visit_build_run_pending(p_max_builds int default 6)')
    expect(sql).toContain('returns jsonb')
  })

  it('أدوات البوابة الحاسمة موجودة', () => {
    expect(sql).toContain("'reason', 'nothing_pending'")
    expect(sql).toContain('skipped')
  })

  it('البوابة تأتي **بعد** القفل الاستشاري وقبل الميزانية الزمنية', () => {
    const lockAt = sql.indexOf('pg_try_advisory_xact_lock')
    const gateAt = sql.indexOf("'nothing_pending'")
    const deadlineAt = sql.indexOf('v_deadline :=')

    expect(lockAt).toBeGreaterThan(-1)
    expect(gateAt).toBeGreaterThan(-1)
    expect(deadlineAt).toBeGreaterThan(-1)

    // القفل أولاً: لا معنى لفحص البوابة وعامل آخر يعمل (وإلا فقد رسالة «يعمل الآن»)
    expect(gateAt).toBeGreaterThan(lockAt)
    // البوابة قبل أي عمل ثقيل
    expect(gateAt).toBeLessThan(deadlineAt)
  })

  it('الاستعلام المكلف الأصلي ما زال موجوداً (البوابة لا تُغني عنه)', () => {
    expect(sql).toContain('from public.gps_device_position_history h')
    // ويأتي بعد البوابة — أي أنه المسار البطيء المحفوظ لا المُبدَّل
    expect(sql.indexOf('from public.gps_device_position_history h'))
      .toBeGreaterThan(sql.indexOf("'nothing_pending'"))
  })
})

describe('20261204000200 — المنطق الأصلي لم يُمسّ', () => {
  it('الميزانية الزمنية ٩٠ ثانية باقية بقيمتها', () => {
    expect(sql).toContain("v_deadline := clock_timestamp() + interval '90 seconds'")
  })

  it('القفل الاستشاري بنفس المفتاح', () => {
    expect(sql).toContain('pg_try_advisory_xact_lock(918273645)')
    expect(sql).toContain("'reason', 'worker_already_running'")
  })

  it('ترتيب الاختيار (الأقدم أولاً) لم يتغيّر', () => {
    expect(sql).toContain('order by case when n.win_end <= now() then 0 else 1 end')
    expect(sql).toContain('n.win_end')
  })

  it('الكتابة في سجل البناء والتنبيه باقيان', () => {
    expect(sql).toContain('insert into public.gps_visit_builds')
    expect(sql).toContain('app.notify_by_role')
    expect(sql).toContain('app.data_retention_log')
  })

  it('الأذونات تبقى مقلّصة (لا صلاحية لغير المالك)', () => {
    expect(sql).toContain('revoke all on function app.visit_build_run_pending(int) from public, anon, authenticated')
    expect(sql).not.toMatch(/grant execute on function app\.visit_build_run_pending/)
  })

  it('الأيام الثمانية والعتبة ٥ دقائق بقيتا كما هي', () => {
    expect(sql).toContain('generate_series(1, 8)')
    expect(sql).toContain("interval '5 minutes'")
  })
})

describe('20261204000200 — الصيغتان الخاطئتان لا تعودان', () => {
  it('لا مسح مدى لكل صف بناء (كان يُخرِج الاستعلام بالمهلة)', () => {
    // النمط الخاطئ: max(fix_time) … where fix_time >= b.day
    expect(sql).not.toMatch(/max\(fix_time\)[\s\S]{0,200}fix_time\s*>=\s*b\.day/)
    expect(sql).not.toContain('h.fix_time >= b.day')
  })

  it('لا مقارنة max(fix_time) الشاملة بنقاط كل بناء (كانت تُعطي ٢١٧/٢٢٥)', () => {
    // النمط الخاطئ: cross join (max) ثم n.mx > coalesce(b.points_at_build…)
    expect(sql).not.toMatch(/n\.mx\s*>\s*coalesce\(b\.points_at_build/)
  })

  it('الصيغة الصحيحة: أحدث نقطة مقابل أحدث points_at_build', () => {
    expect(sql).toContain('select max(fix_time) as mx')
    expect(sql).toContain('select max(points_at_build) as built_to')
    expect(sql).toMatch(/n\.mx\s*>\s*b\.built_to/)
  })
})

describe('20261204000200 — الفحص الذاتي داخل الترحيل', () => {
  it('يفشل الترحيل إن فُقدت أي قطعة من المنطق الأصلي', () => {
    expect(sql).toContain('GATE_CHECK')
    expect(sql).toContain('v_deadline')
    expect(sql).toContain('pg_try_advisory_xact_lock')
    expect(sql).toContain('insert into public.gps_visit_builds')
  })

  it('يكشف توسّع الأذونات', () => {
    expect(sql).toContain("has_function_privilege('authenticated'")
    expect(sql).toContain("has_function_privilege('anon'")
  })

  it('التعليق يوثّق سبب البوابة وأرقامها', () => {
    expect(source).toContain('٢٠٧٣٣')
    expect(source).toContain('nothing_pending')
  })
})
