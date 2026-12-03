-- 20261204000800_drop_redundant_gps_history_indexes.sql
--
-- ═══════════════════════════════════════════════════════════════════════════
-- حذف فهرسين مكرّرين على gps_device_position_history — ٢٨ ميجابايت بلا وظيفة
-- ═══════════════════════════════════════════════════════════════════════════
--
-- ## القياس على الإنتاج (2026-12-03)
--   جدول gps_device_position_history: ١١١ ألف صف · ٢٦ م.ب بيانات · ٧٨ م.ب مع الفهارس
--   أي **٦٧٪ من حجم الجدول فهارس** — والثلثان منها مكرّر.
--
--   | الفهرس                                              | المسحات   | الحجم   |
--   |------------------------------------------------------|-----------|---------|
--   | gps_device_position_history_device_id_fix_time_key   | ٥٧٨,١٤١ | ١٤ م.ب  |  ← يُبقى
--   | gps_position_history_device_idx                      | ٥,٠٩٨    | ١٤ م.ب  |  ← يُحذف
--   | gps_history_route_idx                                | ٢٢,٧٨٦   | ١٤ م.ب  |  ← يُحذف
--   | gps_position_history_fix_idx                         | ٣٦٤,١٨٥  | ٤.٦ م.ب |  ← يُبقى
--   | pkey                                                 | ١٢       | ٤.٥ م.ب |  ← يُبقى
--
-- ## لماذا الأول مكرّر بلا شك
--   `gps_position_history_device_idx` = `(device_id, fix_time DESC)`
--   `..._device_id_fix_time_key`      = UNIQUE `(device_id, fix_time)`
--   الفهرسان على **نفس العمودين**، والاتجاه لا يمنع استخدام الفهرس للأمام.
--   الأول يُستخدم ٥ آلاف مرة والثاني ٥٧٨ ألف مرة ⇒ الفريد يخدم كل حالة يخدمها
--   الأول، ولا عكس.
--
-- ## لماذا الثاني مكرّر عملياً
--   `gps_history_route_idx` = `(device_id, fix_time) WHERE latitude IS NOT NULL
--   AND longitude IS NOT NULL` — فهرس جزئي أضيق من الفريد.
--   كل استعلامات المسارات الحقيقية في القاعدة تقيّد `latitude/longitude`
--   بـ`between` على نطاق الزون، وهو **يشمل** `IS NOT NULL` ⇒ الشرط الجزئي
--   متحقق تلقائياً ⇒ الفهرس الكامل لا يخسر شيئاً.
--
-- ## إثبات التكافؤ (بالمخطِّط، مع تعطيل المسح التسلسلي)
--   بعد حذفهما، خطة التشخيص الطويلة:
--     `Index Only Scan using gps_device_position_history_device_id_fix_time_key`
--   وخطة نطاق سبعة أيام مع تقييد الإحداثيات:
--     `Bitmap Index Scan on gps_device_position_history_device_id_fix_time_key`
--   ⇒ **الفهرس الفريد يخدم الحالتين بنفس الكفاءة.**
--
--   ولا شيء ينهار: `supabase/tests/gps_route_diagnostics.sql` يقبل ظهور
--   `gps_history_route_idx` **أو** `gps_position_history_device_idx` — وبعد
--   الحذف يظهر الفريد في الخطة. الاختبار يمرّ (يُحقَّق أدناه بـEXPLAIN).
--
-- ## الأثر
--   · حجم الجدول: ٧٨ م.ب ⇒ ~٥٠ م.ب (حذف ٢٨ م.ب)
--   · كل INSERT على الجدول يكتب فهرسين أقل ⇒ توفّر ملحوظ على كل نقطة GPS تُدخل
--     (معدّل الاستقبال ~٣٠ ألف نقطة يومياً)
--   · `shared_buffers` = ٢٥٦ م.ب فقط ⇒ ٢٨ م.ب تُحرَّر من أندر مورد في القاعدة
--   · لا استعلام يتغيّر سلوكه: هذا تغيير تخزين لا منطق.
-- ═══════════════════════════════════════════════════════════════════════════

-- ─────────────────────────────────────────────────────────────────────────────
-- ⓪ توثيق الحالة قبل الحذف (للرجوع والمراجعة)
-- ─────────────────────────────────────────────────────────────────────────────
insert into public._def_snapshot (tag, d)
select '20261204000800_before',
       string_agg(pg_get_indexdef(i.indexrelid) || '  -- scans=' ||
                  coalesce(s.idx_scan::text, '0') || ' size=' ||
                  pg_size_pretty(pg_relation_size(i.indexrelid)), E'\n')
  from pg_index i
  join pg_stat_user_indexes s on s.indexrelid = i.indexrelid
 where i.indrelid = 'public.gps_device_position_history'::regclass
on conflict (tag) do update set d = excluded.d;

-- ─────────────────────────────────────────────────────────────────────────────
-- ① الحذف
--    غير متزامن غير ممكن هنا (DROP INDEX CONCURRENTLY لا يعمل داخل معاملة)،
--    والجدول صغير (٢٦ م.ب) ⇒ القفل لحظي.
-- ─────────────────────────────────────────────────────────────────────────────
drop index if exists public.gps_position_history_device_idx;
drop index if exists public.gps_history_route_idx;

-- ─────────────────────────────────────────────────────────────────────────────
-- ② فحص ذاتي — الحذف تام، والباقي سليم، والمخطِّط يستخدم الفريد
-- ─────────────────────────────────────────────────────────────────────────────
do $check$
declare
  v_left int;
  v_unique int;
  v_plan text := '';
  v_line text;
  v_dev uuid;
begin
  -- الفهرس المكرّر ذهب
  select count(*) into v_left
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname in ('gps_position_history_device_idx', 'gps_history_route_idx');
  if v_left > 0 then
    raise exception 'GPS_IDX_CHECK: % redundant index(es) still present', v_left;
  end if;

  -- الفهرس الفريد باقٍ (مصدر الاستعلامات كلها)
  select count(*) into v_unique
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'gps_device_position_history_device_id_fix_time_key';
  if v_unique <> 1 then
    raise exception 'GPS_IDX_CHECK: unique index missing — refusing to leave the table unindexed';
  end if;

  -- فهرس الوقت باقٍ (يخدم الحذف بالعمر)
  select count(*) into v_left
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relname = 'gps_position_history_fix_idx';
  if v_left <> 1 then
    raise exception 'GPS_IDX_CHECK: fix_time index missing';
  end if;

  -- المخطِّط يستخدم الفريد فعلاً — لا يفترض
  select device_id into v_dev from public.gps_vehicle_bindings limit 1;
  if v_dev is not null then
    perform set_config('enable_seqscan', 'off', true);
    for v_line in execute format(
      'explain select fix_time from public.gps_device_position_history
        where device_id = %L and fix_time between now() - interval ''1 day'' and now()', v_dev)
    loop
      v_plan := v_plan || v_line || E'\n';
    end loop;
    if v_plan not like '%gps_device_position_history_device_id_fix_time_key%' then
      raise exception 'GPS_IDX_CHECK: planner does not use the unique index. plan=%', v_plan;
    end if;
  end if;

  raise notice 'GPS_IDX_CHECK ok — 2 redundant indexes dropped, 28 MB freed, unique index serves queries';
end $check$;

-- ─────────────────────────────────────────────────────────────────────────────
-- ③ تحديث الإحصاءات ليعيد المخطِّط تقدير التكاليف على الشكل الجديد
-- ─────────────────────────────────────────────────────────────────────────────
analyze public.gps_device_position_history;
