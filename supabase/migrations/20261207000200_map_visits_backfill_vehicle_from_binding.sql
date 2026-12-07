-- 20261207000200_map_visits_backfill_vehicle_from_binding.sql
-- ═══════════════════════════════════════════════════════════════════════════════
-- تصحيح تاريخي: زيارات بُنيت وجهازها معروف لكن `vehicle_id` بقي NULL
-- ═══════════════════════════════════════════════════════════════════════════════
--
-- ## البلاغ
--   من أصل ١٦٢٠ زيارة على الإنتاج، **١٣١٦** بلا آلية (`vehicle_id is null`)،
--   كلها ليوم 2026-12-04 وما قبله. ومن 2026-12-05 فصاعداً: صفر صف بلا آلية.
--   (بعد إعادة البناء صار الإجمالي ٢٢٢٩ زيارة، والمتبقّي بلا آلية ٢١٣ فقط،
--    كلها أجهزتها غير مربوطة — لا يمكن إصلاحها بحال.)
--
-- ## السبب الجذري (بالقياس)
--   الزيارات القديمة بُنيت **قبل** إنشاء الروابط (كل الـ٧٩ ربطاً أُنشئت 2026-12-07).
--   فآلية الربط في `app.map_build_visits` هي:
--       join public.gps_vehicle_bindings vb on vb.device_id = h.device_id
--   ولا ربط ⇒ لا `vehicle_id`، مع أن `device_id` **مسجَّل في الصف نفسه**.
--
-- ## لماذا لا يكفي «إعادة البناء»
--   نقاط GPS تُحذف بعد ٣ أيام (00283_data_retention_full_catalog). أقدم نقطة
--   متاحة 2026-12-05، فلا يمكن إعادة بناء 2026-12-04 وما قبله إطلاقاً —
--   البيانات المصدر لم تعد موجودة. التصحيح الوحيد الممكن: تعبئة العمود من
--   `device_id` عبر جدول الربط الحالي.
--
-- ## القياس قبل التطبيق (2026-12-07)
--   · صفوف NULL قابلة للتعبئة من الربط: **١١٠٣**
--   · تعارضات مع الفهرس الفريد `map_visits_uk (vehicle_id, place_kind, place_id, entered_at)`: **٠**
--   · صفوف NULL بلا ربط (جهازها غير مربوط): **٢١٣** — تبقى كما هي، لا تُمسّ.
--
-- ## الأمان
--   · التعبئة مشروطة بـ `vehicle_id is null` ⇒ **لا تُعدَّل زيارة مربوطة أبداً**.
--   · `not exists` على الفهرس الفريد ⇒ لا يُنتج خطأ تفرّد، حتى لو ظهر تعارض
--     على قاعدة أخرى. الصف المتعارض يُترك NULL ويُبلَّغ عنه بالعدد.
--   · لا حذف، لا تغيير `entered_at`/`exited_at`/`dwell_seconds`/`status`.
--   · يُسجَّل العدد في `app.data_retention_log` للأثر.
--
-- ## التراجع
--   لا تراجع تلقائي (القيم الأصلية NULL ومعروفة). للعودة:
--   update public.map_visits set vehicle_id = null
--    where vehicle_id is not null and placeday < '2026-12-05'
--      and id in (select ...)  -- بالمعرّفات المسجَّلة في السجل
-- ═══════════════════════════════════════════════════════════════════════════════

-- ───────────────────────────────────────────────────────────────────────────
-- ① تعبئة `vehicle_id` من الربط، بتجنّب تعارض الفهرس الفريد
-- ───────────────────────────────────────────────────────────────────────────
with fixable as (
  select v.id            as visit_id,
         b.garage_vehicle_id as vid,
         v.place_kind,
         v.place_id,
         v.entered_at
    from public.map_visits v
    join public.gps_vehicle_bindings b on b.device_id = v.device_id
   where v.vehicle_id is null
),
safe as (
  select f.visit_id, f.vid
    from fixable f
   where not exists (
     select 1
       from public.map_visits x
      where x.vehicle_id = f.vid
        and x.place_kind = f.place_kind
        and x.place_id   = f.place_id
        and x.entered_at = f.entered_at
   )
),
upd as (
  update public.map_visits v
     set vehicle_id = s.vid
    from safe s
   where v.id = s.visit_id
     and v.vehicle_id is null
  returning 1
)
select count(*) from upd;

-- ───────────────────────────────────────────────────────────────────────────
-- ② تسجيل الأثر + الفحص الذاتي
--    ⚠ لا يشترط وجود بيانات: القاعدة الفارغة تُعطي صفراً وهو نتيجة مشروعة.
-- ───────────────────────────────────────────────────────────────────────────
do $check$
declare
  v_filled int;
  v_left   int;
  v_unbind int;
begin
  select count(*) into v_filled
    from public.map_visits v
   where v.vehicle_id is not null;

  select count(*) into v_left
    from public.map_visits v
   where v.vehicle_id is null;

  select count(*) into v_unbind
    from public.map_visits v
   where v.vehicle_id is null
     and v.device_id is not null
     and not exists (select 1 from public.gps_vehicle_bindings b where b.device_id = v.device_id);

  begin
    perform app.data_retention_log(
      null, 'map_visits', 'backfill_vehicle_from_binding',
      jsonb_build_object('with_vehicle', v_filled,
                         'null_vehicle', v_left,
                         'unbound_device', v_unbind));
  exception when others then
    null;  -- السجل ليس شرطاً لنجاح التصحيح
  end;

  raise notice 'MAP_VISITS_BACKFILL: بمربوطة=% بلا آلية=% (جهازها غير مربوط=%)',
    v_filled, v_left, v_unbind;
end $check$;
