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

-- ⚠ `do nothing` لا `do update`: الصورة يجب أن تبقى **التعريف الأصلي قبل أي
-- تصحيح**. لو كتبنا فوقها، فعند إعادة تشغيل هذا الملف على قاعدة طُبِّق فيها
-- التصحيح مسبقاً تصبح «الصورة» هي النسخة المصحَّحة، فيصير فحص الذهاب والعودة
-- يقارن الشيء بنفسه بلا معنى (ويفشل خطأً).
insert into public._def_snapshot (tag, d)
select '20261204000400_before',
       pg_get_functiondef('app.map_build_visits(uuid,timestamptz,timestamptz,uuid,int,int,boolean,boolean)'::regprocedure)
on conflict (tag) do nothing;

-- ---------------------------------------------------------------------------
-- ١) تصحيح جراحي: إدراج تقييد نطاق الزون في مُدخل النقاط
-- ---------------------------------------------------------------------------
do $patch$
declare
  v_def    text;
  v_i      int;
  v_p      int;
  v_anchor_off int;
  v_ind    text;   -- المسافة البادئة الفعلية للسطر (لا المسافة المفترضة)
  v_next   text;   -- السطر التالي كاملاً
  v_tail   text;
  v_ins    text;
begin
  v_def := pg_get_functiondef('app.map_build_visits(uuid,timestamptz,timestamptz,uuid,int,int,boolean,boolean)'::regprocedure);

  -- لا تُطبَّق مرتين
  if position('zb.zb_min_lat' in v_def) > 0 then
    raise notice 'LVN_PATCH: already applied — skipping';
    return;
  end if;

  ----------------------------------------------------------------------------
  -- ① إدراج قراءة حدود الزون موضعياً.
  --
  --    ⚠ لماذا لا مرساة نصّية بمسافات ثابتة؟
  --    النسخة الأصلية افترضت إزاحة ١١ مسافة قبل `where h.fix_time >= p_from`.
  --    هذا صحيح على الإنتاج (حيث طُبِّق التصحيح يدوياً على تعريف حيّ)، لكنه
  --    **خاطئ عند إعادة بناء قاعدة فارغة**: الجسم المُعاد بناؤه من
  --    20261202000500 يضع نفس السطر بإزاحة ٧ مسافات (لأن جسم الاستعلام
  --    متداخل بمستوٍ آخر هناك). النتيجة: `anchor not found` وفشل السلسلة.
  --    الحل: نبحث عن السطر ونتجاهل إزاحته، ونُدرج بنفس إزاحة السطر الموجود
  --    حرفياً. النص المُنتَج عندئذ مطابق لما يُنتجه الإنتاج — لا انحراف.
  ----------------------------------------------------------------------------
  --
  --    ⚠ تحديد الموضع: نبدأ البحث من `insert into _map_near` فقط. هناك
  --    ربط آخر بنفس النص في استعلام **عدّ النقاط** أعلى الدالة، ولو طابقناه
  --    لأدرجنا الكتلة في المكان الخطأ (وسيبدو الترحيل ناجحاً!). الفحص
  --    الأسفل يمنع ذلك أيضاً: نتحقّق أن ما يلي السطر هو `where` قبل الربط.
  v_anchor_off := position('insert into _map_near' in v_def);

  if v_anchor_off = 0 then
    raise exception 'LVN_PATCH: _map_near insert not found — refusing to patch blindly';
  end if;

  v_p := position(
    'join public.gps_vehicle_bindings vb on vb.device_id = h.device_id' || chr(10)
    in substring(v_def from v_anchor_off));

  if v_p = 0 then
    raise exception 'LVN_PATCH: anchor not found — refusing to patch blindly';
  end if;

  v_i := v_anchor_off + v_p - 1;

  -- آخر حرف في سطر الربط (لا ما بعده): الإدراج يقع **قبل** chr(10)
  v_i := v_i + length('join public.gps_vehicle_bindings vb on vb.device_id = h.device_id') - 1;

  -- السطر التالي كاملاً (بعد chr(10))، ثم مسافته البادئة
  v_next := split_part(substring(v_def from v_i + 2), chr(10), 1);
  v_ind  := regexp_replace(v_next, '^([ \t]*).*$', '\1');

  if btrim(v_next) not like 'where h.fix_time >= p_from%' then
    raise exception 'LVN_PATCH: expected `where h.fix_time >= p_from` right after the device join — found something else';
  end if;

  -- كتلة القراءة، مسافة بادئة = إزاحة السطر نفسه + ٢ (تنسيق داخلي مقروء)
  v_ins := chr(10) || v_ind || 'cross join (select min(s.min_lat) - 0.0005 as zb_min_lat, max(s.max_lat) + 0.0005 as zb_max_lat,' || chr(10)
        || v_ind || '                   min(s.min_lng) - 0.0005 as zb_min_lng, max(s.max_lng) + 0.0005 as zb_max_lng' || chr(10)
        || v_ind || '             from _map_seg s) zb';

  v_def := substring(v_def from 1 for v_i) || v_ins || substring(v_def from v_i + 1);

  ----------------------------------------------------------------------------
  -- ② إضافة شرطي النطاق قبل شرط المركبة، داخل استعلام `_map_near` نفسه.
  --
  --    ⚠ لماذا لا نرسو على `and h.latitude is not null and h.longitude is not null`؟
  --    الإنتاج يضع الشرطين في **سطر واحد**، لكن الجسم المُعاد بناؤه من
  --    20261202000500 يضعهما في **سطرين** (وكذلك `where h.fix_time` في نفس
  --    السطر، أو في سطر منفصل). أي مرساة تفترض تنسيقاً واحداً تفشل على الآخر.
  --    لذلك نرسو على الشرط الأخير في الكتلة (`p_vehicle ...`) وهو سطر واحد
  --    في الحالتين، ونُدرج قبله بنفس إزاحته. كل الشروط AND ⇒ الترتيب لا يهم.
  ----------------------------------------------------------------------------
  v_anchor_off := position('insert into _map_near' in v_def);

  -- لا نفترض ما يلي الشرط: الإنتاج يضع بعده `)) h` على نفس السطر، وإعادة
  -- البناء تضع `chr(10)`. نرسو على الشرط وحده.
  v_p := position('and (p_vehicle is null or vb.garage_vehicle_id = p_vehicle)'
                  in substring(v_def from v_anchor_off));

  if v_p = 0 then
    raise exception 'LVN_PATCH: where-clause tail not found — refusing to patch blindly';
  end if;

  v_i := v_anchor_off + v_p - 1;   -- أول حرف من الشرط (بعد المسافات البادئة)

  -- المسافة البادئة الفعلية = آخر تتابع من مسافات/جدولة في النص السابق للشرط
  v_ind := substring(substring(v_def from 1 for v_i - 1) from '([ \t]*)$');

  -- موضع بداية السطر (قبل المسافات البادئة)
  v_i := v_i - length(v_ind);

  v_tail := v_ind || 'and h.latitude between zb.zb_min_lat and zb.zb_max_lat' || chr(10)
         || v_ind || 'and h.longitude between zb.zb_min_lng and zb.zb_max_lng' || chr(10);

  v_def := substring(v_def from 1 for v_i - 1) || v_tail || substring(v_def from v_i);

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
  -- لا نُثبّت مقدار النمو: الإضافة تحمل مسافة بادئة تعتمد على التعريف الحيّ
  -- (١١ مسافة على الإنتاج، ٧ عند إعادة البناء). ما يُثبَّت هو **العكس التام**:
  -- حذف الإضافتين يجب أن يعيد التعريف السابق بنفس البصمة md5 — وهو دليل
  -- أقوى من رقم نمو ثابت، ويكشف أي تغيير غير مقصود أينما وقع.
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
  -- فحص مسح الأماكن: مستقل عن تنسيق الأسطر (الإنتاج يضعه في سطر واحد،
  -- وإعادة البناء من 20261202000500 تضعه في سطرين). النصّ الحرفي كان
  -- يمرّ على الإنتاج ويفشل عند إعادة البناء من قاعدة فارغة.
  if position('into v_places' in v_def) = 0
     or position('from public.map_streets s' in v_def) = 0
     or position('from public.map_alleys a' in v_def) = 0 then
    raise exception 'LVN_FIX_CHECK: places scan lost';
  end if;
  if position('create index if not exists _map_near_place' in v_def) = 0 then raise exception 'LVN_FIX_CHECK: near index lost'; end if;

  -- يجب أن يكون قد نما فعلاً (منع «نجاح صامت» بلا إدراج)
  if length(v_def) <= v_before_len then
    raise exception 'LVN_FIX_CHECK: unexpected body change — body did not grow (% ⇒ %)', v_before_len, length(v_def);
  end if;

  -- الذهاب والعودة: نزع الإضافتين بمطابقة **مستقلة عن الإزاحة**.
  -- كل حذف يستهدف سطراً واحداً فقط (السطر يحتوي وسمه الفريد)، فيبقى
  -- الدليل قائماً: ما تبقّى بعد الحذف هو التعريف السابق حرفياً.
  v_after := v_def;

  -- (أ) سطر بداية كتلة القراءة
  v_after := regexp_replace(
    v_after,
    '[ \t]*cross join \(select min\(s\.min_lat\) - 0\.0005 as zb_min_lat[^\n]*\n',
    '', 'g');

  -- (ب) سطرا الوسائط الوسطى والذيل
  v_after := regexp_replace(
    v_after,
    '[ \t]*min\(s\.min_lng\) - 0\.0005 as zb_min_lng[^\n]*\n',
    '', 'g');
  v_after := regexp_replace(
    v_after,
    '[ \t]*from _map_seg s\) zb\n',
    '', 'g');

  -- (ج) شرطا النطاق
  v_after := regexp_replace(
    v_after,
    '[ \t]*and h\.latitude between zb\.zb_min_lat and zb\.zb_max_lat\n',
    '', 'g');
  v_after := regexp_replace(
    v_after,
    '[ \t]*and h\.longitude between zb\.zb_min_lng and zb\.zb_max_lng\n',
    '', 'g');

  if position('zb.zb_min_lat' in v_after) > 0 then
    raise exception 'LVN_FIX_CHECK: reverse patch left residue — round-trip cannot be trusted';
  end if;

  if md5(v_after) <> md5(v_before) then
    raise exception 'LVN_FIX_CHECK: round-trip mismatch — body changed beyond the single patch (before %, after %)', md5(v_before), md5(v_after);
  end if;

  if has_function_privilege('anon', 'app.map_build_visits(uuid,timestamptz,timestamptz,uuid,int,int,boolean,boolean)', 'execute') then
    raise exception 'LVN_FIX_CHECK: anon must not execute';
  end if;

  raise notice 'LVN_FIX_CHECK ok — zone bbox prefilter applied, round-trip md5 identical';
end $$;
