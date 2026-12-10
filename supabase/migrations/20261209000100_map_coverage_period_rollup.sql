-- ═══════════════════════════════════════════════════════════════════════════
-- 20261209000100 — التغطية على فترة: الملخّص + حارسا الاتساق
-- ═══════════════════════════════════════════════════════════════════════════
-- البلاغ (صاحب المشروع، ٢٠٢٦-١١-٢٤):
--   «حدّدت تاريخ من ١ إلى اليوم، والزيارات لم تتغيّر — يظهر كل شيء غير مزار.»
--
-- السبب كان في الواجهة (الجدول يُبنى من `day` لا من `from`/`to`)، لكن
-- الشاشة بعد الإصلاح تحتاج **ملخّص الفترة** لتعرض الرأس مطابقاً للجدول.
-- `app.map_coverage_rollup` تقبل يوماً واحداً فقط، فلا تصلح لفترة.
--
-- المبدأ الحاكم لهذا الملف: **مصدر واحد للحقيقة**.
--   `app.map_coverage_rollup_range` تُبنى من نفس دالة الصفوف
--   (`app.map_coverage_by_place_range`) ولا تعيد حساب أي شيء بنفسها.
--   ⇒ الرأس والجدول لا يفترقان بنيوياً، لا بالاتفاق.
--
-- ولا حذف: الدوال القديمة تبقى كما هي (لا نكسر نداءً قائماً).
-- ═══════════════════════════════════════════════════════════════════════════

-- ───────────────────────────────────────────────────────────────────────────
-- ① app.map_coverage_rollup_range — صف واحد يلخّص الفترة كلها
-- ───────────────────────────────────────────────────────────────────────────
create or replace function app.map_coverage_rollup_range(
  p_zone uuid, p_from date, p_to date,
  p_kind text default null,
  p_street_kind text default 'any'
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
    select * from app.map_coverage_by_place_range(p_zone, p_from, p_to, p_kind, p_street_kind)
  ), bounds as (
    -- نفس حدود دالة الصفوف حرفياً — ليلة بغداد لا ليلة UTC
    select (p_from::timestamp at time zone 'Asia/Baghdad') as day_start,
           ((p_to + 1)::timestamp at time zone 'Asia/Baghdad') as day_end
  ), v as (
    /*
     * الزيارات مقيَّدة بالأماكن المعروضة فعلاً. بعد إصلاح الواجهة قد تكون
     * p_kind = 'alley'؛ بلا هذا القيد يعرض الرأس زيارات الشوارع فوق جدول
     * أزقة — وهو نوع العطل الذي جاء هذا الملف لإغلاقه.
     */
    select mv.* from public.map_visits mv, bounds b
     where mv.zone_id = p_zone
       and mv.entered_at >= b.day_start and mv.entered_at < b.day_end
       and exists (
         select 1 from p
          where p.place_kind = mv.place_kind and p.place_id = mv.place_id
       )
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

comment on function app.map_coverage_rollup_range(uuid, date, date, text, text) is
  'ملخّص التغطية على فترة — مشتق من app.map_coverage_by_place_range نفسها. '
  '«لم تُزر» هنا تعني: لا زيارة واحدة طوال الفترة، لا في يوم واحد منها.';

-- ───────────────────────────────────────────────────────────────────────────
-- ② الغلاف العام — نفس بصمة by_place_range + نفس حارس القراءة
-- ───────────────────────────────────────────────────────────────────────────
create or replace function public.map_coverage_rollup_range(
  p_zone uuid, p_from date, p_to date,
  p_kind text default null,
  p_street_kind text default 'any'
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
  return query select * from app.map_coverage_rollup_range(
    p_zone, p_from, p_to, p_kind, p_street_kind
  );
end $$;

revoke all on function public.map_coverage_rollup_range(uuid, date, date, text, text) from public, anon;
grant execute on function public.map_coverage_rollup_range(uuid, date, date, text, text) to authenticated;

-- ───────────────────────────────────────────────────────────────────────────
-- ③ حارس الاتساق — الرأس = الجدول، للفترة واليوم معاً
-- ───────────────────────────────────────────────────────────────────────────
-- لا يشترط وجود بيانات: القاعدة الفارغة حالة مشروعة، والفحص يمرّ حينها
-- بمقارنة صفر بصفر (وهذا صحيح، لا صفراً كاذباً).
do $check$
declare
  z record;
  r_day record;
  r_rng record;
  d_day record;
  d_rng record;
begin
  /*
   * `mz.`/`mv.` صريحة: بلاها يلتبس `id` بين الجدولين (خطأ 42702) —
   * وقع فعلاً عند اختبار هذا الحارس على الإنتاج.
   */
  for z in select mz.id, coalesce(min(mv.placeday), app.map_baghdad_day(now())) as d
             from public.map_zones mz
             left join public.map_visits mv on mv.zone_id = mz.id
            group by mz.id limit 5
  loop
    -- اليوم: rollup اليوم مقابل صفوف by_place — القاعدة القائمة
    select * into r_day from app.map_coverage_rollup(z.id, z.d, null, 'any');
    select count(*)::int as total,
           count(*) filter (where visited)::int as visited,
           count(*) filter (where not visited)::int as not_visited
      into d_day
      from app.map_coverage_by_place(z.id, z.d, null, 'any');

    if r_day.places_total is distinct from d_day.total then
      raise exception 'rollup/يوم: العدد الكلي لا يطابق (% مقابل %) في الزون %',
        r_day.places_total, d_day.total, z.id;
    end if;
    if r_day.places_visited is distinct from d_day.visited then
      raise exception 'rollup/يوم: «مزار» لا يطابق (% مقابل %) في الزون %',
        r_day.places_visited, d_day.visited, z.id;
    end if;

    -- الفترة: نفس المقارنة على دالة الفترة الجديدة
    select * into r_rng from app.map_coverage_rollup_range(
      z.id, z.d - 6, z.d, null, 'any'
    );
    select count(*)::int as total,
           count(*) filter (where visited)::int as visited,
           count(*) filter (where not visited)::int as not_visited
      into d_rng
      from app.map_coverage_by_place_range(z.id, z.d - 6, z.d, null, 'any');

    if r_rng.places_total is distinct from d_rng.total then
      raise exception 'rollup_range: العدد الكلي لا يطابق (% مقابل %) في الزون %',
        r_rng.places_total, d_rng.total, z.id;
    end if;
    if r_rng.places_visited is distinct from d_rng.visited then
      raise exception 'rollup_range: «مزار» لا يطابق (% مقابل %) في الزون %',
        r_rng.places_visited, d_rng.visited, z.id;
    end if;
    if r_rng.places_not_entered is distinct from d_rng.not_visited then
      raise exception 'rollup_range: «لم تُزر» لا يطابق (% مقابل %) في الزون %',
        r_rng.places_not_entered, d_rng.not_visited, z.id;
    end if;

    /*
     * الحارس الجوهري لبلاغ المستخدم: كل من زِير **ولو يوماً واحداً** خلال
     * الفترة يجب أن يخرج من «لم تُزر». يُختبر باستعلام مستقل تماماً عن
     * الدالتين، كي لا يُثبت الحارس نفسه بنفسه.
     */
    if exists (
      select 1
        from app.map_coverage_by_place_range(z.id, z.d - 6, z.d, null, 'any') cv
       where not cv.visited
         and exists (
           select 1 from public.map_visits mv2
            where mv2.zone_id = z.id
              and mv2.place_kind = cv.place_kind
              and mv2.place_id = cv.place_id
              and app.map_baghdad_day(mv2.entered_at) between (z.d - 6) and z.d
         )
       limit 1
    ) then
      raise exception 'عطل: مكان زِير خلال الفترة لكنه ظهر «لم تُزر» في الزون %', z.id;
    end if;
  end loop;
end $check$;
