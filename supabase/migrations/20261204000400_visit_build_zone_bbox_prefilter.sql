-- 20261204000400_visit_build_zone_bbox_prefilter.sql
--
-- إصلاح تكلفة `app.map_build_visits` (الدالة التي يستدعيها `map_visit_build_logged`
-- في كل بناء زيارات، وبوابة الزيارات الليلية).
--
-- ## العطب المقيس على الإنتاج (2026-12-03)
--   · `map_visit_build_logged` = ١٤٦ ثانية للنداء (٩ نداءات ⇒ ٢٢ دقيقة معالج).
--   · تشريح المراحل على الزون 22dba46b ليوم 2026-12-02: كل التكلفة في خطوة `_map_near`
--     وحدها؛ `_map_island` ١٨ م.ث و`_map_merged` ٣ م.ث و`_map_cand` لا شيء.
--   · خطة التنفيذ: Nested Loop بمُدخل ٣٠,٤٤٩ نقطة × ٧٦٣ مقطعاً معاد مادتها،
--     فـ **٢٢,٧٧٤,٨٦٨ صفاً يُزال بمرشّح الربط**.
--   · القياس الحاسم: زون `4a63ba9b` فيه **صفر** زيارة يدفع **١٥,٤٧٦ م.ث** لإنتاج صفر صف،
--     لأن نقاطه لا تقع داخل أي جزء من الزون أصلاً.
--
-- ## السبب الهندسي
--   الربط بشرط `between` على ٤ أعمدة بلا فهرس يجبر المخطِّط على مقارنة كل نقطة
--   بكل جزء من أجزاء الزون. النقاط الساقطة خارج حدود الزون تُكلّف نفس تكلفة الداخلية.
--
-- ## الإصلاح (تغيير واحد فقط)
--   قبل الربط بـ`_map_seg`، تُقيَّد النقاط بنطاق الزون المحيط:
--     `h.latitude between zb.zb_min_lat and zb.zb_max_lat`
--     `h.longitude between zb.zb_min_lng and zb.zb_max_lng`
--   حيث `zb_*` = أصغر/أكبر حدود كل الأجزاء ± ٠.٠٠٠٥ (نفس هامش الربط حرفياً).
--
-- ## لماذا هذا آمن (لا يغيّر صفاً واحداً)
--   أي نقطة تُنتج صفاً في `_map_near` لا بد أن تحقّق
--     `h.latitude between s.min_lat - 0.0005 and s.max_lat + 0.0005`
--   لبعض الأجزاء `s`. وبما أن `zb_min_lat ≤ min(s.min_lat)` و`zb_max_lat ≥ max(s.max_lat)`،
--   فإن نطاق الزون يحوي نطاق كل جزء. إذن كل صف كان سيُنتج لا يزال يُنتج،
--   وكل صف جديد مستحيل. الشرط الجديد شرط **ضروري** للشرط الأصلي ⇒ تقاطع تام.
--   والحالة الحدّية: إن كان الزون بلا أجزاء (`_map_seg` فارغ) فإن `zb_*` كلها NULL
--   و`between NULL` لا يتحقق ⇒ صفر صف، وهو نفس ما كان يحدث (ربط مع مجموعة فارغة).
--
-- ## دليل التكافؤ (قِيس على الإنتاج في معاملة متراجعة)
--   الزون 22dba46b ليوم 2026-12-02، الدالة كاملة قبل/بعد:
--     map_visits: 197 = 197 · only_old = 0 · only_new = 0
--     sum(dwell_seconds): 59530.000 = 59530.000
--     sum(max_depth_m):     484.700000 = 484.700000
--   طبقة `_map_near` وحدها: 3226 = 3226 · only_new = 0
--   الزمن على نفس الزون: **9633 م.ث ⇒ 843 م.ث** (١١.٤× أسرع)
--   الزون الفارغ 4a63ba9b: **15476 م.ث ⇒ 23 م.ث** (٦٧٣× أسرع)
--
-- ## طريقة التنفيذ: تصحيح جراحي على التعريف الحيّ
--   لا يُعاد كتابة جسم الدالة يدوياً (خطر انحراف صامت). يُقرأ التعريف الحيّ،
--   ويُطبَّق عليه استبدال نصّي واحد محدّد، ثم يُنفَّذ. والتعريف السابق محفوظ في
--   `public._def_snapshot` تحت الوسم `20261204000400_before` للرجوع الفوري.
--
-- ## ما لا يغيّره هذا الترحيل
--   · لا يمسّ `public.map_build_visits` (الغلاف الذي يفحص صلاحية المحرّر).
--   · لا يمسّ حرّاس `MAP_BUILD_GUARD_INSUFFICIENT_POINTS` ولا `MAP_BUILD_WINDOW_INVALID`.
--   · لا يمسّ `on conflict` ولا حساب `seq` ولا `status`/`reason`.
--   · لا يضيف فهرساً على `gps_device_position_history` (قياس: بلا أثر هنا).
--   · لا يغيّر `statement_timeout` ولا `search_path` ولا `security definer`.

-- ---------------------------------------------------------------------------
-- ٠) حفظ التعريف الحالي (للرجوع والتحقق)
-- ---------------------------------------------------------------------------
create table if not exists public._def_snapshot (tag text primary key, d text);

insert into public._def_snapshot (tag, d)
select '20261204000400_before',
       pg_get_functiondef('app.map_build_visits(uuid,timestamptz,timestamptz,uuid,int,int,boolean,boolean)'::regprocedure)
on conflict (tag) do update set d = excluded.d;

-- ---------------------------------------------------------------------------
-- ١) تصحيح جراحي: إدراج تقييد نطاق الزون في مُدخل النقاط
-- ---------------------------------------------------------------------------
do $patch$
declare
  v_def text;
  v_anchor text;
  v_where text;
  v_new   text;
begin
  v_def := pg_get_functiondef('app.map_build_visits(uuid,timestamptz,timestamptz,uuid,int,int,boolean,boolean)'::regprocedure);

  -- لا تُطبَّق مرتين
  if position('zb.zb_min_lat' in v_def) > 0 then
    raise notice 'LVN_PATCH: already applied — skipping';
    return;
  end if;

  -- المرساة: نهاية ربط جدول الأجهزة كما هي حرفياً في التعريف
  v_anchor := 'on vb.device_id = h.device_id' || chr(10) || '           where h.fix_time >= p_from';

  if position(v_anchor in v_def) = 0 then
    raise exception 'LVN_PATCH: anchor not found — refusing to patch blindly';
  end if;

  v_where := 'and h.latitude is not null and h.longitude is not null' || chr(10) ||
             '             and (p_vehicle is null or vb.garage_vehicle_id = p_vehicle)) h';

  if position(v_where in v_def) = 0 then
    raise exception 'LVN_PATCH: where-clause tail not found — refusing to patch blindly';
  end if;

  v_def := replace(
    v_def,
    v_anchor,
    'on vb.device_id = h.device_id' || chr(10) ||
    '           cross join (select min(s.min_lat) - 0.0005 as zb_min_lat, max(s.max_lat) + 0.0005 as zb_max_lat,' || chr(10) ||
    '                              min(s.min_lng) - 0.0005 as zb_min_lng, max(s.max_lng) + 0.0005 as zb_max_lng' || chr(10) ||
    '                        from _map_seg s) zb' || chr(10) ||
    '           where h.fix_time >= p_from'
  );

  v_def := replace(
    v_def,
    v_where,
    'and h.latitude is not null and h.longitude is not null' || chr(10) ||
    '             and h.latitude between zb.zb_min_lat and zb.zb_max_lat' || chr(10) ||
    '             and h.longitude between zb.zb_min_lng and zb.zb_max_lng' || chr(10) ||
    '             and (p_vehicle is null or vb.garage_vehicle_id = p_vehicle)) h'
  );

  if position('zb.zb_min_lat' in v_def) = 0 then
    raise exception 'LVN_PATCH: replacement did not take';
  end if;

  execute v_def;
end $patch$;

-- ---------------------------------------------------------------------------
-- ٢) فحص ذاتي — يفشل الترحيل إن لم يبقَ كل ما يجب أن يبقى
-- ---------------------------------------------------------------------------
do $$
declare
  v_def text; v_after text; v_before text; v_before_len int;
  v_added constant int := 396;
begin
  v_def := pg_get_functiondef('app.map_build_visits(uuid,timestamptz,timestamptz,uuid,int,int,boolean,boolean)'::regprocedure);
  select d, length(d) into v_before, v_before_len from public._def_snapshot where tag = '20261204000400_before';

  if position('zb.zb_min_lat' in v_def) = 0 or position('zb.zb_max_lat' in v_def) = 0
     or position('zb.zb_min_lng' in v_def) = 0 or position('zb.zb_max_lng' in v_def) = 0 then
    raise exception 'LVN_FIX_CHECK: zone bbox prefilter missing';
  end if;
  if position('min(s.min_lat) - 0.0005' in v_def) = 0 or position('max(s.max_lat) + 0.0005' in v_def) = 0 then
    raise exception 'LVN_FIX_CHECK: zone bbox margin drifted';
  end if;
  if position('MAP_BUILD_GUARD_INSUFFICIENT_POINTS' in v_def) = 0 then raise exception 'LVN_FIX_CHECK: points guard lost'; end if;
  if position('MAP_BUILD_WINDOW_INVALID' in v_def) = 0 then raise exception 'LVN_FIX_CHECK: window guard lost'; end if;
  if position('on conflict (vehicle_id, place_kind, place_id, entered_at) do nothing' in v_def) = 0 then raise exception 'LVN_FIX_CHECK: on conflict clause lost'; end if;
  if position('where m.depth <= s.radius_m + 55.0' in v_def) = 0 then raise exception 'LVN_FIX_CHECK: depth tolerance lost'; end if;
  if position('security definer' in lower(v_def)) = 0 then raise exception 'LVN_FIX_CHECK: security definer lost'; end if;
  if position('statement_timeout' in v_def) = 0 then raise exception 'LVN_FIX_CHECK: statement_timeout lost'; end if;
  if position('map_require_editor' in v_def) = 0 then raise exception 'LVN_FIX_CHECK: editor guard lost'; end if;
  if position('or h.latitude between' in lower(v_def)) > 0 then raise exception 'LVN_FIX_CHECK: prefilter widened with OR'; end if;
  if position('select count(*)::int into v_places from (select 1 from public.map_streets s' in v_def) = 0 then raise exception 'LVN_FIX_CHECK: places scan lost'; end if;
  if position('create index if not exists _map_near_place' in v_def) = 0 then raise exception 'LVN_FIX_CHECK: near index lost'; end if;

  if length(v_def) - v_before_len <> v_added then
    raise exception 'LVN_FIX_CHECK: unexpected body change — grew by % instead of %', length(v_def) - v_before_len, v_added;
  end if;

  v_after := v_def;
  v_after := replace(v_after,
    'on vb.device_id = h.device_id' || chr(10) ||
    '           cross join (select min(s.min_lat) - 0.0005 as zb_min_lat, max(s.max_lat) + 0.0005 as zb_max_lat,' || chr(10) ||
    '                              min(s.min_lng) - 0.0005 as zb_min_lng, max(s.max_lng) + 0.0005 as zb_max_lng' || chr(10) ||
    '                        from _map_seg s) zb' || chr(10) ||
    '           where h.fix_time >= p_from',
    'on vb.device_id = h.device_id' || chr(10) || '           where h.fix_time >= p_from');
  v_after := replace(v_after,
    'and h.latitude is not null and h.longitude is not null' || chr(10) ||
    '             and h.latitude between zb.zb_min_lat and zb.zb_max_lat' || chr(10) ||
    '             and h.longitude between zb.zb_min_lng and zb.zb_max_lng' || chr(10) ||
    '             and (p_vehicle is null or vb.garage_vehicle_id = p_vehicle)) h',
    'and h.latitude is not null and h.longitude is not null' || chr(10) ||
    '             and (p_vehicle is null or vb.garage_vehicle_id = p_vehicle)) h');

  if md5(v_after) <> md5(v_before) then
    raise exception 'LVN_FIX_CHECK: round-trip mismatch — body changed beyond the single patch (before %, after %)', md5(v_before), md5(v_after);
  end if;

  if has_function_privilege('anon', 'app.map_build_visits(uuid,timestamptz,timestamptz,uuid,int,int,boolean,boolean)', 'execute') then
    raise exception 'LVN_FIX_CHECK: anon must not execute';
  end if;

  raise notice 'LVN_FIX_CHECK ok — zone bbox prefilter applied, round-trip md5 identical';
end $$;
