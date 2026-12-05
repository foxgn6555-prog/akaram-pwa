/**
 * 20261204000400 — إصلاح تكلفة `app.map_build_visits` (بناء الزيارات).
 *
 * ## العطب المقيس على الإنتاج
 *   · `map_visit_build_logged` = ١٤٦ ثانية للنداء (٩ نداءات ⇒ ٢٢ دقيقة معالج).
 *   · كل التكلفة في خطوة `_map_near`: Nested Loop بـ٣٠,٤٤٩ نقطة × ٧٦٣ مقطعاً
 *     ⇒ **٢٢,٧٧٤,٨٦٨ صفاً يُزال بمرشّح الربط** بلا فائدة.
 *   · الحالة الحاسمة: زون فيه **صفر** زيارة يدفع **١٥,٤٧٦ م.ث** لإنتاج صفر صف،
 *     لأن نقاطه لا تقع داخل أي جزء من الزون أصلاً.
 *
 * ## الإصلاح
 *   تقييد النقاط بنطاق الزون المحيط (أصغر/أكبر حدود الأجزاء ± ٠.٠٠٠٥) **قبل** الربط.
 *   شرط ضروري للشرط الأصلي ⇒ لا يحذف صفاً ولا يضيف صفاً.
 *
 * ## دليل التكافؤ (قِيس على الإنتاج في معاملة متراجعة)
 *   الزون 22dba46b / 2026-12-02:
 *     map_visits 197 = 197 · only_old 0 · only_new 0
 *     sum(dwell_seconds) 59530.000 = 59530.000
 *     sum(max_depth_m)    484.700000 = 484.700000
 *     _map_near 3226 = 3226 · only_new = 0
 *   الزمن: 9633 ⇒ 843 م.ث · الزون الفارغ: 15476 ⇒ 23 م.ث
 *
 * ## لماذا الترحيل لا يعيد كتابة الجسم يدوياً
 *   إعادة الكتابة اليدوية لدالة ١٢ كيلوبايت = خطر انحراف صامت في سطر لم يُقصد لمسه.
 *   لذلك يُقرأ التعريف الحيّ ويُطبَّق عليه استبدال محدّد، ثم يُثبت الترحيل نفسه أن
 *   **حذف الإضافتين يعيد التعريف السابق بنفس البصمة (md5)**. هذا دليل أقوى من المراجعة.
 *
 * ## ما تحرسه هذه الاختبارات
 *  1. التقييد موجود بالهامش الصحيح.
 *  2. الحمايات والسلوك السابق كلها مفحوصة داخل الترحيل نفسه.
 *  3. اختبار «الذهاب والعودة» بالبصمة موجود — وهو ما يمنع أي تغيير غير مقصود.
 *  4. لا فهرس دائم على جدول GPS (قياس: بلا أثر هنا).
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const MIGRATION = 'supabase/migrations/20261204000400_visit_build_zone_bbox_prefilter.sql'
const source = readFileSync(resolve(process.cwd(), MIGRATION), 'utf-8')

/** تعليقات SQL تُسقَط كي لا تُلوّث الفحوص */
const sql = source
  .split('\n')
  .filter((line) => !line.trimStart().startsWith('--'))
  .join('\n')

describe('20261204000400 — التقييد بنطاق الزون', () => {
  it('يقرأ حدود الزون من _map_seg قبل الربط', () => {
    expect(sql).toContain('from _map_seg s) zb')
    expect(sql).toContain('min(s.min_lat) - 0.0005 as zb_min_lat')
    expect(sql).toContain('max(s.max_lat) + 0.0005 as zb_max_lat')
    expect(sql).toContain('min(s.min_lng) - 0.0005 as zb_min_lng')
    expect(sql).toContain('max(s.max_lng) + 0.0005 as zb_max_lng')
  })

  it('يطبّق التقييد على خط العرض وخط الطول معاً', () => {
    expect(sql).toContain('and h.latitude between zb.zb_min_lat and zb.zb_max_lat')
    expect(sql).toContain('and h.longitude between zb.zb_min_lng and zb.zb_max_lng')
  })

  it('الهامش ٠.٠٠٠٥ مطابق لهامش الربط الأصلي', () => {
    expect(sql).toContain('min(s.min_lat) - 0.0005')
    expect(sql).toContain('max(s.max_lat) + 0.0005')
    // لا هامش أوسع يخفي صفوفاً
    expect(sql).not.toMatch(/zb_min_lat - 0\./)
    expect(sql).not.toMatch(/zb_max_lat \+ 0\./)
  })
})

describe('20261204000400 — تصحيح جراحي لا إعادة كتابة', () => {
  it('لا يعيد كتابة جسم الدالة: لا create or replace نصّي للدالة', () => {
    expect(sql).not.toContain('create or replace function app.map_build_visits(')
    expect(sql).not.toContain('AS $function$')
  })

  it('يقرأ التعريف الحيّ ويستبدل مرساة محدّدة', () => {
    expect(sql).toContain("pg_get_functiondef('app.map_build_visits(uuid,timestamptz,timestamptz,uuid,int,int,boolean,boolean)'::regprocedure)")
    expect(sql).toContain("join public.gps_vehicle_bindings vb on vb.device_id = h.device_id")
    expect(sql).toContain("and (p_vehicle is null or vb.garage_vehicle_id = p_vehicle)")
  })

  it('المرساة لا تفترض مسافة بادئة ثابتة (تصلح لقاعدة فارغة وللإنتاج معاً)', () => {
    // الجذر الفعلي لفشل الفحص: النسخة الأولى رسَت على
    // "on vb.device_id = h.device_id\n" + ١١ مسافة + "where h.fix_time >= p_from"،
    // وهي إزاحة الإنتاج وحدها. إعادة البناء من 20261202000500 تضع السطر
    // بإزاحة ٧ (والشرطين في سطرين منفصلين أيضاً) ⇒ anchor not found.
    expect(sql).not.toMatch(/v_anchor\s*:=\s*'on vb\.device_id/)
    expect(sql).not.toContain("'           where h.fix_time >= p_from'")
    // الإزاحة تُشتقّ من التعريف الحيّ لا من نصّ ثابت
    expect(sql).toContain('v_ind')
    expect(sql).toContain("regexp_replace(v_next")
  })

  it('يرفض التطبيق إن غابت المرساة — لا تصحيح أعمى', () => {
    expect(sql).toContain("raise exception 'LVN_PATCH: anchor not found — refusing to patch blindly'")
    expect(sql).toContain("raise exception 'LVN_PATCH: where-clause tail not found — refusing to patch blindly'")
  })

  it('يُرْسِي داخل _map_near فقط — لا على استعلام عدّ النقاط', () => {
    // نفس نصّ الربط يظهر مرتين في الدالة (عدّ النقاط أولاً، ثم _map_near).
    // المرساة القديمة كانت تصطاد **الأولى**، وهو الموضع الخطأ.
    expect(sql).toContain("v_anchor_off := position('insert into _map_near' in v_def)")
    expect(sql).toContain("in substring(v_def from v_anchor_off)")
  })

  it('لا يُطبَّق مرتين', () => {
    expect(sql).toContain("if position('zb.zb_min_lat' in v_def) > 0 then")
    expect(sql).toContain("raise notice 'LVN_PATCH: already applied — skipping'")
  })

  it('يحفظ التعريف السابق للرجوع الفوري — ولا يكتب فوقه عند إعادة التشغيل', () => {
    expect(sql).toContain('create table if not exists public._def_snapshot')
    expect(sql).toContain("'20261204000400_before'")
    // do nothing: لو كُتب فوقه لصارت «الصورة» هي المصحَّحة وفقد الذهاب والعودة معناه
    expect(sql).toContain('on conflict (tag) do nothing')
    expect(sql).not.toContain('on conflict (tag) do update')
  })
})

describe('20261204000400 — اختبار الذهاب والعودة بالبصمة', () => {
  it('ينزع الإضافتين ويعيد التعريف السابق حرفياً', () => {
    expect(sql).toContain('v_after := regexp_replace(')
    expect(sql).toContain('if md5(v_after) <> md5(v_before) then')
    // لا يبقى أثر من الإضافة بعد العكس
    expect(sql).toContain("if position('zb.zb_min_lat' in v_after) > 0 then")
  })

  it('يفشل إن لم ينمُ الجسم أصلاً (نجاح صامت بلا إدراج)', () => {
    expect(sql).toContain("raise exception 'LVN_FIX_CHECK: unexpected body change — body did not grow")
  })

  it('يفشل إن كانت الإضافة غير قابلة للعكس', () => {
    expect(sql).toContain("raise exception 'LVN_FIX_CHECK: round-trip mismatch")
  })

  it('ينتهي بإشعار نجاح صريح', () => {
    expect(sql).toContain('round-trip md5 identical')
  })
})

describe('20261204000400 — الحمايات والسلوك السابق مفحوصة داخل الترحيل', () => {
  it('يفشل إن غاب التقييد أو انحرف الهامش', () => {
    expect(sql).toContain("raise exception 'LVN_FIX_CHECK: zone bbox prefilter missing'")
    expect(sql).toContain("raise exception 'LVN_FIX_CHECK: zone bbox margin drifted'")
  })

  it('يفشل إن فُقدت حمايات النقاط والوقت والمحرّر', () => {
    expect(sql).toContain("raise exception 'LVN_FIX_CHECK: points guard lost'")
    expect(sql).toContain("raise exception 'LVN_FIX_CHECK: window guard lost'")
    expect(sql).toContain("raise exception 'LVN_FIX_CHECK: editor guard lost'")
  })

  it('يفشل إن فُقد on conflict أو تسامح العمق أو security definer', () => {
    expect(sql).toContain("raise exception 'LVN_FIX_CHECK: on conflict clause lost'")
    expect(sql).toContain("raise exception 'LVN_FIX_CHECK: depth tolerance lost'")
    expect(sql).toContain("raise exception 'LVN_FIX_CHECK: security definer lost'")
  })

  it('يفشل إن فُقد مسح الأماكن أو فهرس _map_near', () => {
    expect(sql).toContain("raise exception 'LVN_FIX_CHECK: places scan lost'")
    expect(sql).toContain("raise exception 'LVN_FIX_CHECK: near index lost'")
  })

  it('يفشل إن تحول التقييد إلى OR موسِّعة', () => {
    expect(sql).toContain("raise exception 'LVN_FIX_CHECK: prefilter widened with OR'")
  })

  it('يفشل إن مُنح anon صلاحية التنفيذ', () => {
    expect(sql).toContain('raise exception \'LVN_FIX_CHECK: anon must not execute\'')
  })
})

describe('20261204000400 — لا مساس بغير المطلوب', () => {
  it('لا يضيف فهرساً دائماً على جدول GPS', () => {
    expect(sql.match(/create index[^;]*gps_device_position_history/)).toBeNull()
  })

  it('لا يمسّ الغلاف العام public.map_build_visits', () => {
    expect(sql).not.toContain('create or replace function public.map_build_visits')
  })

  it('لا يغيّر statement_timeout ولا search_path', () => {
    expect(sql).not.toContain('set statement_timeout to')
    expect(sql).not.toContain("set search_path to")
  })
})
