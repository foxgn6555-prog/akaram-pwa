-- 20261222132700 — القالب متعدد الخطط، تفعيل خطة منفردة، ونطاق الأماكن غير المخططة
--
-- كل إصدار يحفظ عدة خطط مستقلة. التفعيل يشير إلى plan_id واحد داخل الإصدار
-- ويظل الإصدار والاسم والعناصر لقطة immutable. قائمة الأماكن غير المخططة تُبنى
-- من مخزون الخريطة فقط، ولا تقرأ زيارات GPS خارج الخطة.

begin;

-- ① ترقية الإصدارات القديمة إلى خطة واحدة، ثم إضافة مصفوفة الخطط للإصدارات الجديدة.
alter table public.map_plan_template_versions
  add column plans jsonb not null default '[]'::jsonb;

update public.map_plan_template_versions v
   set plans = jsonb_build_array(jsonb_build_object(
     'plan_id', gen_random_uuid(),
     'name', 'الخطة الأساسية',
     'plan_order', 1,
     'item_count', v.item_count,
     'items', v.items
   ));

alter table public.map_plan_template_versions
  add constraint map_plan_template_versions_plans_check
  check (jsonb_typeof(plans) = 'array' and jsonb_array_length(plans) between 1 and 50);

comment on column public.map_plan_template_versions.plans is
  'لقطة immutable لخطط القالب: plan_id + الاسم والترتيب وعناصر الشوارع/الأزقة؛ كل تفعيل يختار خطة واحدة.';

alter table public.map_plan_assignments
  add column plan_id uuid,
  add column plan_name_snapshot text;

update public.map_plan_assignments a
   set plan_id = (v.plans->0->>'plan_id')::uuid,
       plan_name_snapshot = v.plans->0->>'name'
  from public.map_plan_template_versions v
 where v.id = a.version_id;

-- أصلح القوالب القديمة التي حُفظ إصدارها الأول بينما بقي current_version عند الصفر.
update public.map_plan_templates t
   set current_version = coalesce((
     select max(v.version_no) from public.map_plan_template_versions v where v.template_id = t.id
   ), 0)
 where t.current_version = 0
   and exists (select 1 from public.map_plan_template_versions v where v.template_id = t.id);

alter table public.map_plan_assignments
  alter column plan_id set not null,
  alter column plan_name_snapshot set not null,
  add constraint map_plan_assignments_plan_name_check
    check (length(trim(plan_name_snapshot)) between 2 and 120);

create index map_plan_assignments_version_plan_idx
  on public.map_plan_assignments (version_id, plan_id, starts_on, ends_on);

comment on column public.map_plan_assignments.plan_id is
  'معرّف الخطة الوحيدة المختارة من مصفوفة الخطط في version_id؛ لا يعني تفعيل كامل القالب.';
comment on column public.map_plan_assignments.plan_name_snapshot is
  'اسم الخطة المثبت وقت التفعيل لعرضه في سجل الإسناد والتصدير.';

-- ② حفظ إصدار جديد متعدد الخطط. حدود الخادم: 1–50 خطة، وإجمالي 5000 مكان.
create or replace function app.map_plan_save_version_multi(
  p_template_id uuid,
  p_name text,
  p_description text,
  p_plans jsonb,
  p_create boolean
) returns table(template_id uuid, version_id uuid, version_no integer)
language plpgsql security definer set search_path = public, app as $$
declare
  v_actor uuid := auth.uid();
  v_template public.map_plan_templates%rowtype;
  v_version integer;
  v_plan jsonb;
  v_plan_items jsonb;
  v_plan_name text;
  v_plan_id uuid;
  v_plan_order integer := 0;
  v_plan_names text[] := '{}'::text[];
  v_input_count integer;
  v_resolved_count integer;
  v_duplicate_count integer;
  v_total_count integer := 0;
  v_resolved_items jsonb;
  v_flat_items jsonb := '[]'::jsonb;
  v_plans jsonb := '[]'::jsonb;
  v_version_id uuid;
begin
  perform public.map_require_editor();
  if v_actor is null then raise exception 'MAP_PLAN_AUTH_REQUIRED'; end if;
  if length(trim(coalesce(p_name,''))) not between 2 and 120 then
    raise exception 'MAP_PLAN_NAME_INVALID';
  end if;
  if p_plans is null or jsonb_typeof(p_plans) is distinct from 'array' then
    raise exception 'MAP_PLAN_PLANS_INVALID';
  end if;
  if jsonb_array_length(p_plans) < 1 or jsonb_array_length(p_plans) > 50 then
    raise exception 'MAP_PLAN_PLANS_LIMIT';
  end if;

  for v_plan in select value from jsonb_array_elements(p_plans) loop
    v_plan_order := v_plan_order + 1;
    if jsonb_typeof(v_plan) is distinct from 'object' then
      raise exception 'MAP_PLAN_PLAN_INVALID';
    end if;
    v_plan_name := trim(coalesce(v_plan->>'name',''));
    if length(v_plan_name) not between 2 and 120 then
      raise exception 'MAP_PLAN_PLAN_NAME_INVALID';
    end if;
    if lower(v_plan_name) = any(v_plan_names) then
      raise exception 'MAP_PLAN_PLAN_NAME_DUPLICATE';
    end if;
    v_plan_names := array_append(v_plan_names, lower(v_plan_name));
    v_plan_items := v_plan->'items';
    if v_plan_items is null or jsonb_typeof(v_plan_items) is distinct from 'array' then
      raise exception 'MAP_PLAN_ITEMS_INVALID';
    end if;
    v_input_count := jsonb_array_length(v_plan_items);
    if v_input_count < 1 then raise exception 'MAP_PLAN_ITEMS_LIMIT'; end if;
    v_total_count := v_total_count + v_input_count;
    if v_total_count > 5000 then raise exception 'MAP_PLAN_ITEMS_LIMIT'; end if;
    if exists (
      select 1 from jsonb_array_elements(v_plan_items) as x(item)
       where jsonb_typeof(x.item) is distinct from 'object'
          or coalesce(x.item->>'place_kind','') not in ('street','alley')
          or nullif(x.item->>'zone_id','') is null
          or nullif(x.item->>'place_id','') is null
    ) then raise exception 'MAP_PLAN_ITEMS_INVALID'; end if;

    select count(*) into v_duplicate_count from (
      select x.item->>'zone_id', x.item->>'place_kind', x.item->>'place_id'
        from jsonb_array_elements(v_plan_items) as x(item)
       group by x.item->>'zone_id', x.item->>'place_kind', x.item->>'place_id'
      having count(*) > 1
    ) d;
    if v_duplicate_count > 0 then raise exception 'MAP_PLAN_ITEMS_DUPLICATE'; end if;

    with input_items as (
      select ord::integer as item_order,
             (item->>'zone_id')::uuid as zone_id,
             item->>'place_kind' as place_kind,
             (item->>'place_id')::uuid as place_id
        from jsonb_array_elements(v_plan_items) with ordinality as x(item, ord)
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
      into v_resolved_count, v_resolved_items
      from resolved r;
    if v_resolved_count <> v_input_count then
      raise exception 'MAP_PLAN_PLACE_NOT_AVAILABLE: مكان غير موجود أو مؤرشف أو خارج نطاق الخدمة';
    end if;

    v_plan_id := gen_random_uuid();
    v_plans := v_plans || jsonb_build_array(jsonb_build_object(
      'plan_id', v_plan_id,
      'name', v_plan_name,
      'plan_order', v_plan_order,
      'item_count', v_resolved_count,
      'items', v_resolved_items
    ));
    v_flat_items := v_flat_items || v_resolved_items;
  end loop;

  if p_create then
    if p_template_id is not null then raise exception 'MAP_PLAN_TEMPLATE_ID_INVALID'; end if;
    insert into public.map_plan_templates(name, description, current_version, created_by, updated_by)
    values (trim(p_name), nullif(trim(coalesce(p_description,'')),''), 1, v_actor, v_actor)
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
    items, item_count, plans, created_by
  ) values (
    v_template.id, v_version, v_template.name, v_template.description,
    v_flat_items, v_total_count, v_plans, v_actor
  ) returning id into v_version_id;

  return query select v_template.id, v_version_id, v_version;
end $$;
revoke all on function app.map_plan_save_version_multi(uuid,text,text,jsonb,boolean) from public, anon, authenticated;

-- دوال الكتابة public مغطاة مسبقاً بحارس الصلاحيات/التكرار؛ نستبدل الأصل الداخلي فقط.
create or replace function app.map_plan_template_create__raw(
  p_name text, p_description text, p_items jsonb
) returns table(template_id uuid, version_id uuid, version_no integer)
language plpgsql security definer set search_path = public, app as $$
begin
  perform public.map_require_editor();
  return query select * from app.map_plan_save_version_multi(null, p_name, p_description, p_items, true);
end $$;

create or replace function app.map_plan_template_update__raw(
  p_template_id uuid, p_name text, p_description text, p_items jsonb
) returns table(template_id uuid, version_id uuid, version_no integer)
language plpgsql security definer set search_path = public, app as $$
begin
  perform public.map_require_editor();
  return query select * from app.map_plan_save_version_multi(p_template_id, p_name, p_description, p_items, false);
end $$;

revoke all on function app.map_plan_template_create__raw(text,text,jsonb),
  app.map_plan_template_update__raw(uuid,text,text,jsonb) from public, anon;
grant execute on function app.map_plan_template_create__raw(text,text,jsonb),
  app.map_plan_template_update__raw(uuid,text,text,jsonb) to authenticated;

-- ③ قائمة القوالب وتفاصيلها بصيغة خطط منفصلة (تبقى RPC القديمة للقراءة الخلفية).
create or replace function public.map_plan_templates_list_v2()
returns table(
  template_id uuid, name text, description text, current_version integer,
  version_id uuid, plan_count integer, item_count integer, zone_count integer, updated_at timestamptz
)
language plpgsql stable security definer set search_path = public, app as $$
begin
  perform public.map_require_reader();
  return query
  select t.id, t.name, t.description, t.current_version, v.id,
         jsonb_array_length(v.plans)::integer, v.item_count,
         (select count(distinct x.item->>'zone_id')::integer
            from jsonb_array_elements(v.items) as x(item)), t.updated_at
    from public.map_plan_templates t
    join public.map_plan_template_versions v
      on v.template_id = t.id and v.version_no = t.current_version
   where t.archived_at is null
   order by t.updated_at desc, t.name;
end $$;

create or replace function public.map_plan_template_get_v2(p_template_id uuid)
returns table(
  template_id uuid, name text, description text, version_id uuid,
  version_no integer, plans jsonb, item_count integer
)
language plpgsql stable security definer set search_path = public, app as $$
begin
  perform public.map_require_reader();
  return query
  select t.id, v.template_name_snapshot, v.description_snapshot, v.id,
         v.version_no,
         (select jsonb_agg(jsonb_build_object(
            'plan_id', p.plan->>'plan_id',
            'name', p.plan->>'name',
            'plan_order', coalesce((p.plan->>'plan_order')::integer, 0),
            'item_count', jsonb_array_length(p.plan->'items'),
            'zone_count', (select count(distinct i.item->>'zone_id')::integer
                            from jsonb_array_elements(p.plan->'items') as i(item)),
            'items', p.plan->'items'
          ) order by coalesce((p.plan->>'plan_order')::integer, 0))
            from jsonb_array_elements(v.plans) as p(plan)),
         v.item_count
    from public.map_plan_templates t
    join public.map_plan_template_versions v
      on v.template_id = t.id and v.version_no = t.current_version
   where t.id = p_template_id and t.archived_at is null;
end $$;

-- ④ التفعيل يختار plan_id من الإصدار الحالي؛ لا يفعّل عناصر بقية الخطط.
-- يحافظ الغلاف العام على اسم وسيط RPC القديم p_version_id، لكن قيمته هنا plan_id؛
-- يستخرج هذا الأصل version_id من لقطة الإصدار التي تحتوي الخطة المختارة.
create or replace function app.map_plan_assignment_create__raw(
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
  v_version_id uuid;
  v_plan_id uuid;
  v_plan_name text;
  v_plan_items jsonb;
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

  select v.id, v.template_id, (p.plan->>'plan_id')::uuid, p.plan->>'name', p.plan->'items'
    into v_version_id, v_template_id, v_plan_id, v_plan_name, v_plan_items
    from public.map_plan_template_versions v
    join public.map_plan_templates t on t.id = v.template_id
    cross join lateral jsonb_array_elements(v.plans) as p(plan)
   where p.plan->>'plan_id' = p_version_id::text and t.archived_at is null;
  if not found or jsonb_typeof(v_plan_items) is distinct from 'array'
     or jsonb_array_length(v_plan_items) < 1 then
    raise exception 'MAP_PLAN_PLAN_NOT_FOUND';
  end if;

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
    version_id, plan_id, plan_name_snapshot, starts_on, ends_on, assignee_type,
    vehicle_id, driver_employee_id, driver_external_id,
    assignee_name_snapshot, assignee_number_snapshot,
    vehicle_name_snapshot, vehicle_db_snapshot, created_by
  ) values (
    v_version_id, v_plan_id, v_plan_name, p_starts_on, p_ends_on, p_assignee_type,
    case when p_assignee_type = 'vehicle' then p_assignee_id end,
    case when p_assignee_type = 'employee_driver' then p_assignee_id end,
    case when p_assignee_type = 'external_driver' then p_assignee_id end,
    v_name, v_number, v_vehicle_name, v_vehicle_db, v_actor
  ) returning id into v_id;
  return v_id;
end $$;

revoke all on function app.map_plan_assignment_create__raw(uuid,text,uuid,date,date) from public, anon;
grant execute on function app.map_plan_assignment_create__raw(uuid,text,uuid,date,date) to authenticated;

create or replace function public.map_plan_assignments_list_v2()
returns table(
  assignment_id uuid, version_id uuid, plan_id uuid, plan_name text,
  template_id uuid, template_name text, version_no integer,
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
  select a.id, v.id, a.plan_id, a.plan_name_snapshot, v.template_id,
         v.template_name_snapshot, v.version_no,
         a.starts_on, a.ends_on, a.assignee_type,
         case a.assignee_type when 'vehicle' then a.vehicle_id
              when 'employee_driver' then a.driver_employee_id else a.driver_external_id end,
         a.assignee_name_snapshot, a.assignee_number_snapshot,
         a.vehicle_id, a.vehicle_name_snapshot, a.vehicle_db_snapshot,
         a.driver_employee_id, a.driver_external_id,
         a.status, a.cancelled_on, a.cancel_reason, a.created_at,
         jsonb_array_length(p.plan->'items')::integer
    from public.map_plan_assignments a
    join public.map_plan_template_versions v on v.id = a.version_id
    cross join lateral jsonb_array_elements(v.plans) as p(plan)
   where p.plan->>'plan_id' = a.plan_id::text
   order by a.starts_on desc, a.created_at desc
   limit 500;
end $$;

-- ⑤ أداء التفعيلات: الشوارع/الأزقة غير المدرجة من مخزون الخريطة فقط.
create or replace function public.map_plan_unplanned_places_get(
  p_assignment_id uuid, p_from date, p_to date
)
returns table(
  zone_id uuid, zone_code text, zone_name text, place_kind text,
  place_id uuid, place_code text, place_name text, mahalla_code text, street_kind text
)
language plpgsql stable security definer set search_path = public, app as $$
begin
  perform public.map_require_reader();
  if p_assignment_id is null or p_from is null or p_to is null or p_to < p_from
     or (p_to - p_from) > 366 then
    raise exception 'MAP_PLAN_REPORT_PERIOD_INVALID';
  end if;

  return query
  with target_zones as (
    select distinct (item.value->>'zone_id')::uuid as zone_id
      from public.map_plan_assignments selected
      join public.map_plan_template_versions version on version.id = selected.version_id
      cross join lateral jsonb_array_elements(version.plans) plan(value)
      cross join lateral jsonb_array_elements(plan.value->'items') item(value)
     where selected.id = p_assignment_id
       and plan.value->>'plan_id' = selected.plan_id::text
       and selected.starts_on <= p_to
       and least(selected.ends_on, coalesce(selected.cancelled_on - 1, selected.ends_on)) >= p_from
  ), active_assignments as (
    select a.id, a.version_id, a.plan_id
      from public.map_plan_assignments a
     where a.starts_on <= p_to
       and least(a.ends_on, coalesce(a.cancelled_on - 1, a.ends_on)) >= p_from
  ), planned_places as (
    select distinct
           (item.value->>'zone_id')::uuid as zone_id,
           item.value->>'place_kind' as place_kind,
           (item.value->>'place_id')::uuid as place_id
      from active_assignments a
      join public.map_plan_template_versions version on version.id = a.version_id
      cross join lateral jsonb_array_elements(version.plans) plan(value)
      cross join lateral jsonb_array_elements(plan.value->'items') item(value)
     where plan.value->>'plan_id' = a.plan_id::text
  ), candidate_places as (
    select s.zone_id, z.code as zone_code, z.name as zone_name,
           'street'::text as place_kind, s.id as place_id, s.code as place_code,
           s.name as place_name, null::text as mahalla_code, s.kind as street_kind
      from public.map_streets s
      join public.map_zones z on z.id = s.zone_id
     where s.status <> 'archived' and not s.out_of_scope
    union all
    select a.zone_id, z.code, z.name,
           'alley'::text, a.id, a.code, a.name, m.code, null::text
      from public.map_alleys a
      join public.map_zones z on z.id = a.zone_id
      left join public.map_mahallas m on m.id = a.mahalla_id
     where a.status <> 'archived' and not a.out_of_scope
  )
  select candidate.zone_id, candidate.zone_code, candidate.zone_name,
         candidate.place_kind, candidate.place_id, candidate.place_code,
         candidate.place_name, candidate.mahalla_code, candidate.street_kind
    from candidate_places candidate
    join target_zones target on target.zone_id = candidate.zone_id
   where not exists (
     select 1 from planned_places planned
      where planned.zone_id = candidate.zone_id
        and planned.place_kind = candidate.place_kind
        and planned.place_id = candidate.place_id
   )
   order by candidate.zone_code, candidate.mahalla_code nulls first,
            candidate.place_kind, candidate.place_code;
end $$;

revoke all on function public.map_plan_templates_list_v2(),
  public.map_plan_template_get_v2(uuid), public.map_plan_assignments_list_v2(),
  public.map_plan_unplanned_places_get(uuid,date,date) from public, anon;
grant execute on function public.map_plan_templates_list_v2(),
  public.map_plan_template_get_v2(uuid), public.map_plan_assignments_list_v2(),
  public.map_plan_unplanned_places_get(uuid,date,date) to authenticated;

-- ⑥ اللقطة اليومية تقرأ عناصر الخطة المختارة وحدها.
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
  select p.plan->'items' into v_items
    from public.map_plan_template_versions v
    cross join lateral jsonb_array_elements(v.plans) p(plan)
   where v.id = v_assignment.version_id
     and p.plan->>'plan_id' = v_assignment.plan_id::text;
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
  ('ops-room.map-planning.plans', 'ops-room', '/ops-room/map-planning/plans', 'خطط الشركة', 'ops-room.map-planning', '{view,create,edit,execute,export,delete}', 199),
  ('ops-room.map-planning.plans.activation', 'ops-room', '/ops-room/map-planning/plans/activation', 'تفعيل الخطط', 'ops-room.map-planning', '{view}', 200),
  ('ops-room.map-planning.plans.results', 'ops-room', '/ops-room/map-planning/plans/results', 'نتائج الخطط', 'ops-room.map-planning', '{view}', 201),
  ('ops-room.map-planning.vehicle-visits', 'ops-room', '/ops-room/map-planning/vehicle-visits', 'زيارات الآليات', 'ops-room.map-planning', '{view}', 202),
  ('ops-room.map-planning.grouped-report', 'ops-room', '/ops-room/map-planning/grouped-report', 'الأزقة المزارة (المعتمد)', 'ops-room.map-planning', '{view}', 203),
  ('ops-room.map-planning.import', 'ops-room', '/ops-room/map-planning/import', 'استيراد الخريطة', 'ops-room.map-planning', '{view}', 204),
  ('ops-room.approvals', 'ops-room', '/ops-room/approvals', 'طلبات الموافقة', null, '{view}', 205),
  ('ops-room.manual-attendance', 'ops-room', '/ops-room/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 206),
  ('ops-room-manager', 'ops-room-manager', '/ops-room-manager', 'الرئيسية', null, '{view}', 207),
  ('ops-room-manager.approvals', 'ops-room-manager', '/ops-room-manager/approvals', 'طلبات الموافقة', null, '{view,decide,export}', 208),
  ('ops-room-manager.fuel-reports', 'ops-room-manager', '/ops-room-manager/fuel-reports', 'تقارير الوقود', null, '{view,export}', 209),
  ('ops-room-manager.manual-attendance', 'ops-room-manager', '/ops-room-manager/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 210),
  ('complaints', 'complaints', '/complaints', 'الرئيسية', null, '{view}', 211),
  ('complaints.karrada-sector', 'complaints', '/complaints/karrada-sector', 'قاطع الكرادة', null, '{view,create,edit}', 212),
  ('complaints.zaafaraniya-sector', 'complaints', '/complaints/zaafaraniya-sector', 'قاطع الزعفرانية', null, '{view,create,edit}', 213),
  ('complaints.assignment', 'complaints', '/complaints/assignment', 'فرز وإسناد الشكاوى', null, '{view,create,edit}', 214),
  ('complaints.processing', 'complaints', '/complaints/processing', 'معالجة الشكاوى', null, '{view,decide,execute}', 215),
  ('complaints.templates', 'complaints', '/complaints/templates', 'القوالب', null, '{view,edit}', 216),
  ('complaints.data', 'complaints', '/complaints/data', 'بيانات الشكاوى', null, '{view,export}', 217),
  ('complaints.database', 'complaints', '/complaints/database', 'قاعدة بيانات الشكاوى', null, '{view,export}', 218),
  ('complaints.pages-contact-settings', 'complaints', '/complaints/pages-contact-settings', 'إعدادات الصفحات والتواصل', null, '{view,edit}', 219),
  ('complaints.archive', 'complaints', '/complaints/archive', 'أرشيف الشكاوى', null, '{view,execute,delete}', 220),
  ('complaints.technical-support', 'complaints', '/complaints/technical-support', 'الدعم الفني', null, '{view,create}', 221),
  ('complaints.guidance', 'complaints', '/complaints/guidance', 'دليل موظف الشكاوى', null, '{view}', 222),
  ('complaints.approvals', 'complaints', '/complaints/approvals', 'طلبات الموافقة', null, '{view}', 223),
  ('complaints.manual-attendance', 'complaints', '/complaints/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 224),
  ('media', 'media', '/media', 'الرئيسية', null, '{view}', 225),
  ('media.karrada-sector', 'media', '/media/karrada-sector', 'قاطع الكرادة', null, '{view,create}', 226),
  ('media.zaafaraniya-sector', 'media', '/media/zaafaraniya-sector', 'الزعفرانية', null, '{view,create}', 227),
  ('media.zaafaraniya-folder', 'media', '/media/zaafaraniya-folder', 'فولدر الزعفرانية', null, '{view,create,export}', 228),
  ('media.karrada-folder', 'media', '/media/karrada-folder', 'فولدر الكرادة', null, '{view,create,export}', 229),
  ('media.design-templates', 'media', '/media/design-templates', 'قوالب التصميم', null, '{view,create,edit,delete}', 230),
  ('media.designs', 'media', '/media/designs', 'التصاميم', null, '{view}', 231),
  ('media.archive', 'media', '/media/archive', 'الأرشيف', null, '{view,delete}', 232),
  ('media.approvals', 'media', '/media/approvals', 'طلبات الموافقة', null, '{view}', 233),
  ('media.manual-attendance', 'media', '/media/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 234),
  ('central-garage', 'central-garage', '/central-garage', 'الرئيسية', null, '{view}', 235),
  ('central-garage.drivers-dispatch', 'central-garage', '/central-garage/drivers-dispatch', 'انطلاقية السائقين', null, '{view,create,execute}', 236),
  ('central-garage.drivers', 'central-garage', '/central-garage/drivers', 'السائقون', null, '{view}', 237),
  ('central-garage.maintenance-coordination', 'central-garage', '/central-garage/maintenance-coordination', 'تنسيق حركات الصيانة', null, '{view,create,decide,execute}', 238),
  ('central-garage.vehicles-database', 'central-garage', '/central-garage/vehicles-database', 'قاعدة بيانات الآليات', null, '{view,create,edit}', 239),
  ('central-garage.fuel', 'central-garage', '/central-garage/fuel', 'الوقود', null, '{view,create}', 240),
  ('central-garage.fuel.gas-oil', 'central-garage', '/central-garage/fuel/gas-oil', 'الكاز', 'central-garage.fuel', '{view,create}', 241),
  ('central-garage.fuel.hydraulic', 'central-garage', '/central-garage/fuel/hydraulic', 'الهيدروليك', 'central-garage.fuel', '{view,create}', 242),
  ('central-garage.fuel.grease', 'central-garage', '/central-garage/fuel/grease', 'الدهن', 'central-garage.fuel', '{view,create}', 243),
  ('central-garage.fuel.c-oil', 'central-garage', '/central-garage/fuel/c-oil', 'C-Oil', 'central-garage.fuel', '{view,create}', 244),
  ('central-garage.employees', 'central-garage', '/central-garage/employees', 'الموظفون', null, '{view,edit}', 245),
  ('central-garage.requests', 'central-garage', '/central-garage/requests', 'الطلبات', null, '{view,create}', 246),
  ('central-garage.procedures', 'central-garage', '/central-garage/procedures', 'الإجراءات', null, '{view,create,execute}', 247),
  ('central-garage.disclosures', 'central-garage', '/central-garage/disclosures', 'الكشوفات', null, '{view,create}', 248),
  ('central-garage.reports', 'central-garage', '/central-garage/reports', 'تقارير الكراج', null, '{view,export}', 249),
  ('central-garage.archive', 'central-garage', '/central-garage/archive', 'الأرشيف', null, '{view,delete}', 250),
  ('central-garage.approvals', 'central-garage', '/central-garage/approvals', 'طلبات الموافقة', null, '{view}', 251),
  ('central-garage.manual-attendance', 'central-garage', '/central-garage/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 252),
  ('follow-up', 'follow-up', '/follow-up', 'الرئيسية', null, '{view}', 253),
  ('follow-up.containers', 'follow-up', '/follow-up/containers', 'متابعة الحاويات', null, '{view,edit}', 254),
  ('follow-up.workers', 'follow-up', '/follow-up/workers', 'متابعة العمال', null, '{view,edit}', 255),
  ('follow-up.approvals', 'follow-up', '/follow-up/approvals', 'طلبات الموافقة', null, '{view}', 256),
  ('follow-up.manual-attendance', 'follow-up', '/follow-up/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 257)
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

commit;
