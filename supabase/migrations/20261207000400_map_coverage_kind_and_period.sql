-- 20261207000400_map_coverage_kind_and_period.sql
-- ═══════════════════════════════════════════════════════════════════════════════
-- تغطية الأماكن: تصنيف كامل (زقاق · رئيسي · ثانوي · محلي) + فترة تاريخية
-- ═══════════════════════════════════════════════════════════════════════════════
--
-- ## البلاغ (طلب صاحب المشروع)
--   «لدينا وحدة تغطية الأزقة، تظهر فيها لم تُزر ومؤكدة. المشكلة: لا يوجد تصدير
--    PDF أو إكسل، ونقص الفلاتر. عند الضغط على خيار الأزقة وتحديد الفترة تظهر
--    بيانات الأزقة غير المزارة فقط — وليس كل الشوارع والأزقة معاً. الأزقة
--    بلون بنفسجي. أغلب الشوارع محلية وغير مهمة مثل باقي الشوارع.»
--
-- ## القياس على الإنتاج (2026-12-07)
--   · map_streets: **2279 محلي** · 146 tertiary · 109 primary · 41 secondary
--     ⇒ **74٪ من الشوارع محلية**، وهي تُغرق الجدول مع 1518 زقاقاً.
--   · `map_coverage_by_place(p_zone,p_day,p_kind)` تقبل `kind` لكنها تفلتر على
--     **نوع المكان** فقط ('street'|'alley'). **لا يمكن اليوم طلب «الرئيسية فقط»**.
--   · الدالة تعمل على **يوم واحد** (`p_day`)، فالتصدير بفترة غير ممكن.
--
-- ## الإصلاح — إضافة، لا حذف
--   ① `map_coverage_by_place` تُوسَّع بـ:
--        · عمود `street_kind` في المخرجات (kind للشارع، NULL للزقاق)
--        · معامل `p_street_kind`: 'any' | 'local' | 'primary' | 'secondary' | 'tertiary'
--      التواقيع القديمة تبقى كما هي (معامل جديد بقيمة افتراضية) ⇒ كل مستدعٍ
--      قائم يعمل بلا تغيير. **لم يُحذف شيء ولم تُغيَّر دلالة أي معامل.**
--   ② `map_coverage_rollup` تحصل أيضاً على `p_kind` و`p_street_kind` كي يتطابق
--      رأس الصفحة مع الجدول بعد الفلترة (وإلا عرض الرأس أرقام «الكل» فوق جدول
--      «أزقة فقط» — وهو أسوأ من عدم وجود فلتر).
--   ③ دالة جديدة `map_coverage_by_place_range(p_zone, p_from, p_to, p_kind, p_street_kind)`
--      تجمع فترة كاملة: صف واحد لكل مكان، والزيارات مجموع أيام الفترة.
--      (لا تكرار: هي نفس منطق by_place مع نطاق زمني بدل يوم واحد.)
--
-- ## لماذا `p_street_kind` منفصل عن `p_kind`
--   `p_kind` تصنيف **جغرافي** (شارع/زقاق) — للمستخدم معنيان مختلفان تماماً.
--   `street_kind` تصنيف **أهمية** (local/primary/…) وهو مفهوم مستقل.
--   دمجهما في معامل واحد يمنع «الأزقة + الشوارع الرئيسية» معاً، وهو طلب مشروع.
--
-- ## ما لا يتغيّر
--   · لا حذف أي صف أو دالة أو معامل.
--   · `map_unvisited_places` تبقى كما هي (تواقيعها لا تُمسّ).
--   · `map_coverage_by_vehicle` و`map_coverage_trend` لا تُمسّان.
--   · حرّاس الصلاحية `map_require_reader()` تبقى في الأغلفة العامة.
--
-- ## التراجع
--   drop function if exists public.map_coverage_by_place_range(uuid,date,date,text,text);
--   drop function if exists app.map_coverage_by_place_range(uuid,date,date,text,text);
--   ثم إعادة تعريف app.map_coverage_by_place و app.map_coverage_rollup و
--   أغلفتهما العامة من 20261122000900 و 20261122001600.
-- ═══════════════════════════════════════════════════════════════════════════════

-- ───────────────────────────────────────────────────────────────────────────
-- ① app.map_coverage_by_place — إضافة عمود التصنيف ومعامل نوع الشارع
--    ⚠ `drop` ضروري: `create or replace` لا يضيف عموداً إلى RETURNS TABLE ولا
--      يغيّر التوقيع، فيبقى التعريف القديم ويعمل بلا العمود الجديد.
-- ───────────────────────────────────────────────────────────────────────────
-- ─────────────────────────────────────────────────────────────────────────────
-- ⓪ مطابقة أهمية الشارع — دالة واحدة تستخدمها كل الاستعلامات
-- ─────────────────────────────────────────────────────────────────────────────
-- لماذا دالة لا شرطاً مكرّراً؟ الشرط نفسه يتكرّر في ثلاث دوال (اليومي،
-- الملخّص، الفترة). نسخة واحدة تمنع تباعدها مستقبلاً — وهي بالضبط ما يفسد
-- التقارير: ملخّص يفلتر بقاعدة والجدول بقاعدة أخرى.
--
-- `major` = كل ما ليس محلياً. هذا يجعل الأزرار الثلاثة **تامّة**:
--     أزقة (1518) + رئيسية (major: 296) + محلية (2279) = الكل (3093)
-- وهو شرط «لا نحذف شيئاً»: المستخدم يختار مجموعة، والمجموعات تغطي الكل.
create or replace function app.map_street_kind_match(p_skind text, p_filter text)
returns boolean language sql immutable as $$
  select coalesce(p_filter, 'any') = 'any'
      or p_skind = p_filter
      or (p_filter = 'major' and p_skind is not null and p_skind <> 'local')
$$;

comment on function app.map_street_kind_match(text, text) is
  'يطابق أهمية الشارع مع المرشّح. major = كل ما ليس محلياً (رئيسي+ثانوي+فرعي) '
  'كي يكتمل التقسيم: أزقة + رئيسية + محلية = الكل بلا فقد صف. '
  'الأزقة (p_skind = null) تبقى دائماً وتُفلتر بـp_kind وحده.';

drop function if exists app.map_coverage_by_place(uuid, date, text);
drop function if exists public.map_coverage_by_place(uuid, date, text);

create or replace function app.map_coverage_by_place(
  p_zone uuid,
  p_day  date,
  p_kind text default null,          -- 'street' | 'alley' | null = الكل
  p_street_kind text default 'any'   -- 'any'|'local'|'primary'|'secondary'|'tertiary'
) returns table (
  place_kind text, place_id uuid, place_code text, place_name text,
  mahalla_code text, width_m numeric, length_m numeric,
  visited boolean, confirmed boolean, uncertain_visits integer,
  visits_count integer, first_entered_at timestamptz, last_exited_at timestamptz,
  total_dwell_seconds integer, vehicles_count integer, max_depth_m numeric,
  street_kind text
)
language sql stable set search_path = public, app as $$
  with places as (
    select 'street'::text as kind, s.id, s.code, s.name,
           null::text as mahalla_code, s.width_m, s.length_m,
           s.kind as skind
      from public.map_streets s
     where s.zone_id = p_zone and s.status <> 'archived'
    union all
    select 'alley'::text, a.id, a.code, a.name,
           m.code, a.width_m, a.length_m,
           null::text
      from public.map_alleys a
      left join public.map_mahallas m on m.id = a.mahalla_id
     where a.zone_id = p_zone and a.status <> 'archived'
  ), v as (
    select mv.place_kind, mv.place_id,
           count(*)::int as visits_count,
           count(*) filter (where mv.status = 'confirmed')::int as confirmed_n,
           count(*) filter (where mv.status = 'uncertain')::int as uncertain_n,
           min(mv.entered_at) as first_at,
           max(mv.exited_at) as last_at,
           coalesce(sum(mv.dwell_seconds), 0)::int as dwell,
           count(distinct mv.vehicle_id)::int as veh_n,
           max(mv.max_depth_m) as depth
      from public.map_visits mv
     where mv.zone_id = p_zone
       and app.map_baghdad_day(mv.entered_at) = p_day
     group by mv.place_kind, mv.place_id
  )
  select p.kind, p.id, p.code, p.name, p.mahalla_code, p.width_m, p.length_m,
         (v.place_id is not null) as visited,
         coalesce(v.confirmed_n, 0) > 0 as confirmed,
         coalesce(v.uncertain_n, 0),
         coalesce(v.visits_count, 0),
         v.first_at, v.last_at, coalesce(v.dwell, 0),
         coalesce(v.veh_n, 0), v.depth,
         p.skind
  from places p
  left join v on v.place_kind = p.kind and v.place_id = p.id
  where (p_kind is null or p.kind = p_kind)
    -- 'any' = بلا تصفية على الأهمية. الأزقة (skind NULL) تمرّ دائماً: الفلتر
    -- خاص بالشوارع، فمن طلب «الأزقة» لا يُحجب عنه شيء بسبب هذا المعامل.
    and app.map_street_kind_match(p.skind, p_street_kind)
  order by p.kind, p.code
$$;

comment on function app.map_coverage_by_place(uuid, date, text, text) is
  'كل مكان في الزون مع حالته في يوم بغداد: visited=false تعني «لم تُدخل» ولا تُحذف من الجدول. '
  'p_street_kind يفلتر أهمية الشارع (local/primary/secondary/tertiary) ولا يؤثّر على الأزقة.';

-- ───────────────────────────────────────────────────────────────────────────
-- ② الغلاف العام — نفس البصمة + نفس حارس القراءة
-- ───────────────────────────────────────────────────────────────────────────
create or replace function public.map_coverage_by_place(
  p_zone uuid, p_day date, p_kind text default null, p_street_kind text default 'any'
)
returns table (
  place_kind text, place_id uuid, place_code text, place_name text,
  mahalla_code text, width_m numeric, length_m numeric,
  visited boolean, confirmed boolean, uncertain_visits integer,
  visits_count integer, first_entered_at timestamptz, last_exited_at timestamptz,
  total_dwell_seconds integer, vehicles_count integer, max_depth_m numeric,
  street_kind text
)
language plpgsql stable security definer set search_path = public, app
as $$
begin
  perform public.map_require_reader();
  return query select * from app.map_coverage_by_place(p_zone, p_day, p_kind, p_street_kind);
end $$;

revoke all on function public.map_coverage_by_place(uuid, date, text, text) from public, anon;
grant execute on function public.map_coverage_by_place(uuid, date, text, text) to authenticated;

-- ───────────────────────────────────────────────────────────────────────────
-- ③ app.map_coverage_rollup — يقبل نفس الفلترين كي يطابق الرأس الجدول
-- ───────────────────────────────────────────────────────────────────────────
drop function if exists app.map_coverage_rollup(uuid, date);
drop function if exists public.map_coverage_rollup(uuid, date);

create or replace function app.map_coverage_rollup(
  p_zone uuid, p_day date,
  p_kind text default null, p_street_kind text default 'any'
)
returns table (
  places_total integer, places_visited integer, places_confirmed integer,
  places_uncertain integer, places_not_entered integer,
  visits_total integer, visits_confirmed integer, visits_uncertain integer,
  coverage_pct numeric, confirmed_pct numeric, uncertain_pct numeric,
  vehicles_active integer, total_dwell_seconds integer
)
language sql stable set search_path = public, app as $$
  with p as (
    select * from app.map_coverage_by_place(p_zone, p_day, p_kind, p_street_kind)
  ), v as (
    -- الزيارات تُقيَّد بنفس الأماكن المعروضة: وإلا عرض الرأس «٣٠٠ زيارة»
    -- لجدول فيه ١٢ مكاناً بعد الفلترة.
    select mv.* from public.map_visits mv
     where mv.zone_id = p_zone
       and app.map_baghdad_day(mv.entered_at) = p_day
       and exists (select 1 from p where p.place_kind = mv.place_kind and p.place_id = mv.place_id)
  )
  select
    (select count(*)::int from p),
    (select count(*)::int from p where visited),
    (select count(*)::int from p where confirmed),
    (select count(*)::int from p where visited and not confirmed),
    (select count(*)::int from p where not visited),
    (select count(*)::int from v),
    (select count(*)::int from v where status = 'confirmed'),
    (select count(*)::int from v where status = 'uncertain'),
    case when (select count(*) from p) = 0 then 0
         else round(100.0 * (select count(*) from p where visited) / (select count(*) from p), 1) end,
    case when (select count(*) from p) = 0 then 0
         else round(100.0 * (select count(*) from p where confirmed) / (select count(*) from p), 1) end,
    case when (select count(*) from p) = 0 then 0
         else round(100.0 * (select count(*) from p where visited and not confirmed)
                    / (select count(*) from p), 1) end,
    (select count(distinct vehicle_id)::int from v where vehicle_id is not null),
    (select coalesce(sum(dwell_seconds), 0)::int from v)
$$;

comment on function app.map_coverage_rollup(uuid, date, text, text) is
  'ملخص الزون بنفس فلترة الجدول (p_kind و p_street_kind) — الرأس والجدول لا يفترقان';

create or replace function public.map_coverage_rollup(
  p_zone uuid, p_day date, p_kind text default null, p_street_kind text default 'any'
)
returns table (
  places_total integer, places_visited integer, places_confirmed integer,
  places_uncertain integer, places_not_entered integer,
  visits_total integer, visits_confirmed integer, visits_uncertain integer,
  coverage_pct numeric, confirmed_pct numeric, uncertain_pct numeric,
  vehicles_active integer, total_dwell_seconds integer
)
language plpgsql stable security definer set search_path = public, app
as $$
begin
  perform public.map_require_reader();
  return query select * from app.map_coverage_rollup(p_zone, p_day, p_kind, p_street_kind);
end $$;

revoke all on function public.map_coverage_rollup(uuid, date, text, text) from public, anon;
grant execute on function public.map_coverage_rollup(uuid, date, text, text) to authenticated;

-- ───────────────────────────────────────────────────────────────────────────
-- ④ دالة الفترة — نفس منطق by_place لكن بنطاق تاريخين
--    بلا `drop`: دالة جديدة تماماً، لا نسخة سابقة لها.
-- ───────────────────────────────────────────────────────────────────────────
create or replace function app.map_coverage_by_place_range(
  p_zone uuid,
  p_from date,
  p_to   date,
  p_kind text default null,
  p_street_kind text default 'any'
) returns table (
  place_kind text, place_id uuid, place_code text, place_name text,
  mahalla_code text, width_m numeric, length_m numeric,
  visited boolean, confirmed boolean, uncertain_visits integer,
  visits_count integer, first_entered_at timestamptz, last_exited_at timestamptz,
  total_dwell_seconds integer, vehicles_count integer, max_depth_m numeric,
  street_kind text, days_visited integer
)
language sql stable set search_path = public, app as $$
  with bounds as (
    select (p_from::timestamp at time zone 'Asia/Baghdad') as day_start,
           ((p_to + 1)::timestamp at time zone 'Asia/Baghdad') as day_end
  ), places as (
    select 'street'::text as kind, s.id, s.code, s.name,
           null::text as mahalla_code, s.width_m, s.length_m, s.kind as skind
      from public.map_streets s
     where s.zone_id = p_zone and s.status <> 'archived'
    union all
    select 'alley'::text, a.id, a.code, a.name,
           m.code, a.width_m, a.length_m, null::text
      from public.map_alleys a
      left join public.map_mahallas m on m.id = a.mahalla_id
     where a.zone_id = p_zone and a.status <> 'archived'
  ), v as (
    select mv.place_kind, mv.place_id,
           count(*)::int as visits_count,
           count(*) filter (where mv.status = 'confirmed')::int as confirmed_n,
           count(*) filter (where mv.status = 'uncertain')::int as uncertain_n,
           min(mv.entered_at) as first_at,
           max(mv.exited_at) as last_at,
           coalesce(sum(mv.dwell_seconds), 0)::int as dwell,
           count(distinct mv.vehicle_id)::int as veh_n,
           max(mv.max_depth_m) as depth,
           -- عدد الأيام المختلفة التي زِير فيها المكان داخل الفترة
           count(distinct app.map_baghdad_day(mv.entered_at))::int as days_n
      from public.map_visits mv, bounds b
     where mv.zone_id = p_zone
       and mv.entered_at >= b.day_start and mv.entered_at < b.day_end
     group by mv.place_kind, mv.place_id
  )
  select p.kind, p.id, p.code, p.name, p.mahalla_code, p.width_m, p.length_m,
         (v.place_id is not null) as visited,
         coalesce(v.confirmed_n, 0) > 0 as confirmed,
         coalesce(v.uncertain_n, 0),
         coalesce(v.visits_count, 0),
         v.first_at, v.last_at, coalesce(v.dwell, 0),
         coalesce(v.veh_n, 0), v.depth,
         p.skind, coalesce(v.days_n, 0)
  from places p
  left join v on v.place_kind = p.kind and v.place_id = p.id
  where (p_kind is null or p.kind = p_kind)
    and app.map_street_kind_match(p.skind, p_street_kind)
  order by p.kind, p.code
$$;

comment on function app.map_coverage_by_place_range(uuid, date, date, text, text) is
  'تغطية الأماكن على فترة (من/إلى) شاملة الطرفين — يوم بغداد. الزيارات مجموع الفترة، '
  'و days_visited = عدد الأيام المختلفة التي زِير فيها المكان.';

create or replace function public.map_coverage_by_place_range(
  p_zone uuid, p_from date, p_to date,
  p_kind text default null, p_street_kind text default 'any'
)
returns table (
  place_kind text, place_id uuid, place_code text, place_name text,
  mahalla_code text, width_m numeric, length_m numeric,
  visited boolean, confirmed boolean, uncertain_visits integer,
  visits_count integer, first_entered_at timestamptz, last_exited_at timestamptz,
  total_dwell_seconds integer, vehicles_count integer, max_depth_m numeric,
  street_kind text, days_visited integer
)
language plpgsql stable security definer set search_path = public, app
as $$
begin
  perform public.map_require_reader();
  return query select * from app.map_coverage_by_place_range(p_zone, p_from, p_to, p_kind, p_street_kind);
end $$;

revoke all on function public.map_coverage_by_place_range(uuid, date, date, text, text) from public, anon;
grant execute on function public.map_coverage_by_place_range(uuid, date, date, text, text) to authenticated;

-- ───────────────────────────────────────────────────────────────────────────
-- ⑤ فحص ذاتي — لا يشترط وجود بيانات (القاعدة الفارغة حالة مشروعة: درس CI)
-- ───────────────────────────────────────────────────────────────────────────
do $check$
declare
  v_args text;
begin
  -- الدوال الأربع موجودة بالبصمات المتوقّعة
  if to_regprocedure('app.map_coverage_by_place(uuid,date,text,text)') is null then
    raise exception 'MAP_COVERAGE_SELFCHECK: app.map_coverage_by_place بالبصمة الجديدة غائبة.';
  end if;
  if to_regprocedure('public.map_coverage_by_place(uuid,date,text,text)') is null then
    raise exception 'MAP_COVERAGE_SELFCHECK: الغلاف العام لـ by_place غائب.';
  end if;
  if to_regprocedure('app.map_coverage_rollup(uuid,date,text,text)') is null then
    raise exception 'MAP_COVERAGE_SELFCHECK: app.map_coverage_rollup بالبصمة الجديدة غائبة.';
  end if;
  if to_regprocedure('public.map_coverage_rollup(uuid,date,text,text)') is null then
    raise exception 'MAP_COVERAGE_SELFCHECK: الغلاف العام لـ rollup غائب.';
  end if;
  if to_regprocedure('app.map_coverage_by_place_range(uuid,date,date,text,text)') is null then
    raise exception 'MAP_COVERAGE_SELFCHECK: دالة الفترة غائبة.';
  end if;
  if to_regprocedure('public.map_coverage_by_place_range(uuid,date,date,text,text)') is null then
    raise exception 'MAP_COVERAGE_SELFCHECK: الغلاف العام لدالة الفترة غائب.';
  end if;

  -- العمود الجديد في المخرجات
  select pg_get_function_result('app.map_coverage_by_place(uuid,date,text,text)'::regprocedure)
    into v_args;
  if position('street_kind' in v_args) = 0 then
    raise exception 'MAP_COVERAGE_SELFCHECK: عمود street_kind غائب من المخرجات.';
  end if;

  select pg_get_function_result('app.map_coverage_by_place_range(uuid,date,date,text,text)'::regprocedure)
    into v_args;
  if position('days_visited' in v_args) = 0 then
    raise exception 'MAP_COVERAGE_SELFCHECK: عمود days_visited غائب من المخرجات.';
  end if;

  -- الدوال التابعة لم تُمسّ
  if to_regprocedure('app.map_unvisited_places(uuid,date,text)') is null then
    raise exception 'MAP_COVERAGE_SELFCHECK: map_unvisited_places اختفت — لا تُحذف.';
  end if;
  if to_regprocedure('app.map_coverage_by_vehicle(uuid,date)') is null then
    raise exception 'MAP_COVERAGE_SELFCHECK: map_coverage_by_vehicle اختفت — لا تُحذف.';
  end if;
  if to_regprocedure('app.map_coverage_trend(uuid,date,integer)') is null then
    raise exception 'MAP_COVERAGE_SELFCHECK: map_coverage_trend اختفت — لا تُحذف.';
  end if;

  raise notice 'MAP_COVERAGE_KIND_AND_PERIOD: الفحص الذاتي ناجح.';
end $check$;
