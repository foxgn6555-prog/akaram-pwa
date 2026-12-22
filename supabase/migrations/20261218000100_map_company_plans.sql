-- 20261218000100 — خطط الشركة: قوالب بإصدارات ثابتة، تفعيل، ونتائج يومية دائمة
--
-- هذه إضافة مستقلة تماماً عن محرك الزيارات:
--   · لا تعديل ولا حذف ولا إعادة بناء لـ public.map_visits.
--   · كل تفعيل يشير إلى إصدار غير قابل للتبديل، وكل نتيجة يومية تحفظ لقطة
--     مستقلة للعناصر والمقاييس وهويّة الإسناد؛ لا تعتمد تقاريرها على بقاء الزيارات.
--   · اليوم غير المكتمل يُسجَّل «غير مكتمل» وعناصره «غير معلوم»، لا «غير منفّذ».
--   · الجدولة تحفظ نتيجة أمس بعد اكتمال اليوم بغداديّاً، وتعيد فحص الأيام غير
--     المكتملة خلال أسبوع. `gps_visit_builds` وشهادة خط الزيارات هما المرجع؛
--     لا نغيّر سياسة الاحتفاظ ولا محرك البناء.
--
-- التراجع: لا يوصى بحذف جداول النتائج بعد بدء الاستخدام؛ يلزم تصدير سجل الخطط أولاً.

begin;

-- ─────────────────────────────────────────────────────────────────────────────
-- ① القوالب والإصدارات: كل تعديل ينشئ إصداراً جديداً، ولا يغيّر المفعّلات
-- ─────────────────────────────────────────────────────────────────────────────
create table public.map_plan_templates (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (length(trim(name)) between 2 and 120),
  description     text,
  current_version integer not null default 0 check (current_version >= 0),
  archived_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references auth.users(id) on delete set null,
  updated_by      uuid references auth.users(id) on delete set null
);
create index map_plan_templates_active_idx
  on public.map_plan_templates (updated_at desc) where archived_at is null;

create table public.map_plan_template_versions (
  id                    uuid primary key default gen_random_uuid(),
  template_id           uuid not null references public.map_plan_templates(id) on delete restrict,
  version_no            integer not null check (version_no > 0),
  template_name_snapshot text not null,
  description_snapshot  text,
  items                 jsonb not null
    check (case when jsonb_typeof(items) = 'array' then jsonb_array_length(items) > 0 else false end),
  item_count            integer not null check (item_count > 0 and item_count <= 5000),
  created_at            timestamptz not null default now(),
  created_by            uuid references auth.users(id) on delete set null,
  unique (template_id, version_no)
);
create index map_plan_template_versions_template_idx
  on public.map_plan_template_versions (template_id, version_no desc);

comment on table public.map_plan_templates is
  'قالب منطقي لخطط الشركة. بياناته الحالية تشير إلى أحدث إصدار فقط؛ الإصدارات القديمة محفوظة.';
comment on table public.map_plan_template_versions is
  'لقطة immutable لعناصر الخطة وأسمائها وحدودها لحظة الحفظ؛ التفعيل لا يتأثر بالتعديلات اللاحقة.';
comment on column public.map_plan_template_versions.items is
  'JSONB canonical: zone/place IDs + الأكواد والأسماء والمحلة ونوع الشارع؛ لا FK إلى هندسة الخريطة عمداً.';

-- ─────────────────────────────────────────────────────────────────────────────
-- ② التفعيلات ولقطات الإسناد
-- ─────────────────────────────────────────────────────────────────────────────
create table public.map_plan_assignments (
  id                       uuid primary key default gen_random_uuid(),
  version_id               uuid not null references public.map_plan_template_versions(id) on delete restrict,
  starts_on                date not null,
  ends_on                  date not null,
  assignee_type            text not null check (assignee_type in ('vehicle','employee_driver','external_driver')),
  vehicle_id               uuid,
  driver_employee_id       uuid,
  driver_external_id       uuid,
  assignee_name_snapshot   text not null,
  assignee_number_snapshot text,
  vehicle_name_snapshot    text,
  vehicle_db_snapshot      text,
  status                   text not null default 'active' check (status in ('active','cancelled')),
  cancelled_on             date,
  cancelled_at             timestamptz,
  cancelled_by             uuid references auth.users(id) on delete set null,
  cancel_reason            text,
  created_at               timestamptz not null default now(),
  created_by               uuid references auth.users(id) on delete set null,
  check (ends_on >= starts_on),
  check ((ends_on - starts_on) <= 365),
  check (
    (assignee_type = 'vehicle' and vehicle_id is not null and driver_employee_id is null and driver_external_id is null)
    or (assignee_type = 'employee_driver' and vehicle_id is null and driver_employee_id is not null and driver_external_id is null)
    or (assignee_type = 'external_driver' and vehicle_id is null and driver_employee_id is null and driver_external_id is not null)
  ),
  check ((status = 'active' and cancelled_on is null and cancelled_at is null)
      or (status = 'cancelled' and cancelled_on is not null and cancelled_at is not null))
);
create index map_plan_assignments_period_idx
  on public.map_plan_assignments (starts_on, ends_on, status);
create index map_plan_assignments_vehicle_idx
  on public.map_plan_assignments (vehicle_id, starts_on, ends_on) where vehicle_id is not null;
create index map_plan_assignments_employee_idx
  on public.map_plan_assignments (driver_employee_id, starts_on, ends_on) where driver_employee_id is not null;
create index map_plan_assignments_external_idx
  on public.map_plan_assignments (driver_external_id, starts_on, ends_on) where driver_external_id is not null;

comment on table public.map_plan_assignments is
  'تفعيل نسخة خطة على آلية أو سائق ضمن نطاق تاريخي شامل للطرفين؛ الهوية والأرقام تُحفظ كلقطة.';

-- ─────────────────────────────────────────────────────────────────────────────
-- ③ نتيجة يوم + سجل تفصيلي لكل عنصر مخطط (لا FK إلى map_visits)
-- ─────────────────────────────────────────────────────────────────────────────
create table public.map_plan_daily_results (
  id                          uuid primary key default gen_random_uuid(),
  assignment_id               uuid not null references public.map_plan_assignments(id) on delete restrict,
  version_id                  uuid not null references public.map_plan_template_versions(id) on delete restrict,
  target_day                  date not null,
  state                       text not null check (state in ('complete','incomplete')),
  incomplete_reason           text,
  planned_items               integer not null check (planned_items >= 0),
  confirmed_items              integer check (confirmed_items is null or confirmed_items >= 0),
  uncertain_items              integer check (uncertain_items is null or uncertain_items >= 0),
  missed_items                 integer check (missed_items is null or missed_items >= 0),
  visited_items                integer check (visited_items is null or visited_items >= 0),
  compliance_pct               numeric(5,1) check (compliance_pct is null or compliance_pct between 0 and 100),
  any_visit_pct                numeric(5,1) check (any_visit_pct is null or any_visit_pct between 0 and 100),
  build_evidence               jsonb not null default '{}'::jsonb,
  assignee_type_snapshot       text not null,
  assignee_id_snapshot         uuid,
  assignee_name_snapshot       text not null,
  assignee_number_snapshot     text,
  vehicle_id_snapshot          uuid,
  vehicle_name_snapshot        text,
  vehicle_db_snapshot          text,
  driver_names_snapshot        jsonb not null default '[]'::jsonb,
  evaluated_at                 timestamptz not null default now(),
  evaluated_by                 uuid references auth.users(id) on delete set null,
  created_at                   timestamptz not null default now(),
  unique (assignment_id, target_day),
  check (case when jsonb_typeof(build_evidence) = 'object' then true else false end),
  check (case when jsonb_typeof(driver_names_snapshot) = 'array' then true else false end)
);
create index map_plan_daily_results_day_idx
  on public.map_plan_daily_results (target_day desc, assignment_id);

create table public.map_plan_daily_items (
  id                     uuid primary key default gen_random_uuid(),
  daily_result_id        uuid not null references public.map_plan_daily_results(id) on delete cascade,
  item_order             integer not null check (item_order > 0),
  zone_id_snapshot       uuid not null,
  zone_code_snapshot     text not null,
  zone_name_snapshot     text not null,
  place_kind             text not null check (place_kind in ('street','alley')),
  place_id_snapshot      uuid not null,
  place_code_snapshot    text not null,
  place_name_snapshot    text,
  mahalla_id_snapshot    uuid,
  mahalla_code_snapshot  text,
  street_kind_snapshot   text,
  outcome                text not null check (outcome in ('confirmed','uncertain','not_visited','unknown')),
  visits_count           integer check (visits_count is null or visits_count >= 0),
  confirmed_visits       integer check (confirmed_visits is null or confirmed_visits >= 0),
  uncertain_visits       integer check (uncertain_visits is null or uncertain_visits >= 0),
  vehicles_count         integer check (vehicles_count is null or vehicles_count >= 0),
  first_visit_at         timestamptz,
  last_visit_at          timestamptz,
  dwell_seconds          integer check (dwell_seconds is null or dwell_seconds >= 0),
  exception_reason       text check (exception_reason is null or length(trim(exception_reason)) between 3 and 500),
  exception_at           timestamptz,
  exception_by           uuid references auth.users(id) on delete set null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  unique (daily_result_id, item_order),
  check (last_visit_at is null or first_visit_at is null or last_visit_at >= first_visit_at)
);
create index map_plan_daily_items_result_idx
  on public.map_plan_daily_items (daily_result_id, item_order);
create index map_plan_daily_items_place_idx
  on public.map_plan_daily_items (place_kind, place_id_snapshot, daily_result_id);

comment on table public.map_plan_daily_results is
  'سجل يومي دائم لالتزام الخطة. القياسات NULL إذا لم تكتمل بيانات GPS؛ لا يعتمد على بقاء map_visits.';
comment on table public.map_plan_daily_items is
  'لقطة منفذة/غير منفذة/غير مؤكدة لكل مكان مخطط، مع الزيارات والاستثناء الموثق وهويات المكان وقت التقييم.';

-- ─────────────────────────────────────────────────────────────────────────────
-- ④ الصلاحيات على الجداول: قراءة عبر أدوار الخريطة، والكتابة عبر RPC فقط
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.map_plan_templates enable row level security;
alter table public.map_plan_template_versions enable row level security;
alter table public.map_plan_assignments enable row level security;
alter table public.map_plan_daily_results enable row level security;
alter table public.map_plan_daily_items enable row level security;

create policy map_plan_templates_read on public.map_plan_templates for select to authenticated
  using (coalesce(app.has_role(array['ops_room','it_admin','super_admin','sector_manager','deputy','executive']), false));
create policy map_plan_template_versions_read on public.map_plan_template_versions for select to authenticated
  using (coalesce(app.has_role(array['ops_room','it_admin','super_admin','sector_manager','deputy','executive']), false));
create policy map_plan_assignments_read on public.map_plan_assignments for select to authenticated
  using (coalesce(app.has_role(array['ops_room','it_admin','super_admin','sector_manager','deputy','executive']), false));
create policy map_plan_daily_results_read on public.map_plan_daily_results for select to authenticated
  using (coalesce(app.has_role(array['ops_room','it_admin','super_admin','sector_manager','deputy','executive']), false));
create policy map_plan_daily_items_read on public.map_plan_daily_items for select to authenticated
  using (coalesce(app.has_role(array['ops_room','it_admin','super_admin','sector_manager','deputy','executive']), false));

revoke all on public.map_plan_templates, public.map_plan_template_versions,
  public.map_plan_assignments, public.map_plan_daily_results, public.map_plan_daily_items from anon;
grant select on public.map_plan_templates, public.map_plan_template_versions,
  public.map_plan_assignments, public.map_plan_daily_results, public.map_plan_daily_items to authenticated;
revoke insert, update, delete, truncate, references, trigger on public.map_plan_templates,
  public.map_plan_template_versions, public.map_plan_assignments,
  public.map_plan_daily_results, public.map_plan_daily_items from authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- ⑤ حفظ إصدار قالب: يبني اللقطة من الجداول المرجعية، لا يثق بأسماء المتصفح
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function app.map_plan_save_version(
  p_template_id uuid,
  p_name text,
  p_description text,
  p_items jsonb,
  p_create boolean
) returns table(template_id uuid, version_id uuid, version_no integer)
language plpgsql security definer set search_path = public, app as $$
declare
  v_actor uuid := auth.uid();
  v_template public.map_plan_templates%rowtype;
  v_version integer;
  v_input_count integer;
  v_resolved_count integer;
  v_duplicate_count integer;
  v_items jsonb;
  v_version_id uuid;
begin
  perform public.map_require_editor();
  if v_actor is null then raise exception 'MAP_PLAN_AUTH_REQUIRED'; end if;
  if length(trim(coalesce(p_name,''))) not between 2 and 120 then
    raise exception 'MAP_PLAN_NAME_INVALID';
  end if;
  if p_items is null or jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'MAP_PLAN_ITEMS_INVALID';
  end if;
  v_input_count := jsonb_array_length(p_items);
  if v_input_count < 1 or v_input_count > 5000 then raise exception 'MAP_PLAN_ITEMS_LIMIT'; end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) as x(item)
     where jsonb_typeof(x.item) is distinct from 'object'
        or coalesce(x.item->>'place_kind','') not in ('street','alley')
        or nullif(x.item->>'zone_id','') is null
        or nullif(x.item->>'place_id','') is null
  ) then raise exception 'MAP_PLAN_ITEMS_INVALID'; end if;

  select count(*) into v_duplicate_count from (
    select x.item->>'zone_id', x.item->>'place_kind', x.item->>'place_id'
      from jsonb_array_elements(p_items) as x(item)
     group by x.item->>'zone_id', x.item->>'place_kind', x.item->>'place_id'
    having count(*) > 1
  ) d;
  if v_duplicate_count > 0 then raise exception 'MAP_PLAN_ITEMS_DUPLICATE'; end if;

  with input_items as (
    select ord::integer as item_order,
           (item->>'zone_id')::uuid as zone_id,
           item->>'place_kind' as place_kind,
           (item->>'place_id')::uuid as place_id
      from jsonb_array_elements(p_items) with ordinality as x(item, ord)
  ), resolved as (
    select i.item_order, z.id as zone_id, z.code as zone_code, z.name as zone_name,
           'street'::text as place_kind, s.id as place_id, s.code as place_code,
           s.name as place_name, null::uuid as mahalla_id, null::text as mahalla_code,
           s.kind as street_kind
      from input_items i
      join public.map_streets s on s.id = i.place_id and s.zone_id = i.zone_id
      join public.map_zones z on z.id = s.zone_id
     where i.place_kind = 'street' and s.status <> 'archived' and not s.out_of_scope
    union all
    select i.item_order, z.id, z.code, z.name,
           'alley'::text, a.id, a.code, a.name, m.id, m.code, null::text
      from input_items i
      join public.map_alleys a on a.id = i.place_id and a.zone_id = i.zone_id
      join public.map_zones z on z.id = a.zone_id
      left join public.map_mahallas m on m.id = a.mahalla_id
     where i.place_kind = 'alley' and a.status <> 'archived' and not a.out_of_scope
  )
  select count(*)::integer,
         coalesce(jsonb_agg(jsonb_build_object(
           'zone_id', r.zone_id, 'zone_code', r.zone_code, 'zone_name', r.zone_name,
           'place_kind', r.place_kind, 'place_id', r.place_id,
           'place_code', r.place_code, 'place_name', r.place_name,
           'mahalla_id', r.mahalla_id, 'mahalla_code', r.mahalla_code,
           'street_kind', r.street_kind
         ) order by r.item_order), '[]'::jsonb)
    into v_resolved_count, v_items
    from resolved r;
  if v_resolved_count <> v_input_count then
    raise exception 'MAP_PLAN_PLACE_NOT_AVAILABLE: مكان غير موجود أو مؤرشف أو خارج نطاق الخدمة';
  end if;

  if p_create then
    if p_template_id is not null then raise exception 'MAP_PLAN_TEMPLATE_ID_INVALID'; end if;
    insert into public.map_plan_templates(name, description, current_version, created_by, updated_by)
    values (trim(p_name), nullif(trim(coalesce(p_description,'')),''), 0, v_actor, v_actor)
    returning * into v_template;
    v_version := 1;
  else
    if p_template_id is null then raise exception 'MAP_PLAN_TEMPLATE_REQUIRED'; end if;
    select * into v_template from public.map_plan_templates t
     where t.id = p_template_id and t.archived_at is null for update;
    if not found then raise exception 'MAP_PLAN_TEMPLATE_NOT_FOUND'; end if;
    v_version := v_template.current_version + 1;
    update public.map_plan_templates
       set name = trim(p_name), description = nullif(trim(coalesce(p_description,'')),''),
           current_version = v_version, updated_at = clock_timestamp(), updated_by = v_actor
     where id = p_template_id returning * into v_template;
  end if;

  insert into public.map_plan_template_versions(
    template_id, version_no, template_name_snapshot, description_snapshot,
    items, item_count, created_by
  ) values (
    v_template.id, v_version, v_template.name, v_template.description,
    v_items, v_resolved_count, v_actor
  ) returning id into v_version_id;

  return query select v_template.id, v_version_id, v_version;
end $$;
revoke all on function app.map_plan_save_version(uuid,text,text,jsonb,boolean) from public, anon, authenticated;

create or replace function public.map_plan_template_create(
  p_name text, p_description text, p_items jsonb
) returns table(template_id uuid, version_id uuid, version_no integer)
language plpgsql security definer set search_path = public, app as $$
begin
  perform public.map_require_editor();
  return query select * from app.map_plan_save_version(null, p_name, p_description, p_items, true);
end $$;

create or replace function public.map_plan_template_update(
  p_template_id uuid, p_name text, p_description text, p_items jsonb
) returns table(template_id uuid, version_id uuid, version_no integer)
language plpgsql security definer set search_path = public, app as $$
begin
  perform public.map_require_editor();
  return query select * from app.map_plan_save_version(p_template_id, p_name, p_description, p_items, false);
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- ⑥ قراءات القوالب والتفعيلات
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.map_plan_templates_list()
returns table(
  template_id uuid, name text, description text, current_version integer,
  version_id uuid, item_count integer, zone_count integer, updated_at timestamptz
)
language plpgsql stable security definer set search_path = public, app as $$
begin
  perform public.map_require_reader();
  return query
  select t.id, t.name, t.description, t.current_version, v.id, v.item_count,
         (select count(distinct x.item->>'zone_id')::integer
            from jsonb_array_elements(v.items) as x(item)), t.updated_at
    from public.map_plan_templates t
    join public.map_plan_template_versions v
      on v.template_id = t.id and v.version_no = t.current_version
   where t.archived_at is null
   order by t.updated_at desc, t.name;
end $$;

create or replace function public.map_plan_template_get(p_template_id uuid)
returns table(
  template_id uuid, name text, description text, version_id uuid,
  version_no integer, items jsonb, item_count integer
)
language plpgsql stable security definer set search_path = public, app as $$
begin
  perform public.map_require_reader();
  return query
  select t.id, v.template_name_snapshot, v.description_snapshot, v.id,
         v.version_no, v.items, v.item_count
    from public.map_plan_templates t
    join public.map_plan_template_versions v
      on v.template_id = t.id and v.version_no = t.current_version
   where t.id = p_template_id;
end $$;

create or replace function public.map_plan_assignments_list()
returns table(
  assignment_id uuid, version_id uuid, template_id uuid, template_name text, version_no integer,
  starts_on date, ends_on date, assignee_type text, assignee_id uuid,
  assignee_name text, assignee_number text, vehicle_id uuid, vehicle_name text,
  vehicle_db text, driver_employee_id uuid, driver_external_id uuid,
  status text, cancelled_on date, cancel_reason text, created_at timestamptz,
  item_count integer
)
language plpgsql stable security definer set search_path = public, app as $$
begin
  perform public.map_require_reader();
  return query
  select a.id, v.id, v.template_id, v.template_name_snapshot, v.version_no,
         a.starts_on, a.ends_on, a.assignee_type,
         case a.assignee_type when 'vehicle' then a.vehicle_id
              when 'employee_driver' then a.driver_employee_id else a.driver_external_id end,
         a.assignee_name_snapshot, a.assignee_number_snapshot,
         a.vehicle_id, a.vehicle_name_snapshot, a.vehicle_db_snapshot,
         a.driver_employee_id, a.driver_external_id,
         a.status, a.cancelled_on, a.cancel_reason, a.created_at, v.item_count
    from public.map_plan_assignments a
    join public.map_plan_template_versions v on v.id = a.version_id
   order by a.starts_on desc, a.created_at desc
   limit 500;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- ⑦ تفعيل إصدار على آلية/سائق وفترة محددة
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.map_plan_assignment_create(
  p_version_id uuid, p_assignee_type text, p_assignee_id uuid,
  p_starts_on date, p_ends_on date
) returns uuid
language plpgsql security definer set search_path = public, app as $$
declare
  v_actor uuid := auth.uid();
  v_name text;
  v_number text;
  v_vehicle_name text;
  v_vehicle_db text;
  v_template_id uuid;
  v_id uuid;
begin
  perform public.map_require_editor();
  if v_actor is null then raise exception 'MAP_PLAN_AUTH_REQUIRED'; end if;
  if p_version_id is null or p_assignee_id is null then raise exception 'MAP_PLAN_ASSIGNMENT_INVALID'; end if;
  if p_starts_on is null or p_ends_on is null or p_ends_on < p_starts_on
     or (p_ends_on - p_starts_on) > 365 then
    raise exception 'MAP_PLAN_PERIOD_INVALID';
  end if;
  if p_assignee_type is null or p_assignee_type not in ('vehicle','employee_driver','external_driver') then
    raise exception 'MAP_PLAN_ASSIGNEE_TYPE_INVALID';
  end if;
  select v.template_id into v_template_id
    from public.map_plan_template_versions v
    join public.map_plan_templates t on t.id = v.template_id
   where v.id = p_version_id and t.archived_at is null;
  if not found then raise exception 'MAP_PLAN_VERSION_NOT_FOUND'; end if;

  if p_assignee_type = 'vehicle' then
    select v.vehicle_name, v.db_number into v_vehicle_name, v_vehicle_db
      from public.garage_vehicles v
     where v.id = p_assignee_id and v.archived_at is null and v.out_of_service_at is null;
    if not found then raise exception 'MAP_PLAN_VEHICLE_NOT_AVAILABLE'; end if;
    v_name := v_vehicle_name || ' · DB ' || v_vehicle_db;
    v_number := v_vehicle_db;
  elsif p_assignee_type = 'employee_driver' then
    select e.full_name, e.employee_number into v_name, v_number
      from public.employees e
     where e.id = p_assignee_id and e.is_driver and e.employment_status <> 'terminated'
       and e.archived_at is null;
    if not found then raise exception 'MAP_PLAN_DRIVER_NOT_AVAILABLE'; end if;
  else
    select d.full_name, d.contractor_name into v_name, v_number
      from public.station_external_drivers d
     where d.id = p_assignee_id and d.active;
    if not found then raise exception 'MAP_PLAN_EXTERNAL_DRIVER_NOT_AVAILABLE'; end if;
  end if;

  -- يمنع تفعيل خطتين متداخلتين على المورد نفسه، حتى مع طلبين متزامنين.
  perform pg_advisory_xact_lock(hashtextextended(p_assignee_type || ':' || p_assignee_id::text, 0));
  if exists (
    select 1 from public.map_plan_assignments a
     where a.status = 'active' and a.assignee_type = p_assignee_type
       and a.starts_on <= p_ends_on and p_starts_on <= a.ends_on
       and ((p_assignee_type = 'vehicle' and a.vehicle_id = p_assignee_id)
         or (p_assignee_type = 'employee_driver' and a.driver_employee_id = p_assignee_id)
         or (p_assignee_type = 'external_driver' and a.driver_external_id = p_assignee_id))
  ) then raise exception 'MAP_PLAN_ASSIGNMENT_OVERLAP'; end if;

  insert into public.map_plan_assignments(
    version_id, starts_on, ends_on, assignee_type,
    vehicle_id, driver_employee_id, driver_external_id,
    assignee_name_snapshot, assignee_number_snapshot,
    vehicle_name_snapshot, vehicle_db_snapshot, created_by
  ) values (
    p_version_id, p_starts_on, p_ends_on, p_assignee_type,
    case when p_assignee_type = 'vehicle' then p_assignee_id end,
    case when p_assignee_type = 'employee_driver' then p_assignee_id end,
    case when p_assignee_type = 'external_driver' then p_assignee_id end,
    v_name, v_number,
    v_vehicle_name, v_vehicle_db, v_actor
  ) returning id into v_id;
  return v_id;
end $$;

create or replace function public.map_plan_assignment_cancel(
  p_assignment_id uuid, p_reason text
) returns void
language plpgsql security definer set search_path = public, app as $$
declare
  v_actor uuid := auth.uid();
  v_assignment public.map_plan_assignments%rowtype;
begin
  perform public.map_require_editor();
  if v_actor is null then raise exception 'MAP_PLAN_AUTH_REQUIRED'; end if;
  if length(trim(coalesce(p_reason,''))) not between 3 and 500 then
    raise exception 'MAP_PLAN_CANCEL_REASON_REQUIRED';
  end if;
  select * into v_assignment from public.map_plan_assignments
   where id = p_assignment_id for update;
  if not found then raise exception 'MAP_PLAN_ASSIGNMENT_NOT_FOUND'; end if;
  if v_assignment.status = 'cancelled' then raise exception 'MAP_PLAN_ALREADY_CANCELLED'; end if;
  update public.map_plan_assignments
     set status = 'cancelled', cancelled_on = app.map_baghdad_day(clock_timestamp()),
         cancelled_at = clock_timestamp(), cancelled_by = v_actor, cancel_reason = trim(p_reason)
   where id = p_assignment_id;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- ⑧ تثبيت يوم: يميّز نقص بيانات البناء عن الزيارة غير المنفذة
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function app.map_plan_snapshot_assignment_day(
  p_assignment_id uuid, p_day date, p_actor uuid default null
) returns uuid
language plpgsql security definer set search_path = public, app as $$
declare
  v_assignment public.map_plan_assignments%rowtype;
  v_items jsonb;
  v_result_id uuid;
  v_result_state text;
  v_today date := app.map_baghdad_day(clock_timestamp());
  v_day_start timestamptz;
  v_day_end timestamptz;
  v_expected integer := 0;
  v_missing integer := 0;
  v_failed integer := 0;
  v_built integer := 0;
  v_empty integer := 0;
  v_ledger_points bigint := 0;
  v_settled boolean := false;
  v_complete boolean := false;
  v_driver_links integer := 0;
  v_within_visit_retention boolean := false;
  v_reason text;
  v_evidence jsonb;
  v_driver_names jsonb := '[]'::jsonb;
  v_confirmed integer;
  v_uncertain integer;
  v_missed integer;
  v_visited integer;
  v_planned integer;
  v_pct numeric(5,1);
  v_any_pct numeric(5,1);
begin
  select * into v_assignment from public.map_plan_assignments a
   where a.id = p_assignment_id for update;
  if not found then raise exception 'MAP_PLAN_ASSIGNMENT_NOT_FOUND'; end if;
  if p_day < v_assignment.starts_on or p_day > v_assignment.ends_on
     or (v_assignment.status = 'cancelled' and p_day >= v_assignment.cancelled_on) then
    raise exception 'MAP_PLAN_DAY_OUTSIDE_ASSIGNMENT';
  end if;
  if p_day >= app.map_baghdad_day(clock_timestamp()) then
    raise exception 'MAP_PLAN_DAY_NOT_CLOSED';
  end if;
  select v.items into v_items from public.map_plan_template_versions v where v.id = v_assignment.version_id;
  if v_items is null then raise exception 'MAP_PLAN_VERSION_NOT_FOUND'; end if;

  select r.id, r.state into v_result_id, v_result_state
    from public.map_plan_daily_results r
   where r.assignment_id = p_assignment_id and r.target_day = p_day
   for update;
  if found and v_result_state = 'complete' then return v_result_id; end if;

  select min(w.win_start), max(w.win_end) into v_day_start, v_day_end
    from app.visit_shift_windows(p_day) w;

  -- لا نعلن «لم يُزر» إلا بعد اكتمال سجل جميع (زون × شفت) وقفل اليوم رسمياً.
  select count(*)::integer,
         count(*) filter (where b.id is null or b.status not in ('built','empty'))::integer,
         count(*) filter (where b.status = 'failed')::integer,
         count(*) filter (where b.status = 'built')::integer,
         count(*) filter (where b.status = 'empty')::integer,
         coalesce(sum(b.points_in_day) filter (where b.status in ('built','empty')), 0)::bigint
    into v_expected, v_missing, v_failed, v_built, v_empty, v_ledger_points
    from public.map_zones z
    cross join app.visit_shift_windows(p_day) w
    left join public.gps_visit_builds b
      on b.zone_id = z.id and b.day = p_day and b.shift_type = w.shift_key;

  v_settled := coalesce(app.gps_day_is_settled(p_day), false);
  -- map_visits has a 31-day retention window. A missing plan snapshot older than
  -- 30 days cannot be reconstructed safely; previously saved plan results remain
  -- readable forever, but a late evaluation must stay UNKNOWN rather than infer
  -- "not visited" from visits already purged by the independent retention job.
  v_within_visit_retention := p_day >= v_today - 30;
  v_complete := v_expected > 0 and v_missing = 0 and v_failed = 0
                and v_ledger_points > 0 and v_settled and v_within_visit_retention;

  -- هوية السائق لا تُستنتج من الإسناد الحالي. إذا غاب سجل الإسناد التاريخي،
  -- لا ننسب غياب الأماكن إليه ولا نحتسب نتيجة غير موثوقة.
  if v_assignment.assignee_type = 'employee_driver' then
    select count(*)::integer into v_driver_links
      from public.garage_vehicle_shift_assignments g
     where g.driver_employee_id = v_assignment.driver_employee_id
       and g.starts_at < v_day_end and coalesce(g.ends_at, 'infinity'::timestamptz) > v_day_start;
    if v_driver_links = 0 then v_complete := false; end if;
  elsif v_assignment.assignee_type = 'external_driver' then
    select count(*)::integer into v_driver_links
      from public.garage_vehicle_shift_assignments g
     where g.driver_external_id = v_assignment.driver_external_id
       and g.starts_at < v_day_end and coalesce(g.ends_at, 'infinity'::timestamptz) > v_day_start;
    if v_driver_links = 0 then v_complete := false; end if;
  end if;

  if v_assignment.assignee_type = 'vehicle' then
    select count(*)::integer into v_driver_links
      from public.garage_vehicle_shift_assignments g
     where g.vehicle_id = v_assignment.vehicle_id
       and g.starts_at < v_day_end and coalesce(g.ends_at, 'infinity'::timestamptz) > v_day_start;
    select coalesce(jsonb_agg(x.driver_name order by x.driver_name), '[]'::jsonb)
      into v_driver_names
      from (
        select distinct coalesce(nullif(g.driver_name,''), nullif(e.full_name,''), nullif(d.full_name,'')) as driver_name
          from public.garage_vehicle_shift_assignments g
          left join public.employees e on e.id = g.driver_employee_id
          left join public.station_external_drivers d on d.id = g.driver_external_id
         where g.vehicle_id = v_assignment.vehicle_id
           and g.starts_at < v_day_end and coalesce(g.ends_at, 'infinity'::timestamptz) > v_day_start
      ) x
     where x.driver_name is not null;
  else
    v_driver_names := jsonb_build_array(v_assignment.assignee_name_snapshot);
  end if;

  if not v_complete then
    v_reason := concat_ws(' · ',
      case when v_expected = 0 then 'لا توجد زونات تخطيط مسجلة لهذا اليوم' end,
      case when v_missing > 0 then 'سجل البناء مفقود أو غير مكتمل (' || v_missing || ' شفت)' end,
      case when v_failed > 0 then 'يوجد بناء GPS فاشل (' || v_failed || ' شفت)' end,
      case when v_ledger_points = 0 then 'لا يوجد دليل نقاط محفوظ في سجل البناء' end,
      case when v_ledger_points > 0 and not v_settled and v_missing = 0 and v_failed = 0
           then 'اليوم لم يُقفل رسمياً أو توجد نقاط لم يشملها البناء' end,
      case when v_assignment.assignee_type in ('employee_driver','external_driver') and v_driver_links = 0
           then 'لا يوجد سجل إسناد تاريخي للسائق في هذا اليوم' end,
      case when not v_within_visit_retention
           then 'تجاوز اليوم نافذة حفظ map_visits؛ لا توجد لقطة سابقة تسمح بإثبات الزيارة أو غيابها' end
    );
  else
    v_reason := null;
  end if;

  v_evidence := jsonb_build_object(
    'settled', v_settled, 'expected_shift_rows', v_expected,
    'missing_shift_rows', v_missing, 'failed_shift_rows', v_failed,
    'built_shift_rows', v_built, 'empty_shift_rows', v_empty,
    'points_recorded_at_build', v_ledger_points,
    'driver_assignment_rows', v_driver_links,
    'within_map_visits_retention', v_within_visit_retention
  );

  if v_result_id is null then
    insert into public.map_plan_daily_results(
      assignment_id, version_id, target_day, state, incomplete_reason,
      planned_items, build_evidence, assignee_type_snapshot, assignee_id_snapshot,
      assignee_name_snapshot, assignee_number_snapshot, vehicle_id_snapshot,
      vehicle_name_snapshot, vehicle_db_snapshot, driver_names_snapshot, evaluated_by
    ) values (
      p_assignment_id, v_assignment.version_id, p_day,
      case when v_complete then 'complete' else 'incomplete' end, v_reason,
      jsonb_array_length(v_items), v_evidence, v_assignment.assignee_type,
      case v_assignment.assignee_type when 'vehicle' then v_assignment.vehicle_id
           when 'employee_driver' then v_assignment.driver_employee_id else v_assignment.driver_external_id end,
      v_assignment.assignee_name_snapshot, v_assignment.assignee_number_snapshot,
      v_assignment.vehicle_id, v_assignment.vehicle_name_snapshot, v_assignment.vehicle_db_snapshot,
      v_driver_names, p_actor
    ) returning id into v_result_id;
  else
    update public.map_plan_daily_results
       set state = case when v_complete then 'complete' else 'incomplete' end,
           incomplete_reason = v_reason, planned_items = jsonb_array_length(v_items),
           confirmed_items = null, uncertain_items = null, missed_items = null,
           visited_items = null, compliance_pct = null, any_visit_pct = null,
           build_evidence = v_evidence, evaluated_at = clock_timestamp(), evaluated_by = p_actor,
           assignee_type_snapshot = v_assignment.assignee_type,
           assignee_id_snapshot = case v_assignment.assignee_type when 'vehicle' then v_assignment.vehicle_id
             when 'employee_driver' then v_assignment.driver_employee_id else v_assignment.driver_external_id end,
           assignee_name_snapshot = v_assignment.assignee_name_snapshot,
           assignee_number_snapshot = v_assignment.assignee_number_snapshot,
           vehicle_id_snapshot = v_assignment.vehicle_id,
           vehicle_name_snapshot = v_assignment.vehicle_name_snapshot,
           vehicle_db_snapshot = v_assignment.vehicle_db_snapshot,
           driver_names_snapshot = v_driver_names
     where id = v_result_id;
  end if;

  with plan_items as (
    select ord::integer as item_order,
           (item->>'zone_id')::uuid as zone_id,
           item->>'zone_code' as zone_code,
           coalesce(item->>'zone_name', item->>'zone_code', 'زون') as zone_name,
           item->>'place_kind' as place_kind,
           (item->>'place_id')::uuid as place_id,
           item->>'place_code' as place_code,
           item->>'place_name' as place_name,
           nullif(item->>'mahalla_id','')::uuid as mahalla_id,
           item->>'mahalla_code' as mahalla_code,
           item->>'street_kind' as street_kind
      from jsonb_array_elements(v_items) with ordinality as x(item, ord)
  ), visit_stats as (
    select p.item_order, count(mv.id)::integer as visits_count,
           count(mv.id) filter (where mv.status = 'confirmed')::integer as confirmed_visits,
           count(mv.id) filter (where mv.status = 'uncertain')::integer as uncertain_visits,
           count(distinct mv.vehicle_id) filter (where mv.vehicle_id is not null)::integer as vehicles_count,
           min(mv.entered_at) as first_visit_at, max(mv.entered_at) as last_visit_at,
           coalesce(sum(mv.dwell_seconds), 0)::integer as dwell_seconds
      from plan_items p
      left join public.map_visits mv
        on v_complete
       and mv.zone_id = p.zone_id and mv.place_kind = p.place_kind and mv.place_id = p.place_id
       and mv.placeday = p_day and app.map_baghdad_day(mv.entered_at) = p_day
       and (
         (v_assignment.assignee_type = 'vehicle' and mv.vehicle_id = v_assignment.vehicle_id)
         or (v_assignment.assignee_type = 'employee_driver' and exists (
               select 1 from public.garage_vehicle_shift_assignments g
                where g.vehicle_id = mv.vehicle_id
                  and g.driver_employee_id = v_assignment.driver_employee_id
                  and g.starts_at <= mv.entered_at
                  and coalesce(g.ends_at, 'infinity'::timestamptz) > mv.entered_at))
         or (v_assignment.assignee_type = 'external_driver' and exists (
               select 1 from public.garage_vehicle_shift_assignments g
                where g.vehicle_id = mv.vehicle_id
                  and g.driver_external_id = v_assignment.driver_external_id
                  and g.starts_at <= mv.entered_at
                  and coalesce(g.ends_at, 'infinity'::timestamptz) > mv.entered_at))
       )
     group by p.item_order
  )
  insert into public.map_plan_daily_items(
    daily_result_id, item_order, zone_id_snapshot, zone_code_snapshot, zone_name_snapshot,
    place_kind, place_id_snapshot, place_code_snapshot, place_name_snapshot,
    mahalla_id_snapshot, mahalla_code_snapshot, street_kind_snapshot, outcome,
    visits_count, confirmed_visits, uncertain_visits, vehicles_count,
    first_visit_at, last_visit_at, dwell_seconds
  )
  select v_result_id, p.item_order, p.zone_id, p.zone_code, p.zone_name,
         p.place_kind, p.place_id, p.place_code, p.place_name,
         p.mahalla_id, p.mahalla_code, p.street_kind,
         case when not v_complete then 'unknown'
              when coalesce(s.confirmed_visits,0) > 0 then 'confirmed'
              when coalesce(s.uncertain_visits,0) > 0 then 'uncertain'
              else 'not_visited' end,
         case when v_complete then coalesce(s.visits_count,0) end,
         case when v_complete then coalesce(s.confirmed_visits,0) end,
         case when v_complete then coalesce(s.uncertain_visits,0) end,
         case when v_complete then coalesce(s.vehicles_count,0) end,
         case when v_complete then s.first_visit_at end,
         case when v_complete then s.last_visit_at end,
         case when v_complete then coalesce(s.dwell_seconds,0) end
    from plan_items p
    join visit_stats s on s.item_order = p.item_order
  on conflict (daily_result_id, item_order) do update set
    zone_id_snapshot = excluded.zone_id_snapshot,
    zone_code_snapshot = excluded.zone_code_snapshot,
    zone_name_snapshot = excluded.zone_name_snapshot,
    place_kind = excluded.place_kind,
    place_id_snapshot = excluded.place_id_snapshot,
    place_code_snapshot = excluded.place_code_snapshot,
    place_name_snapshot = excluded.place_name_snapshot,
    mahalla_id_snapshot = excluded.mahalla_id_snapshot,
    mahalla_code_snapshot = excluded.mahalla_code_snapshot,
    street_kind_snapshot = excluded.street_kind_snapshot,
    outcome = excluded.outcome,
    visits_count = excluded.visits_count,
    confirmed_visits = excluded.confirmed_visits,
    uncertain_visits = excluded.uncertain_visits,
    vehicles_count = excluded.vehicles_count,
    first_visit_at = excluded.first_visit_at,
    last_visit_at = excluded.last_visit_at,
    dwell_seconds = excluded.dwell_seconds,
    updated_at = clock_timestamp();

  if v_complete then
    select count(*) filter (where i.outcome = 'confirmed')::integer,
           count(*) filter (where i.outcome = 'uncertain')::integer,
           count(*) filter (where i.outcome = 'not_visited')::integer
      into v_confirmed, v_uncertain, v_missed
      from public.map_plan_daily_items i where i.daily_result_id = v_result_id;
    v_planned := jsonb_array_length(v_items);
    v_visited := v_confirmed + v_uncertain;
    v_pct := round(100.0 * v_confirmed / nullif(v_planned,0), 1);
    v_any_pct := round(100.0 * v_visited / nullif(v_planned,0), 1);
    update public.map_plan_daily_results
       set confirmed_items = v_confirmed, uncertain_items = v_uncertain,
           missed_items = v_missed, visited_items = v_visited,
           compliance_pct = v_pct, any_visit_pct = v_any_pct,
           evaluated_at = clock_timestamp()
     where id = v_result_id;
  end if;

  return v_result_id;
end $$;
revoke all on function app.map_plan_snapshot_assignment_day(uuid,date,uuid) from public, anon, authenticated;

create or replace function public.map_plan_day_evaluate(
  p_assignment_id uuid, p_day date
) returns uuid
language plpgsql security definer set search_path = public, app as $$
begin
  perform public.map_require_editor();
  return app.map_plan_snapshot_assignment_day(p_assignment_id, p_day, auth.uid());
end $$;

create or replace function public.map_plan_daily_results_list(
  p_assignment_id uuid, p_from date, p_to date
) returns table(
  result_id uuid, target_day date, state text, incomplete_reason text,
  planned_items integer, confirmed_items integer, uncertain_items integer,
  missed_items integer, visited_items integer, compliance_pct numeric,
  any_visit_pct numeric, evaluated_at timestamptz,
  assignee_name_snapshot text, vehicle_name_snapshot text, vehicle_db_snapshot text,
  driver_names_snapshot jsonb
)
language plpgsql stable security definer set search_path = public, app as $$
begin
  perform public.map_require_reader();
  if p_assignment_id is null or p_from is null or p_to is null or p_to < p_from
     or (p_to - p_from) > 366 then raise exception 'MAP_PLAN_REPORT_PERIOD_INVALID'; end if;
  return query
  select r.id, r.target_day, r.state, r.incomplete_reason,
         r.planned_items, r.confirmed_items, r.uncertain_items, r.missed_items,
         r.visited_items, r.compliance_pct, r.any_visit_pct, r.evaluated_at,
         r.assignee_name_snapshot, r.vehicle_name_snapshot, r.vehicle_db_snapshot,
         r.driver_names_snapshot
    from public.map_plan_daily_results r
   where r.assignment_id = p_assignment_id and r.target_day between p_from and p_to
   order by r.target_day desc;
end $$;

create or replace function public.map_plan_daily_items_get(p_result_id uuid)
returns table(
  item_id uuid, item_order integer, zone_code text, zone_name text,
  place_kind text, place_code text, place_name text, mahalla_code text,
  street_kind text, outcome text, visits_count integer, confirmed_visits integer,
  uncertain_visits integer, vehicles_count integer, first_visit_at timestamptz,
  last_visit_at timestamptz, dwell_seconds integer, exception_reason text
)
language plpgsql stable security definer set search_path = public, app as $$
begin
  perform public.map_require_reader();
  return query
  select i.id, i.item_order, i.zone_code_snapshot, i.zone_name_snapshot,
         i.place_kind, i.place_code_snapshot, i.place_name_snapshot,
         i.mahalla_code_snapshot, i.street_kind_snapshot, i.outcome,
         i.visits_count, i.confirmed_visits, i.uncertain_visits, i.vehicles_count,
         i.first_visit_at, i.last_visit_at, i.dwell_seconds, i.exception_reason
    from public.map_plan_daily_items i
   where i.daily_result_id = p_result_id
   order by i.zone_code_snapshot, i.mahalla_code_snapshot nulls first, i.place_code_snapshot;
end $$;

create or replace function public.map_plan_day_exception_set(
  p_item_id uuid, p_reason text
) returns void
language plpgsql security definer set search_path = public, app as $$
declare
  v_actor uuid := auth.uid();
begin
  perform public.map_require_editor();
  if v_actor is null then raise exception 'MAP_PLAN_AUTH_REQUIRED'; end if;
  if length(trim(coalesce(p_reason,''))) not between 3 and 500 then
    raise exception 'MAP_PLAN_EXCEPTION_REQUIRED';
  end if;
  update public.map_plan_daily_items i
     set exception_reason = trim(p_reason), exception_at = clock_timestamp(),
         exception_by = v_actor, updated_at = clock_timestamp()
    from public.map_plan_daily_results r
   where i.id = p_item_id and r.id = i.daily_result_id
     and r.state = 'complete' and i.outcome = 'not_visited';
  if not found then raise exception 'MAP_PLAN_EXCEPTION_TARGET_INVALID'; end if;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- ⑨ التثبيت اليومي الآلي: بغداد 06:15، بعد إغلاق نافذة أمس 05:00
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function app.map_plan_snapshot_pending(p_days_back integer default 7)
returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare
  v_today date := app.map_baghdad_day(clock_timestamp());
  v_days integer := greatest(1, least(coalesce(p_days_back,7), 31));
  v_offset integer;
  v_day date;
  v_assignment record;
  v_result uuid;
  v_rows integer := 0;
  v_complete integer := 0;
  v_incomplete integer := 0;
begin
  for v_offset in 1..v_days loop
    v_day := v_today - v_offset;
    for v_assignment in
      select a.id from public.map_plan_assignments a
       where v_day between a.starts_on and a.ends_on
         and (a.status = 'active' or (a.status = 'cancelled' and v_day < a.cancelled_on))
       order by a.id
    loop
      v_result := app.map_plan_snapshot_assignment_day(v_assignment.id, v_day, null);
      if v_result is not null then
        v_rows := v_rows + 1;
        if exists (select 1 from public.map_plan_daily_results r where r.id = v_result and r.state = 'complete') then
          v_complete := v_complete + 1;
        else
          v_incomplete := v_incomplete + 1;
        end if;
      end if;
    end loop;
  end loop;
  return jsonb_build_object('days_scanned',v_days,'assignments_snapshotted',v_rows,
                            'complete',v_complete,'incomplete',v_incomplete);
end $$;
revoke all on function app.map_plan_snapshot_pending(integer) from public, anon, authenticated;

revoke all on function public.map_plan_template_create(text,text,jsonb),
  public.map_plan_template_update(uuid,text,text,jsonb),
  public.map_plan_templates_list(), public.map_plan_template_get(uuid),
  public.map_plan_assignments_list(),
  public.map_plan_assignment_create(uuid,text,uuid,date,date),
  public.map_plan_assignment_cancel(uuid,text),
  public.map_plan_day_evaluate(uuid,date),
  public.map_plan_daily_results_list(uuid,date,date),
  public.map_plan_daily_items_get(uuid),
  public.map_plan_day_exception_set(uuid,text) from public, anon;
grant execute on function public.map_plan_template_create(text,text,jsonb),
  public.map_plan_template_update(uuid,text,text,jsonb),
  public.map_plan_templates_list(), public.map_plan_template_get(uuid),
  public.map_plan_assignments_list(),
  public.map_plan_assignment_create(uuid,text,uuid,date,date),
  public.map_plan_assignment_cancel(uuid,text),
  public.map_plan_day_evaluate(uuid,date),
  public.map_plan_daily_results_list(uuid,date,date),
  public.map_plan_daily_items_get(uuid),
  public.map_plan_day_exception_set(uuid,text) to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- ⑩ فهرس الاحتفاظ: القوالب والإصدارات والنتائج سجلات محمية، لا حذف زمني
-- ─────────────────────────────────────────────────────────────────────────────
do $$ begin
  if to_regprocedure('app.data_retention_catalog_pre_map_plans()') is null then
    alter function app.data_retention_catalog() rename to data_retention_catalog_pre_map_plans;
  end if;
end $$;

create or replace function app.data_retention_catalog()
returns table (data_key text, portal_key text, label text, description text, table_name text,
               time_column text, keep_where text, safety_lock text, deletable boolean,
               default_months integer, default_export_required boolean)
language sql stable as $$
  select * from app.data_retention_catalog_pre_map_plans()
  union all values
    ('map_plan_templates', 'ops', 'قوالب خطط الشركة',
     'تعريفات الخطط القابلة لإعادة الاستخدام؛ تُحفظ حتى بعد أرشفة القالب.',
     'map_plan_templates', null::text, null::text,
     'بيانات تشغيلية مرجعية — لا حذف زمني؛ الأرشفة لا تمسّ الإصدارات أو النتائج', false, 0, false),
    ('map_plan_template_versions', 'ops', 'إصدارات قوالب الخطط',
     'لقطة مستقلة للعناصر والأسماء وقت كل تعديل؛ ترتبط بها التفعيلات التاريخية.',
     'map_plan_template_versions', null::text, null::text,
     'سجل تاريخي immutable — لا حذف زمني', false, 0, false),
    ('map_plan_assignments', 'ops', 'تفعيلات خطط الشركة',
     'إسناد نسخة خطة إلى آلية أو سائق خلال نطاق تاريخي، مع لقطة هوية الإسناد.',
     'map_plan_assignments', null::text, null::text,
     'سجل تشغيل تاريخي — لا حذف زمني؛ الإلغاء لا يمحو التفعيل', false, 0, false),
    ('map_plan_daily_results', 'ops', 'نتائج الالتزام اليومية للخطط',
     'ملخص دائم لكل يوم مكتمل أو غير مكتمل؛ لا يعتمد على جدول map_visits بعد الحفظ.',
     'map_plan_daily_results', null::text, null::text,
     'سجل إثبات تشغيلي — لا حذف زمني', false, 0, false),
    ('map_plan_daily_items', 'ops', 'تفاصيل عناصر نتائج الخطط',
     'لقطة كل شارع/زقاق مخطط مع نتيجة الزيارة والاستثناء الموثق.',
     'map_plan_daily_items', null::text, null::text,
     'تفاصيل سجل إثبات — لا حذف زمني', false, 0, false)
$$;
revoke all on function app.data_retention_catalog() from public, anon;
grant execute on function app.data_retention_catalog() to authenticated;
comment on function app.data_retention_catalog() is
  'كتالوج الاحتفاظ. 20261218000100: تُضاف جداول خطط الشركة ونتائجها كسجلات تاريخية مقفلة من الحذف الزمني.';

-- ─────────────────────────────────────────────────────────────────────────────
-- ⑪ كتالوج تصفير المنصة: تنتمي الجداول الخمسة إلى فئة «بيانات الخرائط»
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function app.platform_reset_extra_tables()
returns table(category text, table_name text)
language sql stable as $catalog$
  select e.category, e.table_name
    from (values
    ('attendance','attendance_manual_recorders'),
    ('accounts','account_page_levels'), ('accounts','account_session_policy'),
    ('accounts','device_switch_codes'), ('accounts','role_grant_requests'),
    ('citizen','citizen_signin_attempts'),
    ('system_settings','login_support_settings'), ('letters','support_tickets'),
    ('letters','login_support_requests'), ('letters','login_support_messages'),
    ('gps_hotspots','gps_hotspots_autosync'), ('gps_hotspots','gps_hotspots_copy_state'),
    ('org_sectors','gps_geofence_bounds'),
    ('reset_maps','gps_visit_builds'), ('reset_maps','map_alleys'),
    ('reset_maps','map_edit_log'), ('reset_maps','map_export_log'),
    ('reset_maps','map_export_prefs'), ('reset_maps','map_geometry_reviews'),
    ('reset_maps','map_import_batches'), ('reset_maps','map_import_skips'),
    ('reset_maps','map_mahallas'), ('reset_maps','map_report_files'),
    ('reset_maps','map_streets'), ('reset_maps','map_visits'), ('reset_maps','map_zones'),
    ('reset_maps','map_plan_templates'), ('reset_maps','map_plan_template_versions'),
    ('reset_maps','map_plan_assignments'), ('reset_maps','map_plan_daily_results'),
    ('reset_maps','map_plan_daily_items'),
    ('reset_rented','rented_attendance_audit'), ('reset_rented','rented_attendance_days'),
    ('reset_rented','rented_attendance_months'), ('reset_rented','rented_driver_salaries'),
    ('reset_rented','rented_shipment_rates'), ('reset_rented','rented_vehicle_daily_rates'),
    ('reset_rented','rented_vehicle_discharge_settings'), ('reset_rented','rented_vehicle_rate_overrides'),
    ('reset_rented','rented_vehicle_taxes'),
    ('reset_backups','_backup_test_vehicles_employees_20261205'),
    ('reset_backups','_bak_dup_employees_00377'),
    ('reset_backups','_bak_employees_dup_20261211'),
    ('reset_backups','_bak_test_employees_20261211'),
    ('reset_backups','removed_accounts_archive'),
    ('reset_security','login_source_locks'), ('reset_security','security_events'),
    ('reset_security','sensitive_roles')
  ) as e(category, table_name)
   where e.table_name not in (
     '_backup_test_vehicles_employees_20261205', '_bak_dup_employees_00377',
     '_bak_employees_dup_20261211', '_bak_test_employees_20261211', 'removed_accounts_archive'
   )
      or to_regclass(format('public.%I', e.table_name)) is not null
$catalog$;
revoke all on function app.platform_reset_extra_tables() from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- ⑫ الصلاحيات: الوحدات من كتالوج الواجهة، وكل كتابة مربوطة بإجراء مستقل
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function app.guarded_write_functions() returns text[] language sql immutable as $$
  select array[
    'approval_decide_request','hr_leave_decide','hr_leave_request','hr_leave_cancel','supply_request_decide','supply_request_deliver','supply_request_create',
    'termination_request_create','termination_request_decide','disclosure_submit','disclosure_decide','advance_request_create','advance_decide','advance_deliver','advance_settle_cash',
    'hire_request_create','hire_request_decide','hire_request_cancel','hire_request_complete','hr_employee_create','hr_employee_terminate',
    'cold_archive_package_create','cold_archive_purge_request','cold_archive_purge_decide','cold_archive_purge_approve','cold_archive_purge_confirm',
    'complaint_report_decide','complaint_approve_report','complaint_decide_deletion','complaint_create_item_from_inbox','complaint_batch_create_items_from_inbox',
    'complaint_start_item','complaint_complete_item','complaint_start_assignment_ticket','complaint_complete_assignment_ticket',
    'finance_payroll_approve','finance_payroll_adjust','finance_payroll_reconcile','finance_treasury_confirm','exec_treasury_record','deputy_payroll_approve',
    'ops_attendance_confirm','ops_contractor_month_approve','ops_deduction_add','it_deduction_exemption_add','contractor_checkin',
    'garage_record_departure','garage_record_return','garage_record_shift_departure','garage_decide_maintenance_dispatch','garage_decide_tank_zero',
    'sector_confirm_vehicle_arrival','sector_confirm_vehicle_site_return','sector_submit_breakdown','sector_submit_supply','sector_supply_submit','sector_support_request_create',
    'station_confirm_vehicle_arrival','station_record_exit','ts_record_weighing','ts_complete_weighing',
    'maintenance_approve_readiness','maintenance_complete_case','maintenance_confirm_arrival','maintenance_inventory_create','maintenance_purchase_create',
    'media_design_create','media_design_complete','media_template_create','citizen_complaint_submit','citizen_chat_request',
    'attendance_edit_create','attendance_edit_decide','attendance_edit_hr_apply','attendance_edit_revert',
    'platform_reset_request','platform_reset_approve','platform_reset_decide','platform_reset_cancel',
    'disbursement_decide','disbursement_pay','disbursement_resubmit','finance_contractor_wages_close',
    'attendance_manual_activate','attendance_manual_deactivate','manual_att_sheet_save',
    'rented_attendance_set_day','rented_discharge_save','rented_month_submit',
    'rented_tax_save','rented_tax_clear','rented_month_decide_deputy',
    'rented_salary_save','rented_month_pay',
    'rented_rates_save','rented_vehicle_rate_save','rented_vehicle_rate_clear',
    'rented_day_units_set','rented_day_units_release','rented_sync_station_range',
    'rented_daily_rate_save','rented_daily_rate_clear',
    'map_plan_template_create','map_plan_template_update','map_plan_assignment_create',
    'map_plan_assignment_cancel','map_plan_day_evaluate','map_plan_day_exception_set'
  ]
$$;
revoke all on function app.guarded_write_functions() from public, anon;
grant execute on function app.guarded_write_functions() to authenticated, service_role;
comment on function app.guarded_write_functions() is
  '108 دوال كتابة محمية (102 سابقة + 6 لوحدة خطط الشركة). كل دالة جديدة مربوطة في permission_write_bindings.';

-- <<catalog>>  (مولَّد — لا يُحرَّر يدوياً: npx vite-node scripts/gen-permission-catalog.ts)
-- upsert (لا حذف+إدراج) كي لا تُفقد قواعد القوالب والاستثناءات المرتبطة بالوحدات الباقية
insert into public.permission_units (key, portal, path, label, parent_key, actions, sort) values
  ('employee', 'employee', '/employee', 'الرئيسية', null, '{view}', 0),
  ('employee.attendance', 'employee', '/employee/attendance', 'إثبات التواجد والعدد', null, '{view,create}', 1),
  ('employee.photos', 'employee', '/employee/photos', 'إرسال الصور', null, '{view,create}', 2),
  ('employee.approvals', 'employee', '/employee/approvals', 'طلبات الموافقة', null, '{view}', 3),
  ('hr', 'hr', '/hr', 'الرئيسية', null, '{view}', 4),
  ('hr.recruitment', 'hr', '/hr/recruitment', 'التوظيف وإنهاء الخدمات', null, '{view,create,execute}', 5),
  ('hr.hire-requests', 'hr', '/hr/hire-requests', 'تعيينات بانتظار الإكمال', null, '{view,execute}', 6),
  ('hr.employees', 'hr', '/hr/employees', 'الموظفون', null, '{view,create,edit,export,execute}', 7),
  ('hr.attendance', 'hr', '/hr/attendance', 'الحضور والانصراف', null, '{view,edit,export}', 8),
  ('hr.now', 'hr', '/hr/now', 'من في الدوام الآن', null, '{view}', 9),
  ('hr.attendance-monthly', 'hr', '/hr/attendance-monthly', 'تقرير الحضور الشهري', null, '{view,export}', 10),
  ('hr.attendance-edits', 'hr', '/hr/attendance-edits', 'طلبات تعديل الحضور', null, '{view,edit,decide}', 11),
  ('hr.leaves', 'hr', '/hr/leaves', 'الإجازات والزمنيات', null, '{view,create,decide,export}', 12),
  ('hr.documents', 'hr', '/hr/documents', 'وثائق الموظفين', null, '{view,edit,export}', 13),
  ('hr.biometric', 'hr', '/hr/biometric', 'دفتر البصمة', null, '{view,export}', 14),
  ('hr.org', 'hr', '/hr/org', 'الهيكل التنظيمي', null, '{view,create,edit,delete}', 15),
  ('hr.behavior', 'hr', '/hr/behavior', 'تقارير سلوك الموظفين', null, '{view,export}', 16),
  ('hr.approvals', 'hr', '/hr/approvals', 'طلبات الموافقة', null, '{view}', 17),
  ('hr.manual-attendance', 'hr', '/hr/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 18),
  ('manager', 'manager', '/manager', 'الرئيسية', null, '{view}', 19),
  ('manager.team', 'manager', '/manager/team', 'فريقي', null, '{view}', 20),
  ('manager.request', 'manager', '/manager/request', 'إنشاء طلب', null, '{view,create}', 21),
  ('manager.leaves', 'manager', '/manager/leaves', 'إجازات فريقي', null, '{view,create,decide}', 22),
  ('manager.breakdown', 'manager', '/manager/breakdown', 'عطل آلية', null, '{view,create}', 23),
  ('manager.vehicle-trips', 'manager', '/manager/vehicle-trips', 'حركة آليات الوردية', null, '{view,execute}', 24),
  ('manager.support', 'manager', '/manager/support', 'طلبات الدعم', null, '{view,create}', 25),
  ('manager.gbs-containers', 'manager', '/manager/gbs-containers', 'مواقع الحاويات', null, '{view}', 26),
  ('manager.complaints', 'manager', '/manager/complaints', 'الشكاوى المسندة', null, '{view,create,execute}', 27),
  ('manager.citizen-complaints', 'manager', '/manager/citizen-complaints', 'شكاوى المواطنين', null, '{view,execute}', 28),
  ('manager.photos', 'manager', '/manager/photos', 'إرسال صور', null, '{view,create}', 29),
  ('manager.archive', 'manager', '/manager/archive', 'الأرشيف', null, '{view}', 30),
  ('manager.approvals', 'manager', '/manager/approvals', 'طلبات الموافقة', null, '{view}', 31),
  ('manager.manual-attendance', 'manager', '/manager/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 32),
  ('finance', 'finance', '/finance', 'الرئيسية', null, '{view}', 33),
  ('finance.reports', 'finance', '/finance/reports', 'التقارير', null, '{view,export}', 34),
  ('finance.payroll', 'finance', '/finance/payroll', 'الرواتب', null, '{view,edit,decide,execute,export}', 35),
  ('finance.contractor-wages', 'finance', '/finance/contractor-wages', 'أجور المتعهدين', null, '{view,edit,decide,export}', 36),
  ('finance.rented-salaries', 'finance', '/finance/rented-salaries', 'رواتب الآليات المؤجرة', null, '{view,edit,decide,execute,export}', 37),
  ('finance.rented-rates', 'finance', '/finance/rented-rates', 'الأجر اليومي للآليات المؤجرة', null, '{view,edit}', 38),
  ('finance.disbursements', 'finance', '/finance/disbursements', 'أوامر الصرف', null, '{view,create,execute}', 39),
  ('finance.advances', 'finance', '/finance/advances', 'السلف', null, '{view,execute,export}', 40),
  ('finance.settlements', 'finance', '/finance/settlements', 'المنتهية خدماتهم والتصفية', null, '{view,decide,execute,export}', 41),
  ('finance.letters', 'finance', '/finance/letters', 'سجل الكتب الرسمية', null, '{view,export}', 42),
  ('finance.purchases', 'finance', '/finance/purchases', 'مشتريات قطع الصيانة', null, '{view,decide}', 43),
  ('finance.budget', 'finance', '/finance/budget', 'القاصة', null, '{view,create,edit,decide}', 44),
  ('finance.expenses', 'finance', '/finance/expenses', 'المصاريف', null, '{view,create,edit,export}', 45),
  ('finance.announcements', 'finance', '/finance/announcements', 'التبليغات', null, '{view,create}', 46),
  ('finance.approvals', 'finance', '/finance/approvals', 'طلبات الموافقة', null, '{view}', 47),
  ('finance.manual-attendance', 'finance', '/finance/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 48),
  ('it', 'it', '/it', 'الرئيسية', null, '{view}', 49),
  ('it.user-management', 'it', '/it/user-management', 'إدارة المستخدمين', null, '{view}', 50),
  ('it.user-management.list', 'it', '/it/user-management/list', 'المستخدمون', 'it.user-management', '{view,edit}', 51),
  ('it.user-management.create', 'it', '/it/user-management/create', 'إنشاء مستخدم', 'it.user-management', '{view,create}', 52),
  ('it.user-management.approval-chains', 'it', '/it/user-management/approval-chains', 'سلاسل الموافقات', 'it.user-management', '{view,edit,delete}', 53),
  ('it.user-management.approval-performance', 'it', '/it/user-management/approval-performance', 'أداء الموافقات', 'it.user-management', '{view}', 54),
  ('it.approvals', 'it', '/it/approvals', 'طلبات الموافقة', 'it.user-management', '{view,decide}', 55),
  ('it.user-management.disclosure-types', 'it', '/it/user-management/disclosure-types', 'أنواع الكشوفات', 'it.user-management', '{view,edit}', 56),
  ('it.user-management.maintenance-workshops', 'it', '/it/user-management/maintenance-workshops', 'ورش الصيانة', 'it.user-management', '{view,edit}', 57),
  ('it.database', 'it', '/it/database', 'قاعدة البيانات', null, '{view}', 58),
  ('it.database.tables', 'it', '/it/database/tables', 'الجداول والأعمدة', 'it.database', '{view}', 59),
  ('it.branches', 'it', '/it/branches', 'فروع الشركة', null, '{view,create,edit}', 60),
  ('it.sectors', 'it', '/it/sectors', 'القطاعات والمناطق', null, '{view,create,edit}', 61),
  ('it.permissions', 'it', '/it/permissions', 'قوالب الصلاحيات', null, '{view,edit}', 62),
  ('it.integrations', 'it', '/it/integrations', 'التكاملات', null, '{view}', 63),
  ('it.integrations.biometric', 'it', '/it/integrations/biometric', 'أجهزة البصمة', 'it.integrations', '{view,edit,execute}', 64),
  ('it.integrations.biometric.unmatched', 'it', '/it/integrations/biometric/unmatched', 'الأشخاص غير المطابقين', 'it.integrations', '{view}', 65),
  ('it.integrations.biometric.attendance-audit', 'it', '/it/integrations/biometric/attendance-audit', 'سجل تعديلات الحضور', 'it.integrations', '{view}', 66),
  ('it.integrations.attendance-manual', 'it', '/it/integrations/attendance-manual', 'الحضور اليدوي (تعطل البصمة)', 'it.integrations', '{view,execute}', 67),
  ('it.integrations.gps', 'it', '/it/integrations/gps', 'تتبع الشاحنات', 'it.integrations', '{view,edit,execute}', 68),
  ('it.integrations.gps-health', 'it', '/it/integrations/gps-health', 'سلامة تكامل GPS', 'it.integrations', '{view}', 69),
  ('it.integrations.hr-policy', 'it', '/it/integrations/hr-policy', 'سياسة الحضور والإجازات', 'it.integrations', '{view,edit}', 70),
  ('it.integrations.auto-deductions', 'it', '/it/integrations/auto-deductions', 'الاستقطاعات التلقائية', 'it.integrations', '{view,edit}', 71),
  ('it.integrations.advances', 'it', '/it/integrations/advances', 'السلف — الأنواع والسياسة', 'it.integrations', '{view,edit}', 72),
  ('it.integrations.live-tracking', 'it', '/it/integrations/live-tracking', 'البث المباشر — الإعدادات', 'it.integrations', '{view,edit}', 73),
  ('it.notification-policies', 'it', '/it/notification-policies', 'سياسات الإشعارات والانطلاقات', null, '{view,edit,delete}', 74),
  ('it.updates', 'it', '/it/updates', 'التحديثات والمراقبة', null, '{view,execute}', 75),
  ('it.archive', 'it', '/it/archive', 'الأرشيف', null, '{view,delete}', 76),
  ('it.central-garage-approvals', 'it', '/it/central-garage-approvals', 'موافقات تصفير خزانات الكراج', 'it.archive', '{view,decide}', 77),
  ('it.cold-archive', 'it', '/it/cold-archive', 'الأرشيف البارد', 'it.archive', '{view,create,decide,delete}', 78),
  ('it.data-retention', 'it', '/it/data-retention', 'الاحتفاظ بالبيانات', 'it.archive', '{view,edit,delete}', 79),
  ('it.console', 'it', '/it/console', 'Console — رصد الأخطاء', null, '{view}', 80),
  ('it.devops', 'it', '/it/devops', 'دليل التشغيل التقني', null, '{view}', 81),
  ('it.devops.git', 'it', '/it/devops/git', 'Git ورفع التحديثات', 'it.devops', '{view}', 82),
  ('it.devops.database', 'it', '/it/devops/database', 'قاعدة البيانات والترحيلات', 'it.devops', '{view}', 83),
  ('it.devops.tests', 'it', '/it/devops/tests', 'الاختبارات', 'it.devops', '{view}', 84),
  ('it.devops.hosting', 'it', '/it/devops/hosting', 'الاستضافة والبصمة في الإنتاج', 'it.devops', '{view}', 85),
  ('it.devops.status', 'it', '/it/devops/status', 'لوحة الحالة الحية', 'it.devops', '{view}', 86),
  ('it.platform-reset', 'it', '/it/platform-reset', 'التصفير', null, '{view,execute}', 87),
  ('it.manual-attendance', 'it', '/it/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 88),
  ('admin', 'admin', '/admin', 'الرئيسية', null, '{view}', 89),
  ('admin.reports', 'admin', '/admin/reports', 'التقارير', null, '{view}', 90),
  ('admin.announcements', 'admin', '/admin/announcements', 'التبليغات', null, '{view,create}', 91),
  ('admin.approvals', 'admin', '/admin/approvals', 'طلبات الموافقة', null, '{view,decide}', 92),
  ('admin.disbursements', 'admin', '/admin/disbursements', 'طلبات الصرف', null, '{view,decide}', 93),
  ('admin.approval-performance', 'admin', '/admin/approval-performance', 'أداء الموافقات', null, '{view}', 94),
  ('admin.procedures', 'admin', '/admin/procedures', 'الإجراءات', null, '{view,execute}', 95),
  ('admin.disclosures', 'admin', '/admin/disclosures', 'الكشوفات', null, '{view,decide}', 96),
  ('admin.company', 'admin', '/admin/company', 'بيانات الشركة', null, '{view}', 97),
  ('admin.manual-attendance', 'admin', '/admin/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 98),
  ('field-ops', 'field-ops', '/field-ops', 'الرئيسية', null, '{view}', 99),
  ('field-ops.requests', 'field-ops', '/field-ops/requests', 'طلبات فريقي', null, '{view,decide}', 100),
  ('field-ops.sectors', 'field-ops', '/field-ops/sectors', 'القواطع والمسؤولون', null, '{view}', 101),
  ('field-ops.reports', 'field-ops', '/field-ops/reports', 'التقارير', null, '{view}', 102),
  ('field-ops.notify', 'field-ops', '/field-ops/notify', 'التبليغ', null, '{view,create}', 103),
  ('field-ops.procedures', 'field-ops', '/field-ops/procedures', 'الإجراءات', null, '{view,execute}', 104),
  ('field-ops.my-requests', 'field-ops', '/field-ops/my-requests', 'طلباتي', null, '{view,create}', 105),
  ('field-ops.manual-attendance', 'field-ops', '/field-ops/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 106),
  ('admin-ops', 'admin-ops', '/admin-ops', 'الرئيسية', null, '{view}', 107),
  ('admin-ops.requests', 'admin-ops', '/admin-ops/requests', 'طلبات فريقي', null, '{view,create,decide}', 108),
  ('admin-ops.reports', 'admin-ops', '/admin-ops/reports', 'التقارير', null, '{view}', 109),
  ('admin-ops.notify', 'admin-ops', '/admin-ops/notify', 'التبليغ', null, '{view,create}', 110),
  ('admin-ops.procedures', 'admin-ops', '/admin-ops/procedures', 'الإجراءات', null, '{view,create,execute}', 111),
  ('admin-ops.disclosures', 'admin-ops', '/admin-ops/disclosures', 'الكشوفات', null, '{view,create,decide}', 112),
  ('admin-ops.contractors', 'admin-ops', '/admin-ops/contractors', 'متابعة المتعهدين والعمال', null, '{view,decide}', 113),
  ('admin-ops.my-requests', 'admin-ops', '/admin-ops/my-requests', 'طلباتي', null, '{view,create}', 114),
  ('admin-ops.manual-attendance', 'admin-ops', '/admin-ops/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 115),
  ('maintenance', 'maintenance', '/maintenance', 'الرئيسية', null, '{view}', 116),
  ('maintenance.purchases', 'maintenance', '/maintenance/purchases', 'مشتريات قطع الصيانة', null, '{view,create}', 117),
  ('maintenance.inventory', 'maintenance', '/maintenance/inventory', 'مخزون قطع الصيانة', null, '{view,create,edit}', 118),
  ('maintenance.vehicle-cases', 'maintenance', '/maintenance/vehicle-cases', 'صيانة الآليات', null, '{view,create,decide,execute}', 119),
  ('maintenance.employees', 'maintenance', '/maintenance/employees', 'الموظفون', null, '{view,edit}', 120),
  ('maintenance.requests', 'maintenance', '/maintenance/requests', 'الطلبات', null, '{view,create}', 121),
  ('maintenance.procedures', 'maintenance', '/maintenance/procedures', 'الإجراءات', null, '{view,create,execute}', 122),
  ('maintenance.archive', 'maintenance', '/maintenance/archive', 'أرشيف الصيانة', null, '{view,delete}', 123),
  ('maintenance.approvals', 'maintenance', '/maintenance/approvals', 'طلبات الموافقة', null, '{view}', 124),
  ('maintenance.manual-attendance', 'maintenance', '/maintenance/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 125),
  ('transfer-station', 'transfer-station', '/transfer-station', 'الرئيسية', null, '{view}', 126),
  ('transfer-station.weights', 'transfer-station', '/transfer-station/weights', 'الأوزان', null, '{view,create,execute}', 127),
  ('transfer-station.weights.log', 'transfer-station', '/transfer-station/weights/log', 'تسجيل الأوزان', 'transfer-station.weights', '{view,export}', 128),
  ('transfer-station.saksat', 'transfer-station', '/transfer-station/saksat', 'السكسات والنسافات الخارجة', null, '{view,create,export}', 129),
  ('transfer-station.carrier', 'transfer-station', '/transfer-station/carrier', 'ناقلات الحاويات المكبسية', null, '{view,create,export}', 130),
  ('transfer-station.vehicle-movements', 'transfer-station', '/transfer-station/vehicle-movements', 'حركة آليات المواقع', null, '{view,execute}', 131),
  ('transfer-station.employees', 'transfer-station', '/transfer-station/employees', 'الموظفون', null, '{view,edit}', 132),
  ('transfer-station.requests', 'transfer-station', '/transfer-station/requests', 'الطلبات', null, '{view,create}', 133),
  ('transfer-station.procedures', 'transfer-station', '/transfer-station/procedures', 'الإجراءات', null, '{view,create,execute}', 134),
  ('transfer-station.disclosures', 'transfer-station', '/transfer-station/disclosures', 'الكشوفات', null, '{view,create}', 135),
  ('transfer-station.fines', 'transfer-station', '/transfer-station/fines', 'الغرامات', null, '{view,create}', 136),
  ('transfer-station.archive', 'transfer-station', '/transfer-station/archive', 'أرشيف المحطة', null, '{view,delete}', 137),
  ('transfer-station.approvals', 'transfer-station', '/transfer-station/approvals', 'طلبات الموافقة', null, '{view}', 138),
  ('transfer-station.manual-attendance', 'transfer-station', '/transfer-station/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 139),
  ('executive', 'executive', '/executive', 'الرئيسية', null, '{view}', 140),
  ('executive.reports', 'executive', '/executive/reports', 'التقارير', null, '{view,export}', 141),
  ('executive.announcements', 'executive', '/executive/announcements', 'التبليغات', null, '{view,create}', 142),
  ('executive.approvals', 'executive', '/executive/approvals', 'طلبات الموافقة', null, '{view,decide}', 143),
  ('executive.procedures', 'executive', '/executive/procedures', 'الإجراءات', null, '{view,execute}', 144),
  ('executive.receivables', 'executive', '/executive/receivables', 'مستحقات الشركة', null, '{view,create,edit,execute}', 145),
  ('executive.gps-payments', 'executive', '/executive/gps-payments', 'تسديد مستحقات GPS', null, '{view,create,edit}', 146),
  ('executive.rewards', 'executive', '/executive/rewards', 'المكافآت', null, '{view,create}', 147),
  ('executive.letters', 'executive', '/executive/letters', 'كتب الشكر والتنبيه', null, '{view,create}', 148),
  ('executive.events', 'executive', '/executive/events', 'فعاليات الشركة', null, '{view,create}', 149),
  ('executive.behavior', 'executive', '/executive/behavior', 'تقارير سلوك الموظفين', null, '{view,export}', 150),
  ('executive.stop-hotspots', 'executive', '/executive/stop-hotspots', 'خريطة النفايات (بقع التوقف)', null, '{view}', 151),
  ('executive.attendance-edits', 'executive', '/executive/attendance-edits', 'تعديلات الحضور', null, '{view}', 152),
  ('executive.manual-attendance', 'executive', '/executive/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 153),
  ('deputy', 'deputy', '/deputy', 'الرئيسية', null, '{view}', 154),
  ('deputy.reports', 'deputy', '/deputy/reports', 'التقارير', null, '{view,export}', 155),
  ('deputy.announcements', 'deputy', '/deputy/announcements', 'التبليغات', null, '{view,create}', 156),
  ('deputy.statements', 'deputy', '/deputy/statements', 'الكشوفات', null, '{view,decide}', 157),
  ('deputy.deductions', 'deputy', '/deputy/deductions', 'مراجعة الاستقطاعات', null, '{view,decide,edit}', 158),
  ('deputy.rented-vehicles', 'deputy', '/deputy/rented-vehicles', 'الآليات المؤجرة', null, '{view,edit,decide}', 159),
  ('deputy.rented-tax', 'deputy', '/deputy/rented-tax', 'ضريبة الآليات المؤجرة', 'deputy.rented-vehicles', '{view,edit}', 160),
  ('deputy.overtime', 'deputy', '/deputy/overtime', 'الساعات الإضافية المدفوعة', null, '{view,decide,edit}', 161),
  ('deputy.attendance-edits', 'deputy', '/deputy/attendance-edits', 'تعديلات الحضور', null, '{view,create,execute}', 162),
  ('deputy.sector-supplies', 'deputy', '/deputy/sector-supplies', 'كتب مستلزمات القواطع', null, '{view,decide}', 163),
  ('deputy.station-folders', 'deputy', '/deputy/station-folders', 'فولدرات المحطة', null, '{view}', 164),
  ('deputy.data-analysis', 'deputy', '/deputy/data-analysis', 'تحليل البيانات', null, '{view}', 165),
  ('deputy.rewards', 'deputy', '/deputy/rewards', 'المكافآت', null, '{view,create}', 166),
  ('deputy.letters', 'deputy', '/deputy/letters', 'كتب الشكر والتنبيه', null, '{view,create}', 167),
  ('deputy.approvals', 'deputy', '/deputy/approvals', 'طلبات الموافقة', null, '{view,decide}', 168),
  ('deputy.procedures', 'deputy', '/deputy/procedures', 'الإجراءات', null, '{view,execute}', 169),
  ('deputy.behavior', 'deputy', '/deputy/behavior', 'تقارير سلوك الموظفين', null, '{view,export}', 170),
  ('deputy.stop-hotspots', 'deputy', '/deputy/stop-hotspots', 'خريطة النفايات (بقع التوقف)', null, '{view}', 171),
  ('deputy.manual-attendance', 'deputy', '/deputy/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 172),
  ('ops-room', 'ops-room', '/ops-room', 'الرئيسية', null, '{view}', 173),
  ('ops-room.operations-data', 'ops-room', '/ops-room/operations-data', 'بيانات وتقارير العمليات', null, '{view,edit,export}', 174),
  ('ops-room.station-daily', 'ops-room', '/ops-room/station-daily', 'التقرير اليومي للمحطة', null, '{view,create,export}', 175),
  ('ops-room.station-fleet', 'ops-room', '/ops-room/station-fleet', 'أسطول المحطة التحويلية', null, '{view,create,edit}', 176),
  ('ops-room.station-outbound', 'ops-room', '/ops-room/station-outbound', 'متابعة خروج آليات المحطة', null, '{view,execute}', 177),
  ('ops-room.vehicles-database', 'ops-room', '/ops-room/vehicles-database', 'قاعدة بيانات الآليات', null, '{view,create,edit,export}', 178),
  ('ops-room.vehicles-archive', 'ops-room', '/ops-room/vehicles-archive', 'أرشيف الآليات', null, '{view,delete}', 179),
  ('ops-room.gps', 'ops-room', '/ops-room/gps', 'بيانات أجهزة GPS', null, '{view,edit,execute,export}', 180),
  ('ops-room.gbs-containers', 'ops-room', '/ops-room/gbs-containers', 'مواقع الحاويات', null, '{view,edit}', 181),
  ('ops-room.attendance', 'ops-room', '/ops-room/attendance', 'الحضوريات', null, '{view,edit,decide,export}', 182),
  ('ops-room.rented-attendance', 'ops-room', '/ops-room/rented-attendance', 'حضوريات الآليات المؤجرة', null, '{view,edit,decide,export}', 183),
  ('ops-room.store', 'ops-room', '/ops-room/store', 'المخزن', null, '{view,create,edit,execute}', 184),
  ('ops-room.campaigns', 'ops-room', '/ops-room/campaigns', 'متابعة الحملات', null, '{view,create,export}', 185),
  ('ops-room.citizen-complaints', 'ops-room', '/ops-room/citizen-complaints', 'استقبال الشكاوى', null, '{view,execute,delete}', 186),
  ('ops-room.disclosures', 'ops-room', '/ops-room/disclosures', 'الكشوفات', null, '{view,create,decide}', 187),
  ('ops-room.advances', 'ops-room', '/ops-room/advances', 'السلف', null, '{view,create}', 188),
  ('ops-room.contractor-headcounts', 'ops-room', '/ops-room/contractor-headcounts', 'حضوريات العمال', null, '{view,decide}', 189),
  ('ops-room.contractor-proofs', 'ops-room', '/ops-room/contractor-proofs', 'إثباتات تواجد المتعهدين', null, '{view}', 190),
  ('ops-room.leaves', 'ops-room', '/ops-room/leaves', 'طلبات الإجازة', null, '{view,decide}', 191),
  ('ops-room.live-tracking', 'ops-room', '/ops-room/live-tracking', 'البث المباشر', null, '{view}', 192),
  ('ops-room.live-tracking.data', 'ops-room', '/ops-room/live-tracking/data', 'بيانات البث المباشر', null, '{view}', 193),
  ('ops-room.waste-map', 'ops-room', '/ops-room/waste-map', 'خريطة النفايات (بقع التوقف)', null, '{view,export}', 194),
  ('ops-room.map-planning', 'ops-room', '/ops-room/map-planning', 'محرّر الخريطة', null, '{view}', 195),
  ('ops-room.map-planning.table', 'ops-room', '/ops-room/map-planning/table', 'جدول الأزقة', 'ops-room.map-planning', '{view}', 196),
  ('ops-room.map-planning.visits', 'ops-room', '/ops-room/map-planning/visits', 'زيارات الأزقة', 'ops-room.map-planning', '{view}', 197),
  ('ops-room.map-planning.coverage', 'ops-room', '/ops-room/map-planning/coverage', 'تغطية الأزقة', 'ops-room.map-planning', '{view}', 198),
  ('ops-room.map-planning.plans', 'ops-room', '/ops-room/map-planning/plans', 'خطط الشركة', 'ops-room.map-planning', '{view,create,edit,execute,delete}', 199),
  ('ops-room.map-planning.vehicle-visits', 'ops-room', '/ops-room/map-planning/vehicle-visits', 'زيارات الآليات', 'ops-room.map-planning', '{view}', 200),
  ('ops-room.map-planning.grouped-report', 'ops-room', '/ops-room/map-planning/grouped-report', 'الأزقة المزارة (المعتمد)', 'ops-room.map-planning', '{view}', 201),
  ('ops-room.map-planning.import', 'ops-room', '/ops-room/map-planning/import', 'استيراد الخريطة', 'ops-room.map-planning', '{view}', 202),
  ('ops-room.approvals', 'ops-room', '/ops-room/approvals', 'طلبات الموافقة', null, '{view}', 203),
  ('ops-room.manual-attendance', 'ops-room', '/ops-room/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 204),
  ('ops-room-manager', 'ops-room-manager', '/ops-room-manager', 'الرئيسية', null, '{view}', 205),
  ('ops-room-manager.approvals', 'ops-room-manager', '/ops-room-manager/approvals', 'طلبات الموافقة', null, '{view,decide,export}', 206),
  ('ops-room-manager.fuel-reports', 'ops-room-manager', '/ops-room-manager/fuel-reports', 'تقارير الوقود', null, '{view,export}', 207),
  ('ops-room-manager.manual-attendance', 'ops-room-manager', '/ops-room-manager/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 208),
  ('complaints', 'complaints', '/complaints', 'الرئيسية', null, '{view}', 209),
  ('complaints.karrada-sector', 'complaints', '/complaints/karrada-sector', 'قاطع الكرادة', null, '{view,create,edit}', 210),
  ('complaints.zaafaraniya-sector', 'complaints', '/complaints/zaafaraniya-sector', 'قاطع الزعفرانية', null, '{view,create,edit}', 211),
  ('complaints.assignment', 'complaints', '/complaints/assignment', 'فرز وإسناد الشكاوى', null, '{view,create,edit}', 212),
  ('complaints.processing', 'complaints', '/complaints/processing', 'معالجة الشكاوى', null, '{view,decide,execute}', 213),
  ('complaints.templates', 'complaints', '/complaints/templates', 'القوالب', null, '{view,edit}', 214),
  ('complaints.data', 'complaints', '/complaints/data', 'بيانات الشكاوى', null, '{view,export}', 215),
  ('complaints.database', 'complaints', '/complaints/database', 'قاعدة بيانات الشكاوى', null, '{view,export}', 216),
  ('complaints.pages-contact-settings', 'complaints', '/complaints/pages-contact-settings', 'إعدادات الصفحات والتواصل', null, '{view,edit}', 217),
  ('complaints.archive', 'complaints', '/complaints/archive', 'أرشيف الشكاوى', null, '{view,execute,delete}', 218),
  ('complaints.technical-support', 'complaints', '/complaints/technical-support', 'الدعم الفني', null, '{view,create}', 219),
  ('complaints.guidance', 'complaints', '/complaints/guidance', 'دليل موظف الشكاوى', null, '{view}', 220),
  ('complaints.approvals', 'complaints', '/complaints/approvals', 'طلبات الموافقة', null, '{view}', 221),
  ('complaints.manual-attendance', 'complaints', '/complaints/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 222),
  ('media', 'media', '/media', 'الرئيسية', null, '{view}', 223),
  ('media.karrada-sector', 'media', '/media/karrada-sector', 'قاطع الكرادة', null, '{view,create}', 224),
  ('media.zaafaraniya-sector', 'media', '/media/zaafaraniya-sector', 'الزعفرانية', null, '{view,create}', 225),
  ('media.zaafaraniya-folder', 'media', '/media/zaafaraniya-folder', 'فولدر الزعفرانية', null, '{view,create,export}', 226),
  ('media.karrada-folder', 'media', '/media/karrada-folder', 'فولدر الكرادة', null, '{view,create,export}', 227),
  ('media.design-templates', 'media', '/media/design-templates', 'قوالب التصميم', null, '{view,create,edit,delete}', 228),
  ('media.designs', 'media', '/media/designs', 'التصاميم', null, '{view}', 229),
  ('media.archive', 'media', '/media/archive', 'الأرشيف', null, '{view,delete}', 230),
  ('media.approvals', 'media', '/media/approvals', 'طلبات الموافقة', null, '{view}', 231),
  ('media.manual-attendance', 'media', '/media/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 232),
  ('central-garage', 'central-garage', '/central-garage', 'الرئيسية', null, '{view}', 233),
  ('central-garage.drivers-dispatch', 'central-garage', '/central-garage/drivers-dispatch', 'انطلاقية السائقين', null, '{view,create,execute}', 234),
  ('central-garage.drivers', 'central-garage', '/central-garage/drivers', 'السائقون', null, '{view}', 235),
  ('central-garage.maintenance-coordination', 'central-garage', '/central-garage/maintenance-coordination', 'تنسيق حركات الصيانة', null, '{view,create,decide,execute}', 236),
  ('central-garage.vehicles-database', 'central-garage', '/central-garage/vehicles-database', 'قاعدة بيانات الآليات', null, '{view,create,edit}', 237),
  ('central-garage.fuel', 'central-garage', '/central-garage/fuel', 'الوقود', null, '{view,create}', 238),
  ('central-garage.fuel.gas-oil', 'central-garage', '/central-garage/fuel/gas-oil', 'الكاز', 'central-garage.fuel', '{view,create}', 239),
  ('central-garage.fuel.hydraulic', 'central-garage', '/central-garage/fuel/hydraulic', 'الهيدروليك', 'central-garage.fuel', '{view,create}', 240),
  ('central-garage.fuel.grease', 'central-garage', '/central-garage/fuel/grease', 'الدهن', 'central-garage.fuel', '{view,create}', 241),
  ('central-garage.fuel.c-oil', 'central-garage', '/central-garage/fuel/c-oil', 'C-Oil', 'central-garage.fuel', '{view,create}', 242),
  ('central-garage.employees', 'central-garage', '/central-garage/employees', 'الموظفون', null, '{view,edit}', 243),
  ('central-garage.requests', 'central-garage', '/central-garage/requests', 'الطلبات', null, '{view,create}', 244),
  ('central-garage.procedures', 'central-garage', '/central-garage/procedures', 'الإجراءات', null, '{view,create,execute}', 245),
  ('central-garage.disclosures', 'central-garage', '/central-garage/disclosures', 'الكشوفات', null, '{view,create}', 246),
  ('central-garage.reports', 'central-garage', '/central-garage/reports', 'تقارير الكراج', null, '{view,export}', 247),
  ('central-garage.archive', 'central-garage', '/central-garage/archive', 'الأرشيف', null, '{view,delete}', 248),
  ('central-garage.approvals', 'central-garage', '/central-garage/approvals', 'طلبات الموافقة', null, '{view}', 249),
  ('central-garage.manual-attendance', 'central-garage', '/central-garage/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 250),
  ('follow-up', 'follow-up', '/follow-up', 'الرئيسية', null, '{view}', 251),
  ('follow-up.containers', 'follow-up', '/follow-up/containers', 'متابعة الحاويات', null, '{view,edit}', 252),
  ('follow-up.workers', 'follow-up', '/follow-up/workers', 'متابعة العمال', null, '{view,edit}', 253),
  ('follow-up.approvals', 'follow-up', '/follow-up/approvals', 'طلبات الموافقة', null, '{view}', 254),
  ('follow-up.manual-attendance', 'follow-up', '/follow-up/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 255)
on conflict (key) do update set portal = excluded.portal, path = excluded.path, label = excluded.label, parent_key = excluded.parent_key, actions = excluded.actions, sort = excluded.sort;
-- لا تُحذف الوحدات الأخرى أو قواعدها أثناء تحديث الكتالوج.
insert into public.permission_portal_roles (portal, role) values
  ('employee', 'employee'),
  ('hr', 'hr_officer'),
  ('manager', 'department_manager'),
  ('finance', 'finance_officer'),
  ('it', 'it_admin'),
  ('admin', 'super_admin'),
  ('field-ops', 'field_ops'),
  ('admin-ops', 'admin_ops'),
  ('maintenance', 'maintenance'),
  ('transfer-station', 'transfer_station'),
  ('executive', 'executive_director'),
  ('deputy', 'deputy_director'),
  ('ops-room', 'ops_room'),
  ('ops-room-manager', 'ops_room_manager'),
  ('complaints', 'complaints_officer'),
  ('media', 'media_officer'),
  ('central-garage', 'central_garage_officer'),
  ('follow-up', 'follow_up')
on conflict (portal) do update set role = excluded.role;
-- <<catalog/>>

-- <<bindings>>  (مولَّد — لا يُحرَّر يدوياً: npx vite-node scripts/gen-permission-catalog.ts)
delete from public.permission_write_bindings;
insert into public.permission_write_bindings (fn, unit_key, action) values
  ('hr_employee_create', 'hr.employees', 'create'),
  ('hr_employee_terminate', 'hr.recruitment', 'execute'),
  ('hire_request_complete', 'hr.hire-requests', 'execute'),
  ('attendance_edit_hr_apply', 'hr.attendance-edits', 'decide'),
  ('platform_reset_request', 'it.platform-reset', 'execute'),
  ('platform_reset_cancel', 'it.platform-reset', 'execute'),
  ('supply_request_deliver', 'ops-room.store', 'execute'),
  ('advance_request_create', 'ops-room.advances', 'create'),
  ('ops_attendance_confirm', 'ops-room.attendance', 'decide'),
  ('ops_contractor_month_approve', 'ops-room.contractor-headcounts', 'decide'),
  ('map_plan_template_create', 'ops-room.map-planning.plans', 'create'),
  ('map_plan_template_update', 'ops-room.map-planning.plans', 'edit'),
  ('map_plan_assignment_create', 'ops-room.map-planning.plans', 'create'),
  ('map_plan_assignment_cancel', 'ops-room.map-planning.plans', 'delete'),
  ('map_plan_day_evaluate', 'ops-room.map-planning.plans', 'execute'),
  ('map_plan_day_exception_set', 'ops-room.map-planning.plans', 'edit'),
  ('advance_deliver', 'finance.advances', 'execute'),
  ('advance_settle_cash', 'finance.advances', 'execute'),
  ('finance_payroll_approve', 'finance.payroll', 'decide'),
  ('finance_payroll_adjust', 'finance.payroll', 'edit'),
  ('finance_payroll_reconcile', 'finance.payroll', 'execute'),
  ('finance_treasury_confirm', 'finance.budget', 'decide'),
  ('finance_contractor_wages_close', 'finance.contractor-wages', 'decide'),
  ('disbursement_decide', 'admin.disbursements', 'decide'),
  ('disbursement_pay', 'finance.disbursements', 'execute'),
  ('disbursement_resubmit', 'finance.disbursements', 'create'),
  ('attendance_manual_activate', 'it.integrations.attendance-manual', 'execute'),
  ('attendance_manual_deactivate', 'it.integrations.attendance-manual', 'execute'),
  ('cold_archive_package_create', 'it.cold-archive', 'create'),
  ('cold_archive_purge_request', 'it.cold-archive', 'delete'),
  ('cold_archive_purge_approve', 'it.cold-archive', 'decide'),
  ('cold_archive_purge_confirm', 'it.cold-archive', 'delete'),
  ('it_deduction_exemption_add', 'it.integrations.auto-deductions', 'edit'),
  ('garage_decide_tank_zero', 'it.central-garage-approvals', 'decide'),
  ('complaint_approve_report', 'complaints.processing', 'decide'),
  ('complaint_create_item_from_inbox', 'complaints.assignment', 'create'),
  ('complaint_batch_create_items_from_inbox', 'complaints.assignment', 'create'),
  ('complaint_start_assignment_ticket', 'manager.complaints', 'execute'),
  ('complaint_complete_assignment_ticket', 'manager.complaints', 'execute'),
  ('sector_confirm_vehicle_arrival', 'manager.vehicle-trips', 'execute'),
  ('sector_confirm_vehicle_site_return', 'manager.vehicle-trips', 'execute'),
  ('sector_submit_breakdown', 'manager.breakdown', 'create'),
  ('sector_support_request_create', 'manager.support', 'create'),
  ('garage_record_departure', 'central-garage.drivers-dispatch', 'execute'),
  ('garage_record_return', 'central-garage.drivers-dispatch', 'execute'),
  ('garage_record_shift_departure', 'central-garage.drivers-dispatch', 'execute'),
  ('garage_decide_maintenance_dispatch', 'central-garage.maintenance-coordination', 'decide'),
  ('station_confirm_vehicle_arrival', 'transfer-station.vehicle-movements', 'execute'),
  ('station_record_exit', 'transfer-station.vehicle-movements', 'execute'),
  ('maintenance_approve_readiness', 'maintenance.vehicle-cases', 'decide'),
  ('maintenance_complete_case', 'maintenance.vehicle-cases', 'execute'),
  ('maintenance_confirm_arrival', 'maintenance.vehicle-cases', 'execute'),
  ('maintenance_inventory_create', 'maintenance.inventory', 'create'),
  ('maintenance_purchase_create', 'maintenance.purchases', 'create'),
  ('media_template_create', 'media.design-templates', 'create'),
  ('rented_attendance_set_day', 'ops-room.rented-attendance', 'edit'),
  ('rented_discharge_save', 'ops-room.rented-attendance', 'edit'),
  ('rented_month_submit', 'ops-room.rented-attendance', 'decide'),
  ('rented_tax_save', 'deputy.rented-vehicles', 'edit'),
  ('rented_tax_clear', 'deputy.rented-vehicles', 'edit'),
  ('rented_month_decide_deputy', 'deputy.rented-vehicles', 'decide'),
  ('rented_salary_save', 'finance.rented-salaries', 'edit'),
  ('rented_month_pay', 'finance.rented-salaries', 'execute'),
  ('rented_rates_save', 'finance.rented-salaries', 'edit'),
  ('rented_vehicle_rate_save', 'finance.rented-salaries', 'edit'),
  ('rented_vehicle_rate_clear', 'finance.rented-salaries', 'edit'),
  ('rented_daily_rate_save', 'finance.rented-rates', 'edit'),
  ('rented_daily_rate_clear', 'finance.rented-rates', 'edit'),
  ('rented_day_units_set', 'ops-room.rented-attendance', 'edit'),
  ('rented_day_units_release', 'ops-room.rented-attendance', 'edit'),
  ('rented_sync_station_range', 'ops-room.rented-attendance', 'edit');
-- <<bindings/>>

do $wrap$
declare fn text;
begin
  foreach fn in array array[
    'map_plan_template_create','map_plan_template_update','map_plan_assignment_create',
    'map_plan_assignment_cancel','map_plan_day_evaluate','map_plan_day_exception_set'
  ] loop
    perform app.wrap_write_guard(fn);
  end loop;
end $wrap$;

-- ثبت أن كل كتابة جديدة داخل الحارس، ولها ربط بصلاحية متاحة.
do $permission_check$
declare v_bad text;
begin
  select string_agg(g.fn, ', ' order by g.fn) into v_bad
    from unnest(array[
      'map_plan_template_create','map_plan_template_update','map_plan_assignment_create',
      'map_plan_assignment_cancel','map_plan_day_evaluate','map_plan_day_exception_set'
    ]) g(fn)
   where not exists (select 1 from app.write_guard_audit() a where a.fn = g.fn and a.guarded)
      or not exists (select 1 from public.permission_write_bindings b where b.fn = g.fn);
  if v_bad is not null then raise exception 'MAP_PLAN_WRITE_GUARD_INCOMPLETE: %', v_bad; end if;

  select string_agg(b.fn || '→' || b.unit_key || ':' || b.action, ', ' order by b.fn) into v_bad
    from public.permission_write_bindings b
    join public.permission_units u on u.key = b.unit_key
   where b.fn like 'map_plan\_%' escape '\' and not (b.action = any(u.actions));
  if v_bad is not null then raise exception 'MAP_PLAN_PERMISSION_BINDING_INVALID: %', v_bad; end if;
end $permission_check$;

-- ─────────────────────────────────────────────────────────────────────────────
-- ⑬ التثبيت الآلي وشروط اكتمال الكتالوج
-- ─────────────────────────────────────────────────────────────────────────────
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'map-plan-daily-snapshot';
    perform cron.schedule('map-plan-daily-snapshot', '15 3 * * *',
                          'select app.map_plan_snapshot_pending(7)');
  else
    raise notice 'pg_cron غير متاح — لن تعمل لقطات الخطط اليومية الآلية حتى تفعيله';
  end if;
end $$;

select app.require_retention_catalog_complete();

do $catalog_check$
declare v_n integer; v_missing text;
begin
  select count(*) into v_n from app.data_retention_catalog()
   where table_name in ('map_plan_templates','map_plan_template_versions','map_plan_assignments',
                        'map_plan_daily_results','map_plan_daily_items')
     and not deletable and time_column is null;
  if v_n <> 5 then raise exception 'MAP_PLAN_RETENTION_CATALOG_INVALID: expected 5 locked tables, found %', v_n; end if;

  select string_agg(x.table_name, ', ' order by x.table_name) into v_missing
    from (values ('map_plan_templates'),('map_plan_template_versions'),('map_plan_assignments'),
                 ('map_plan_daily_results'),('map_plan_daily_items')) x(table_name)
   where not exists (select 1 from app.platform_reset_extra_tables() e
                      where e.category = 'reset_maps' and e.table_name = x.table_name);
  if v_missing is not null then raise exception 'MAP_PLAN_RESET_CATALOG_MISSING: %', v_missing; end if;
end $catalog_check$;

commit;
