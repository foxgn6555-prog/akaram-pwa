-- ═══════════════════════════════════════════════════════════════════════════
-- 20261211000100 — إيقاف الأماكن التي لا نخدمها (out of scope)
-- ═══════════════════════════════════════════════════════════════════════════
-- الطلب (صاحب المشروع، ٢٠٢٦-١١-٢٤):
--   «هناك بعض الأزقة تحسب علينا أنها غير مزارة وهي غير تابعة لنا، لن نزورها.
--    أريد زر إيقاف صريح: عند الإيقاف يختفي ولا يظهر في تغطية الأزقة ولا
--    يؤثر على البيانات، ويمكن تفعيله مرة أخرى.»
--
-- ── لماذا عمود جديد ولا `status = 'archived'`؟ ─────────────────────────────
-- `status` يجيب على سؤال «ما مدى موثوقية بيانات هذا الصف؟» (draft/verified/
-- archived = مسودة/مُتحقَّق/خطأ يُستبعد). أما سؤال المستخدم فمختلف تماماً:
-- «هل هذا المكان داخل نطاق خدمتنا؟» — قد يكون الصف مُتحقَّقاً ودقيقاً ومع ذلك
-- خارج نطاقنا (شارع حكومي، زقاق داخل ملكية خاصة).
--
-- لو استخدمنا `archived` لخلطنا المعنيين، لسببين عمليين:
--   ① تقرير رسمي يجب أن يفرّق بين «لم نزره» و«قررنا ألا نزوره».
--   ② الاستيراد والأرشفة يتعاملان مع `status`؛ خلط النطاق به يعني أن أي
--      إصلاح مستقبلي للأرشفة قد يفتح أزقة موقوفة بلا قصد.
--
-- ⇒ عمود مستقل: `out_of_scope`. ولا يُحذف أي صف، ويُرجع بزر واحد.
--
-- ── ما يتغيّر ───────────────────────────────────────────────────────────────
-- • دالتا التغطية (اليوم/الفترة) تُسقطان أماكن `out_of_scope`.
-- • محرّك الزيارات يتخطاها: لا زيارة جديدة تُنشأ لها.
-- • الزيارات **القديمة** تبقى (لا حذف — مبدأ المستخدم). تظهر في سجل الزيارات
--   لكنها لا تدخل حساب التغطية لأن المكان غير معروض أصلاً.
-- • الخريطة تعرضها باهتة مع شارة، كي يراها المشرف ويتمكّن من إرجاعها.
-- ═══════════════════════════════════════════════════════════════════════════

-- ───────────────────────────────────────────────────────────────────────────
-- ① العمود — إضافة فقط، بلا مساس بأي صف قائم
-- ───────────────────────────────────────────────────────────────────────────
alter table public.map_streets
  add column if not exists out_of_scope boolean not null default false,
  add column if not exists out_of_scope_reason text,
  add column if not exists out_of_scope_at timestamptz,
  add column if not exists out_of_scope_by uuid references auth.users(id) on delete set null;

alter table public.map_alleys
  add column if not exists out_of_scope boolean not null default false,
  add column if not exists out_of_scope_reason text,
  add column if not exists out_of_scope_at timestamptz,
  add column if not exists out_of_scope_by uuid references auth.users(id) on delete set null;

comment on column public.map_alleys.out_of_scope is
  'خارج نطاق الخدمة: لا يُحتسب في التغطية ولا تُنشأ له زيارات. مستقل عن status '
  '(status = جودة البيانات، out_of_scope = قرار التشغيل).';
comment on column public.map_alleys.out_of_scope_reason is
  'سبب الإيقاف الحر — يظهر في التقرير كي لا يبقى القرار بلا تبرير.';
comment on column public.map_streets.out_of_scope is
  'خارج نطاق الخدمة — نفس دلالة map_alleys.out_of_scope.';

-- فهرس جزئي: الاستعلامات تطلب «غير الموقوفة» دائماً، وهو الأغلب
create index if not exists map_alleys_out_of_scope_idx
  on public.map_alleys(zone_id) where out_of_scope;
create index if not exists map_streets_out_of_scope_idx
  on public.map_streets(zone_id) where out_of_scope;

-- ───────────────────────────────────────────────────────────────────────────
-- ② إصلاح الفهرس الفريد — التعليق كان يعد بما لا يفعله
-- ───────────────────────────────────────────────────────────────────────────
-- التعليق الأصلي في 20261124000400 يقول: «`status <> archived` يُبقي
-- المؤرشف خارج القيد» — لكن تعريف الفهرس كان `where osm_way_id is not null`
-- بلا ذكر للحالة. فلو أوقفنا صفاً ثم أعاد الاستيراد إنشاء صف بنفس
-- (zone, osm_way_id, piece) لاصطدم بالقيد.
--
-- نُصلح الشرط ليستثني الموقوف والمؤرشف فعلاً — بلا حذف أي صف.
drop index if exists public.map_alleys_zone_osm_piece_uk;
create unique index map_alleys_zone_osm_piece_uk
  on public.map_alleys(zone_id, osm_way_id, piece_index)
  where osm_way_id is not null and status <> 'archived' and not out_of_scope;

drop index if exists public.map_streets_zone_osm_piece_uk;
create unique index map_streets_zone_osm_piece_uk
  on public.map_streets(zone_id, osm_way_id, piece_index)
  where osm_way_id is not null and status <> 'archived' and not out_of_scope;

comment on index public.map_alleys_zone_osm_piece_uk is
  'تفرّد القطعة داخل الزون. الموقوف والمؤرشف خارج القيد: قرار تشغيلي لا يجوز '
  'أن يمنع استيراداً لاحقاً من إنشاء صف جديد.';

-- ───────────────────────────────────────────────────────────────────────────
-- ③ دالتا التغطية — تُسقطان الموقوف
-- ───────────────────────────────────────────────────────────────────────────
-- لا ننسخ منطقاً: نُعيد تعريف الدالتين بنفس بنيتهما تماماً، والفرق الوحيد
-- هو شرط `not ... out_of_scope` في CTE الأماكن. أي تعديل آخر = انحراف صامت.

create or replace function app.map_coverage_by_place(
  p_zone uuid,
  p_day  date,
  p_kind text default null,
  p_street_kind text default 'any'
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
       and not s.out_of_scope
    union all
    select 'alley'::text, a.id, a.code, a.name,
           m.code, a.width_m, a.length_m,
           null::text
      from public.map_alleys a
      left join public.map_mahallas m on m.id = a.mahalla_id
     where a.zone_id = p_zone and a.status <> 'archived'
       and not a.out_of_scope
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
    and app.map_street_kind_match(p.skind, p_street_kind)
  order by p.kind, p.code
$$;

comment on function app.map_coverage_by_place(uuid, date, text, text) is
  'كل مكان داخل نطاق الخدمة مع حالته في يوم بغداد. الأماكن الموقوفة '
  '(out_of_scope) لا تظهر إطلاقاً — لا مزارة ولا غير مزارة.';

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
       and not s.out_of_scope
    union all
    select 'alley'::text, a.id, a.code, a.name,
           m.code, a.width_m, a.length_m, null::text
      from public.map_alleys a
      left join public.map_mahallas m on m.id = a.mahalla_id
     where a.zone_id = p_zone and a.status <> 'archived'
       and not a.out_of_scope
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
  'تغطية الأماكن inside-scope على فترة شاملة الطرفين — يوم بغداد. '
  'الأماكن الموقوفة مستبعدة تماماً من الحساب.';

-- ───────────────────────────────────────────────────────────────────────────
-- ④ منع إنشاء زيارات جديدة للموقوف — بلا مساس بمحرّك الزيارات
-- ───────────────────────────────────────────────────────────────────────────
-- قيد صريح من صاحب المشروع: «لا العبث بمحرك الزيارات». لذلك لا نُعيد تعريف
-- `map_build_visits` (‏٤٠٠+ سطر، ونسخه = خطر انحراف صامت)؛ نضع مُشغِّلاً على
-- جدول الزيارات. المُشغِّل يعمل مع أي نسخة من المحرّك الآن أو لاحقاً.
--
-- الزيارات **القديمة** لا تُحذف (مبدأ «لا حذف»). تبقى كسجل تاريخي، ولا تدخل
-- حساب التغطية لأن المكان نفسه غير معروض هناك.
create or replace function app.map_visit_reject_out_of_scope()
returns trigger language plpgsql security definer set search_path = public, app as $$
declare
  v_scope boolean;
begin
  if new.place_kind = 'alley' then
    select out_of_scope into v_scope from public.map_alleys where id = new.place_id;
  elsif new.place_kind = 'street' then
    select out_of_scope into v_scope from public.map_streets where id = new.place_id;
  end if;

  -- المكان محذوف أصلاً ⇒ لا قرار إيقاف ⇒ نمرّر (سلوك المحرّك كما هو)
  if coalesce(v_scope, false) then
    return null;   -- تجاهُل صامت للسطر: لا زيارة تُنشأ
  end if;
  return new;
end $$;

comment on function app.map_visit_reject_out_of_scope() is
  'يمنع إنشاء زيارة لمكان موقوف (out_of_scope). تصفية قبل الإدراج مثل '
  'street_covered: الزيارة لا تُنشأ أصلاً، فلا تظهر «مؤكدة» في أي تقرير.';

drop trigger if exists map_visits_reject_out_of_scope on public.map_visits;
create trigger map_visits_reject_out_of_scope
  before insert on public.map_visits
  for each row execute function app.map_visit_reject_out_of_scope();

-- ───────────────────────────────────────────────────────────────────────────
-- ⑤ قراءة الأماكن الموقوفة — كي يراها المشرف ويُعيد تفعيلها
-- ───────────────────────────────────────────────────────────────────────────
-- بلا هذه الدالة يصبح الإيقاف بلا رجعة من الواجهة: المكان يختفي من كل
-- استعلام، فلا يجد المشرف ما يضغط عليه لإرجاعه.
create or replace function app.map_out_of_scope_places(p_zone uuid)
returns table (
  place_kind text, place_id uuid, place_code text, place_name text,
  out_of_scope_reason text, out_of_scope_at timestamptz, who text
)
language sql stable set search_path = public, app as $$
  -- الاسم من employees ثم البريد: نفس نمط بقية المنصة (لا جدول profiles)
  select 'street'::text, s.id, s.code, s.name,
         s.out_of_scope_reason, s.out_of_scope_at,
         coalesce(nullif(e.full_name, ''), u.email::text)
    from public.map_streets s
    left join auth.users u on u.id = s.out_of_scope_by
    left join public.employees e on e.user_id = s.out_of_scope_by
   where s.zone_id = p_zone and s.out_of_scope
  union all
  select 'alley'::text, a.id, a.code, a.name,
         a.out_of_scope_reason, a.out_of_scope_at,
         coalesce(nullif(e.full_name, ''), u.email::text)
    from public.map_alleys a
    left join auth.users u on u.id = a.out_of_scope_by
    left join public.employees e on e.user_id = a.out_of_scope_by
   where a.zone_id = p_zone and a.out_of_scope
  order by 1, 3
$$;

comment on function app.map_out_of_scope_places(uuid) is
  'الأماكن الموقوفة في زون — مصدر شاشة «الموقوفة» التي يُرجَع منها المكان.';

create or replace function public.map_out_of_scope_places(p_zone uuid)
returns table (
  place_kind text, place_id uuid, place_code text, place_name text,
  out_of_scope_reason text, out_of_scope_at timestamptz, who text
)
language plpgsql stable security definer set search_path = public, app as $$
begin
  perform public.map_require_reader();
  return query select * from app.map_out_of_scope_places(p_zone);
end $$;

revoke all on function public.map_out_of_scope_places(uuid) from public, anon;
grant execute on function public.map_out_of_scope_places(uuid) to authenticated;

-- ───────────────────────────────────────────────────────────────────────────
-- ⑥ فعل الإيقاف والإرجاع — دالة واحدة لكل اتجاه
-- ───────────────────────────────────────────────────────────────────────────
-- `security definer` + فحص الدور داخل الدالة: لا نعتمد على RLS وحدها، كي
-- لا يستطيع من يملك قراءة الخريطة فقط أن يُوقف أماكن.
create or replace function public.map_set_place_scope(
  p_kind   text,          -- 'street' | 'alley'
  p_id     uuid,
  p_stop   boolean,       -- true = إيقاف، false = إرجاع
  p_reason text default null
) returns void
language plpgsql security definer set search_path = public, app as $$
begin
  if not app.has_role(array['ops_room','it_admin','super_admin']) then
    raise exception 'لا تملك صلاحية تعديل نطاق الأماكن' using errcode = '42501';
  end if;
  if p_kind not in ('street','alley') then
    raise exception 'نوع مكان غير معروف: %', p_kind using errcode = '22023';
  end if;

  if p_kind = 'alley' then
    update public.map_alleys
       set out_of_scope = p_stop,
           out_of_scope_reason = case when p_stop then nullif(btrim(p_reason), '') else null end,
           out_of_scope_at = case when p_stop then now() else null end,
           out_of_scope_by = case when p_stop then auth.uid() else null end,
           updated_at = now()
     where id = p_id;
  else
    update public.map_streets
       set out_of_scope = p_stop,
           out_of_scope_reason = case when p_stop then nullif(btrim(p_reason), '') else null end,
           out_of_scope_at = case when p_stop then now() else null end,
           out_of_scope_by = case when p_stop then auth.uid() else null end,
           updated_at = now()
     where id = p_id;
  end if;

  if not found then
    raise exception 'المكان غير موجود' using errcode = 'P0002';
  end if;
end $$;

comment on function public.map_set_place_scope(text, uuid, boolean, text) is
  'إيقاف/إرجاع مكان من نطاق الخدمة. لا يحذف شيئاً، ويُبقي الزيارات القديمة.';

revoke all on function public.map_set_place_scope(text, uuid, boolean, text) from public, anon;
grant execute on function public.map_set_place_scope(text, uuid, boolean, text) to authenticated;

-- ───────────────────────────────────────────────────────────────────────────
-- ⑦ حارس الاتساق — إيقاف فعلي ثم إرجاع، بلا أثر متبقٍّ
-- ───────────────────────────────────────────────────────────────────────────
-- اختبار على البيانات الحقيقية: نوقف زقاقاً، نتحقق أنه خرج بالضبط صفاً واحداً،
-- نتحقق أن الإرجاع يعيده، ثم نُبقي الحالة الأصلية. أي إيقاف يُلغى في النهاية.
--
-- الشرط `limit 1` يُبقي الحارس رخيصاً على القاعدة الكبيرة. والقاعدة الفارغة
-- حالة مشروعة (درس CI): يمرّ بصفر مقارنة.
do $check$
declare
  v_zone uuid;
  v_alley uuid;
  v_before int;
  v_stop int;
  v_restore int;
begin
  select a.zone_id, a.id into v_zone, v_alley
    from public.map_alleys a
   where not a.out_of_scope and a.status <> 'archived'
   limit 1;

  if v_alley is null then
    return;
  end if;

  select count(*)::int into v_before
    from app.map_coverage_by_place(v_zone, app.map_baghdad_day(now()), 'alley', 'any');

  update public.map_alleys set out_of_scope = true where id = v_alley;

  select count(*)::int into v_stop
    from app.map_coverage_by_place(v_zone, app.map_baghdad_day(now()), 'alley', 'any');

  if v_stop <> v_before - 1 then
    raise exception 'عطل: الإيقاف لم يُسقط صفاً واحداً بالضبط (% ← %)', v_before, v_stop;
  end if;

  if exists (
    select 1 from app.map_coverage_by_place(v_zone, app.map_baghdad_day(now()), 'alley', 'any')
     where place_id = v_alley
  ) then
    raise exception 'عطل: المكان الموقوف ما زال يظهر في التغطية';
  end if;

  update public.map_alleys set out_of_scope = false where id = v_alley;

  select count(*)::int into v_restore
    from app.map_coverage_by_place(v_zone, app.map_baghdad_day(now()), 'alley', 'any');

  if v_restore <> v_before then
    raise exception 'عطل: الإرجاع لم يُعِد الصف (% ← %)', v_stop, v_restore;
  end if;
end $check$;
