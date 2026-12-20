-- ═══════════════════════════════════════════════════════════════════════════════
-- 20261217000700 · إصلاح تضخّم صفوف المقاطع وتغطية الشارع
-- ═══════════════════════════════════════════════════════════════════════════════
--
-- السبب الجذري:
--   كانت _map_near تحفظ صفاً لكل مقطع مسار قريب، مع أن الاستعلام الداخلي
--   يقرأ h.id باسم pos_id ثم يُسقطه. لذلك كان الإصلاح GPS الواحد يستطيع أن
--   يصبح عدة صفوف متساوية الزمن؛ lag()/count(*) كانا يعاملان صفوف المقاطع
--   كأنها إصلاحات منفصلة.
--
-- الإصلاح:
--   1) حمل pos_id إلى _map_near، واجمع المطابقات إلى أقرب مسافة لكل
--      (إصلاح GPS × معلم) قبل ترتيب النقاط.
--   2) ثبّت كسر التعادل بـ(pos_id) وعدّ الإصلاحات المميزة في الجزيرة.
--   3) لا تعتبر الشارع غطاءً للزقاق بسبب تزامن غلافين زمنيين فقط. قِس اتحاد
--      الفترات بين إصلاحين متتاليين يدعمان مكانياً الزقاق والشارع نفسيهما؛
--      لا تضاعف الفترات المتراكبة، ولا تتجاوز التغطية مكوث المرشح.
--   4) احفظ صفوف confirmed القائمة وقيمها وseq عند إعادة بناء نافذتها؛ فالترحيل
--      لا يملك صلاحية إعادة تصنيف الزيارات المؤكدة أو حذفها.
--
-- لا يغيّر هذا الترحيل بيانات map_visits ولا يشغّل المحرك أو العامل. إنه يحدّث
--   تعريف الدالة فقط عند تطبيقه، مع حماية confirmed عند أي إعادة بناء لاحقة.
--   الترحيل جراحي ومحروس: إذا اختلف جسم الدالة عن
--   النسخة المتوقعة، يفشل بدلاً من ترقيع موضع غير معروف.
-- ═══════════════════════════════════════════════════════════════════════════════

do $patch$
declare
  v_def          text;
  v_after        text;
  v_near         text;
  v_stmt         text;
  v_island       text;
  v_new_cand     text;
  v_old          text;
  v_new          text;
  v_start        integer;
  v_end          integer;
  v_rel          integer;
  v_n            integer;
  v_anchor       text;
  v_near_end_tag constant text := 'where m.depth <= s.radius_m + 55.0;';
  v_select_tag   constant text := '  select place_kind, place_id, place_code, place_name, vehicle_id, device_id,';
begin
  v_def := pg_get_functiondef(
    'app.map_build_visits(uuid,timestamptz,timestamptz,uuid,int,int,boolean,boolean)'::regprocedure
  );

  if position('count(distinct pos_id) filter (where inside_n)' in v_def) > 0
     and position('range_agg(tstzrange(' in v_def) > 0
     and position('_map_preserve_confirmed' in v_def) > 0 then
    raise notice 'MAP_VISIT_FIX: already present — skipping';
    return;
  end if;

  if position('create temp table if not exists _map_near' in v_def) = 0
     or position('insert into _map_near' in v_def) = 0
     or position('insert into _map_island' in v_def) = 0
     or position('with cand as (' in v_def) = 0
     or position(v_near_end_tag in v_def) = 0 then
    raise exception 'MAP_VISIT_FIX: expected map_build_visits anchors not found — refusing to patch';
  end if;

  v_after := v_def;

  -- سجّل confirmed في أيام الترقيم كاملةً قبل الاستبدال أو الإضافة. يبقى سجلها
  -- ومحتواها وseq كما هوما حتى لو لم تعد النقاط الفريدة تحقق شرط التأكيد.
  v_anchor := '  if p_replace then';
  v_start := position(v_anchor in v_after);
  if v_start = 0 then
    raise exception 'MAP_VISIT_FIX: replace-window anchor missing';
  end if;
  v_new := $preserve$
  create temp table if not exists _map_preserve_confirmed (
    id uuid primary key
  );
  truncate _map_preserve_confirmed;
  insert into _map_preserve_confirmed (id)
  select v.id
    from public.map_visits v
   where v.placeday between v_day_from and v_day_to
     and v.status = 'confirmed';
$preserve$;
  v_after := substring(v_after from 1 for v_start - 1) || v_new || chr(10)
      || substring(v_after from v_start);

  -- احذف غير المؤكد فقط؛ بقاء confirmed ضروري لأن هذا الترحيل لا يملك صلاحية
  -- إعادة تصنيف أو حذف الزيارات التي سبق اعتمادها.
  v_start := position('delete from public.map_visits v' in v_after);
  if v_start = 0 then
    raise exception 'MAP_VISIT_FIX: replace delete block missing';
  end if;
  v_rel := position(';' in substring(v_after from v_start));
  if v_rel = 0 then
    raise exception 'MAP_VISIT_FIX: replace delete terminator missing';
  end if;
  v_end := v_start + v_rel - 1;
  v_stmt := substring(v_after from v_start for v_rel);
  v_old := 'and (p_vehicle is null or v.vehicle_id = p_vehicle);';
  if position(v_old in v_stmt) = 0 then
    raise exception 'MAP_VISIT_FIX: replace delete scope differs — refusing to patch';
  end if;
  v_new := 'and (p_vehicle is null or v.vehicle_id = p_vehicle)' || chr(10)
        || '       and v.status <> ''confirmed'';';
  v_stmt := replace(v_stmt, v_old, v_new);
  v_after := substring(v_after from 1 for v_start - 1) || v_stmt
      || substring(v_after from v_end + 1);

  -- إضافة العمود بعد إنشاء الجدول وقبل TRUNCATE. هذا ALTER ضروري أيضاً
  -- للجلسات الطويلة التي قد تحتفظ بجدول temp قديم أنشأته نسخة المحرك السابقة.
  v_start := position('truncate _map_near;' in v_after);
  if v_start = 0 then
    raise exception 'MAP_VISIT_FIX: _map_near truncate not found';
  end if;
  -- موضع الإضافة لا يعتمد على تنسيق pg_get_functiondef؛ المسافة البادئة غير مهمة نحوياً.
  v_after := substring(v_after from 1 for v_start - 1)
      || 'alter table pg_temp._map_near add column if not exists pos_id bigint;' || chr(10)
      || substring(v_after from v_start);

  -- أعد كتابة إدخال _map_near فقط، مع قائمة أعمدة صريحة لتعمل سواء أُضيف
  -- pos_id حديثاً أو كان قد أُلحِق بجدول temp قديم في جلسة قائمة.
  v_start := position('insert into _map_near' in v_after);
  if v_start = 0 then
    raise exception 'MAP_VISIT_FIX: near insert block start not found';
  end if;
  v_rel := position(v_near_end_tag in substring(v_after from v_start));
  if v_rel = 0 then
    raise exception 'MAP_VISIT_FIX: near insert block end not found';
  end if;
  v_end := v_start + v_rel + length(v_near_end_tag) - 1;
  v_near := substring(v_after from v_start for v_end - v_start + 1);

  v_old := 'insert into _map_near';
  v_new := 'insert into _map_near (device_id, vehicle_id, place_kind, place_id, place_code, place_name, fix_time, depth_m, radius_m, inside_n, pos_id)';
  if position(v_old in v_near) = 0 then
    raise exception 'MAP_VISIT_FIX: near INSERT anchor missing';
  end if;
  v_near := replace(v_near, v_old, v_new);

  v_old := 'h.fix_time, m.depth, s.radius_m, m.depth <= s.radius_m';
  v_new := 'h.fix_time, min(m.depth), min(s.radius_m), min(m.depth) <= min(s.radius_m), h.pos_id';
  if position(v_old in v_near) = 0 then
    raise exception 'MAP_VISIT_FIX: near SELECT projection differs — refusing to patch';
  end if;
  v_near := replace(v_near, v_old, v_new);

  v_old := v_near_end_tag;
  v_new := 'where m.depth <= s.radius_m + 55.0' || chr(10)
        || '   group by h.pos_id, h.device_id, h.vehicle_id, s.place_kind, s.place_id,' || chr(10)
        || '            s.place_code, s.place_name, h.fix_time;';
  v_near := replace(v_near, v_old, v_new);
  v_after := substring(v_after from 1 for v_start - 1) || v_near || substring(v_after from v_end + 1);

  -- فهرس مساعد للربط المكاني بين صف alley وصف street لنفس إصلاح GPS.
  v_anchor := 'create index if not exists _map_near_place on _map_near (place_kind, place_id, vehicle_id, fix_time);';
  if position(v_anchor in v_after) = 0 then
    raise exception 'MAP_VISIT_FIX: _map_near_place index anchor missing';
  end if;
  v_after := replace(v_after, v_anchor,
    v_anchor || chr(10) ||
    '  create index if not exists _map_near_fix on _map_near (vehicle_id, pos_id, place_kind, place_id);');

  -- الترتيب الثابت والعدّ على مستوى إصلاح GPS الفريد، لا صفوف المقاطع.
  v_start := position('insert into _map_island' in v_after);
  if v_start = 0 then
    raise exception 'MAP_VISIT_FIX: island block start not found';
  end if;
  v_rel := position('  create temp table if not exists _map_merged' in substring(v_after from v_start));
  if v_rel = 0 then
    raise exception 'MAP_VISIT_FIX: island block end not found';
  end if;
  v_end := v_start + v_rel - 1;
  v_island := substring(v_after from v_start for v_end - v_start);

  v_n := (length(v_island) - length(replace(v_island, 'order by m.fix_time', '')))
         / length('order by m.fix_time');
  if v_n <> 3 then
    raise exception 'MAP_VISIT_FIX: expected three timestamp windows in island block; found %', v_n;
  end if;
  v_island := replace(v_island, 'order by m.fix_time', 'order by m.fix_time, m.pos_id');

  v_n := (length(v_island) - length(replace(v_island, 'order by n.fix_time', '')))
         / length('order by n.fix_time');
  if v_n <> 1 then
    raise exception 'MAP_VISIT_FIX: expected one island-group ordering; found %', v_n;
  end if;
  v_island := replace(v_island, 'order by n.fix_time', 'order by n.fix_time, n.pos_id');

  -- pg_get_functiondef قد يحفظ مسافتين بعد device_id من الترحيل الأصلي؛
  -- اقبل الشكلين المعروفين فقط، وارفض أي شكل آخر بدلاً من ترقيع تقريبي.
  v_old := 'array_agg(device_id  order by fix_time)';
  v_new := 'array_agg(device_id  order by fix_time, pos_id)';
  if position(v_old in v_island) = 0 then
    v_old := 'array_agg(device_id order by fix_time)';
    v_new := 'array_agg(device_id order by fix_time, pos_id)';
  end if;
  if position(v_old in v_island) = 0 then
    raise exception 'MAP_VISIT_FIX: island device ordering anchor missing';
  end if;
  v_island := replace(v_island, v_old, v_new);

  v_old := 'count(*) filter (where inside_n)::int,';
  if position(v_old in v_island) = 0 then
    raise exception 'MAP_VISIT_FIX: island point-count anchor missing';
  end if;
  v_island := replace(v_island, v_old, 'count(distinct pos_id) filter (where inside_n)::int,');

  v_old := 'having count(*) filter (where inside_n) > 0;';
  if position(v_old in v_island) = 0 then
    raise exception 'MAP_VISIT_FIX: island HAVING anchor missing';
  end if;
  v_island := replace(v_island, v_old, 'having count(distinct pos_id) filter (where inside_n) > 0;');

  v_after := substring(v_after from 1 for v_start - 1) || v_island || substring(v_after from v_end);

  -- بدلاً من جمع أغلفة street الزمنية (الذي قد يحتسب الثانية نفسها مراراً)،
  -- قِس فترات الدعم المكاني الفعلي: إصلاحان متتاليان في الزقاق والشارع نفسيهما.
  -- range_agg يدمج الفترات المتداخلة؛ ثم نحدّ النتيجة بمكوث المرشح.
  v_start := position('  with cand as (' in v_after);
  if v_start = 0 then
    raise exception 'MAP_VISIT_FIX: candidate CTE anchor missing';
  end if;
  v_rel := position(v_select_tag in substring(v_after from v_start));
  if v_rel = 0 then
    raise exception 'MAP_VISIT_FIX: candidate SELECT boundary missing';
  end if;
  v_end := v_start + v_rel - 1;

  v_new_cand := $candidate$
  with cand as (
    select m.*,
           case when m.place_kind = 'alley' and m.dwell_s > 0 then coalesce((
             select least(
               m.dwell_s::numeric,
               coalesce(sum(extract(epoch from (upper(u.cover_range) - lower(u.cover_range)))), 0)::numeric
             )
               from unnest((
                 select range_agg(tstzrange(
                          greatest(o.fix_time, m.entered_at),
                          least(o.next_fix_time, m.exited_at),
                          '[)'
                        ))
                   from (
                     select t.*,
                            lead(t.fix_time) over (
                              partition by t.street_id order by t.fix_time, t.pos_id
                            ) as next_fix_time,
                            lead(t.alley_inside) over (
                              partition by t.street_id order by t.fix_time, t.pos_id
                            ) as next_alley_inside,
                            lead(t.street_inside) over (
                              partition by t.street_id order by t.fix_time, t.pos_id
                            ) as next_street_inside
                       from (
                         select a.pos_id, a.fix_time, a.inside_n as alley_inside,
                                st.place_id as street_id,
                                coalesce(sf.inside_n, false) as street_inside
                           from _map_near a
                           cross join (
                             select distinct s.place_id
                               from _map_near s
                              where s.place_kind = 'street'
                                and s.vehicle_id = m.vehicle_id
                                and s.fix_time >= m.entered_at
                                and s.fix_time <= m.exited_at
                           ) st
                           left join _map_near sf
                             on sf.pos_id = a.pos_id
                            and sf.vehicle_id = a.vehicle_id
                            and sf.place_kind = 'street'
                            and sf.place_id = st.place_id
                          where a.place_kind = 'alley'
                            and a.place_id = m.place_id
                            and a.vehicle_id = m.vehicle_id
                            and a.fix_time >= m.entered_at
                            and a.fix_time <= m.exited_at
                       ) t
                   ) o
                  where o.alley_inside
                    and o.street_inside
                    and o.next_alley_inside
                    and o.next_street_inside
                    and o.next_fix_time > o.fix_time
                    and o.next_fix_time - o.fix_time <= make_interval(secs => p_max_gap_seconds)
               )) as u(cover_range)
           ), 0)
           else 0 end as street_cover_s
      from _map_merged m
  )
$candidate$;

  v_after := substring(v_after from 1 for v_start - 1) || v_new_cand || substring(v_after from v_end);

  -- حافظ على seq للصفوف confirmed الموجودة قبل إعادة البناء؛ أعد ترقيم الجديد فقط.
  v_old := 'and v.seq is distinct from x.rn;';
  if position(v_old in v_after) = 0 then
    raise exception 'MAP_VISIT_FIX: sequence update anchor missing';
  end if;
  v_new := 'and v.seq is distinct from x.rn' || chr(10)
        || '     and not exists (select 1 from pg_temp._map_preserve_confirmed p where p.id = v.id);';
  v_after := replace(v_after, v_old, v_new);

  -- تأكيد أن الإصلاح الداخلي لا غيّر التوقيع/الحراس/حدود القرار، وأن كل
  -- مسارات الحماية المطلوبة موجودة قبل إعادة تعريف الدالة.
  v_anchor := 'not exists (select 1 from pg_temp._map_preserve_confirmed p where p.id = v.id)';
  v_n := (length(v_after) - length(replace(v_after, v_anchor, ''))) / length(v_anchor);
  if v_n <> 1 then
    raise exception 'MAP_VISIT_FIX: expected one confirmed-sequence guard; found %', v_n;
  end if;

  if position('create temp table if not exists _map_preserve_confirmed' in v_after) = 0
     or position('insert into _map_preserve_confirmed (id)' in v_after) = 0
     or position('and v.status = ''confirmed''' in v_after) = 0
     or position('and v.status <> ''confirmed''' in v_after) = 0
     or position('insert into _map_near (device_id, vehicle_id, place_kind, place_id, place_code, place_name, fix_time, depth_m, radius_m, inside_n, pos_id)' in v_after) = 0
     or position('min(m.depth)' in v_after) = 0
     or position('count(distinct pos_id) filter (where inside_n)' in v_after) = 0
     or position('order by m.fix_time, m.pos_id' in v_after) = 0
     or position('pg_temp._map_near add column if not exists pos_id bigint' in v_after) = 0
     or position('range_agg(tstzrange(' in v_after) = 0
     or position('sf.pos_id = a.pos_id' in v_after) = 0
     or position('MAP_BUILD_GUARD_INSUFFICIENT_POINTS' in v_after) = 0
     or position('MAP_BUILD_WINDOW_INVALID' in v_after) = 0
     or position('p_min_dwell_seconds integer default 60' in lower(v_after)) = 0
     or position('p_max_gap_seconds integer default 300' in lower(v_after)) = 0
     or position('on conflict (vehicle_id, place_kind, place_id, entered_at) do nothing' in v_after) = 0
     or position('security definer' in lower(v_after)) = 0
     or position('statement_timeout' in lower(v_after)) = 0 then
    raise exception 'MAP_VISIT_FIX: post-patch contract check failed — refusing to replace function';
  end if;

  execute v_after;
  raise notice 'MAP_VISIT_FIX: unique GPS fixes, confirmed visits protected, spatial street-cover union applied';
end
$patch$;

comment on function app.map_build_visits(uuid,timestamptz,timestamptz,uuid,integer,integer,boolean,boolean) is
  'بناء زيارات GPS: إصلاح واحد لكل معلم قبل بناء الجزر؛ يحفظ الزيارات المؤكدة القائمة عند استبدال النافذة؛ وتغطية الشارع تتطلب فترات متتالية مدعومة مكانياً وتُحسب كاتحاد غير متداخل.';
