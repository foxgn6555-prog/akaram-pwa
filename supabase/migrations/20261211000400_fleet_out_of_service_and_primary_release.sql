-- 00418: مرونة الأسطول — «خارج الخدمة» + فك إسناد السائق الأساسي بسبب
--
-- المشكلة المقيسة (2026-12-12):
--   الآلية ١٠٤ (DB 104) معطّلة فعلياً ولا تعمل منذ فترة، لكن لا يوجد في
--   `garage_vehicles` أي حقل يعبّر عن ذلك سوى `archived_at` (أرشفة نهائية).
--   فبقيت «سليمة» في نظر النظام، وبقي سائقها (سعد محمد كامل) مُسنداً إليها
--   بإسناد `primary` نشط (`ends_at is null`). ونتيجةً لذلك:
--     • إسناده إلى الآلية ٩٦ مرفوض: `FLEET_DRIVER_ALREADY_ASSIGNED`
--       من `app.guard_driver_shift_assignment` (شرط `v.archived_at is null`).
--     • فك إسناده مرفوض: `FLEET_PRIMARY_CANNOT_BE_REMOVED`
--       من `garage_end_vehicle_shift_assignment` (تحصر الفك في `backup`).
--   أي أن الحلقة مقفلة من الجهتين، والسائق مُجمَّد بلا مسار.
--
-- ما يفعله هذا الترحيل:
--   ١) حالة `out_of_service` على الآلية — تُنهي إسناداتها وتحرّر سائقها،
--      وتُبقيها في القاعدة (ليست أرشفة)، وقابلة للتراجع.
--   ٢) حارس الإسناد يتجاهل الآليات خارج الخدمة (كما يتجاهل المؤرشفة) —
--      فيصبح سائق الآلية المعطّلة حرّاً للإسناد على آلية أخرى في الشفت نفسه.
--   ٣) فك إسناد السائق **الأساسي** لمديري قاعدة الآليات، بقيود:
--        • السبب ≥ ١٠ أحرف.
--        • لا فكّ لشفت فيه انطلاقية مفتوحة (`GARAGE_SHIFT_IN_FIELD`).
--        • يُفرَّغ سائق الآلية الأساسي فوراً (`driver_name = 'بلا سائق'`)
--          حتى لا تبقى آلية نشطة تحمل اسماً بلا سجل إسناد.
--        • يُفتح عطل `sector_breakdowns` بصيغة `إصلاح بيانات: …` إن لم يوجد
--          عطل مفتوح، و`vehicle_maintenance_cases` لا تُمسّ.
--      ويُبقى الفكّ محظوراً على الآليات المؤرشفة وخارج الخدمة (خطأها مفهوماً
--      أوسع: `FLEET_VEHICLE_OFF_FLEET`).
--   ٤) الواجهة تقرأ الحالة عبر `garage_search_vehicles` و`garage_vehicles`.
--
-- ملاحظة تصميم: لا نُدخل أتمتة تربط `vehicle_maintenance_cases` بالحالة،
-- لأن الدخول إلى الصيانة يتطلّب انطلاقية مفتوحة؛ فتحرير السائق يبقى قراراً
-- صريحاً من مدير قاعدة الآليات (مع مسار «خارج الخدمة» المستقل).

-- ─────────────────────────────────────────────────────────────
-- ١) حالة الخروج من الخدمة
-- ─────────────────────────────────────────────────────────────
alter table public.garage_vehicles
  add column if not exists out_of_service_at timestamptz,
  add column if not exists out_of_service_reason text,
  add column if not exists out_of_service_by uuid;

comment on column public.garage_vehicles.out_of_service_at is
  '00418: متى خرجت الآلية من الخدمة (عطل/توقف طويل). null = في الخدمة. ليست أرشفة.';
comment on column public.garage_vehicles.out_of_service_reason is
  '00418: سبب الخروج من الخدمة كما أدخله مدير قاعدة الآليات.';
comment on column public.garage_vehicles.out_of_service_by is
  '00418: من أعلن خروج الآلية من الخدمة.';

create index if not exists idx_garage_vehicles_out_of_service
  on public.garage_vehicles (out_of_service_at)
  where out_of_service_at is not null;

-- ─────────────────────────────────────────────────────────────
-- ٢) حارس الإسناد: الآلية خارج الخدمة لا تُجمّد سائقها
--    (بقية المنطق كما هو حرفياً — التغيير سطر واحد: out_of_service_at)
-- ─────────────────────────────────────────────────────────────
create or replace function app.guard_driver_shift_assignment()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'app'
as $function$
declare other text;
begin
  if (new.driver_employee_id is null and new.driver_external_id is null) or new.ends_at is not null then return new; end if;
  select v.db_number into other
  from public.garage_vehicle_shift_assignments a join public.garage_vehicles v on v.id = a.vehicle_id
  where a.shift = new.shift and a.ends_at is null and a.vehicle_id <> new.vehicle_id
    and v.archived_at is null
    and v.out_of_service_at is null          -- 00418: آلية خارج الخدمة لا تحجز سائقها
    and ((new.driver_employee_id is not null and a.driver_employee_id = new.driver_employee_id) or (new.driver_external_id is not null and a.driver_external_id = new.driver_external_id))
  limit 1;
  if other is not null then raise exception 'FLEET_DRIVER_ALREADY_ASSIGNED' using detail = other; end if;
  if exists (select 1 from public.garage_vehicle_shift_assignments a
             where a.vehicle_id = new.vehicle_id and a.shift = new.shift and a.ends_at is null and a.driver_role <> new.driver_role and a.id <> new.id
               and ((new.driver_employee_id is not null and a.driver_employee_id = new.driver_employee_id) or (new.driver_external_id is not null and a.driver_external_id = new.driver_external_id)))
  then raise exception 'FLEET_DRIVER_DUPLICATE_IN_SHIFT'; end if;
  return new;
end$function$;

-- ─────────────────────────────────────────────────────────────
-- ٣) خارج الخدمة / العودة إلى الخدمة
-- ─────────────────────────────────────────────────────────────
create or replace function public.garage_set_out_of_service(p_vehicle_id uuid, p_reason text)
returns public.garage_vehicles
language plpgsql
security definer
set search_path to 'public', 'app'
as $function$
declare
  u uuid := app.require_fleet_master_actor();
  v public.garage_vehicles;
begin
  if length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'GARAGE_OUT_OF_SERVICE_REASON_REQUIRED'; end if;

  select * into v from public.garage_vehicles where id = p_vehicle_id and archived_at is null for update;
  if not found then raise exception 'GARAGE_VEHICLE_NOT_FOUND'; end if;
  if v.out_of_service_at is not null then raise exception 'GARAGE_VEHICLE_ALREADY_OUT_OF_SERVICE'; end if;

  update public.garage_vehicles
     set out_of_service_at = now(),
         out_of_service_reason = trim(p_reason),
         out_of_service_by = u
   where id = p_vehicle_id
  returning * into v;

  -- تحرير السائقين فوراً: الإسنادات تُنهى بالسبب فيعود السائق حرّاً للإسناد على آلية أخرى.
  update public.garage_vehicle_shift_assignments
     set ends_at = now(),
         change_reason = 'خروج الآلية من الخدمة: ' || trim(p_reason)
   where vehicle_id = p_vehicle_id and ends_at is null;

  -- المحرك القديم أيضاً، حتى لا يبقى سجل «سائق نشط» في المسار الثنائي.
  update public.garage_driver_assignments
     set ends_at = now(),
         change_reason = coalesce(change_reason, 'خروج الآلية من الخدمة: ' || trim(p_reason))
   where vehicle_id = p_vehicle_id and ends_at is null;

  -- الرأس يُفرَّغ: الآلية خارج الخدمة لا تحمل سائقاً نشطاً.
  update public.garage_vehicles
     set driver_name = 'بلا سائق',
         driver_employee_id = null,
         driver_external_id = null
   where id = p_vehicle_id
  returning * into v;

  return v;
end$function$;

create or replace function public.garage_return_to_service(p_vehicle_id uuid, p_reason text)
returns public.garage_vehicles
language plpgsql
security definer
set search_path to 'public', 'app'
as $function$
declare
  u uuid := app.require_fleet_master_actor();
  v public.garage_vehicles;
begin
  if length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'GARAGE_RETURN_TO_SERVICE_REASON_REQUIRED'; end if;

  select * into v from public.garage_vehicles where id = p_vehicle_id for update;
  if not found then raise exception 'GARAGE_VEHICLE_NOT_FOUND'; end if;
  if v.out_of_service_at is null then raise exception 'GARAGE_VEHICLE_NOT_OUT_OF_SERVICE'; end if;

  update public.garage_vehicles
     set out_of_service_at = null,
         out_of_service_reason = null,
         out_of_service_by = null
   where id = p_vehicle_id
  returning * into v;

  perform u;
  return v;
end$function$;

-- ─────────────────────────────────────────────────────────────
-- ٤) فك إسناد السائق الأساسي — بسبب، وبضوابط
--    (الاحتياطي يبقى على مساره القديم حرفياً)
-- ─────────────────────────────────────────────────────────────
create or replace function public.garage_end_vehicle_shift_assignment(p_assignment_id uuid, p_reason text)
returns public.garage_vehicle_shift_assignments
language plpgsql
security definer
set search_path to 'public', 'app'
as $function$
declare
  u uuid := app.require_fleet_master_actor();
  r public.garage_vehicle_shift_assignments;
  v public.garage_vehicles;
begin
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'GARAGE_SHIFT_ASSIGNMENT_INVALID'; end if;

  select * into r from public.garage_vehicle_shift_assignments where id = p_assignment_id and ends_at is null for update;
  if r.id is null then raise exception 'GARAGE_SHIFT_ASSIGNMENT_NOT_FOUND'; end if;

  if r.driver_role <> 'backup' then
    -- 00418: فك الأساسي مسموح لمدير قاعدة الآليات، بقيود لا تنفع بدونها.
    if length(trim(coalesce(p_reason, ''))) < 10 then raise exception 'FLEET_PRIMARY_RELEASE_REASON_REQUIRED'; end if;

    select * into v from public.garage_vehicles where id = r.vehicle_id for update;
    if v.archived_at is not null or v.out_of_service_at is not null then
      raise exception 'FLEET_VEHICLE_OFF_FLEET';
    end if;
    if exists (select 1 from public.garage_departures d
                where d.vehicle_id = r.vehicle_id and d.shift = r.shift and d.returned_at is null)
    then raise exception 'GARAGE_SHIFT_IN_FIELD'; end if;

    update public.garage_vehicle_shift_assignments
       set ends_at = now(), change_reason = trim(p_reason)
     where id = r.id
    returning * into r;

    -- الرأس يُفرَّغ فوراً: لا تبقى آلية نشطة تحمل سائقاً بلا سجل إسناد.
    update public.garage_vehicles
       set driver_name = 'بلا سائق',
           driver_employee_id = null,
           driver_external_id = null
     where id = v.id and shift = r.shift;

    -- أثر إداري في مسار الأعطال: من يُنهي إسناد سائق آلية نشطة يوثّق السبب
    -- في سجل يراه مسؤول القسم أيضاً، لا في سجل الإسناد وحده.
    if not exists (select 1 from public.sector_breakdowns b
                    where b.vehicle_id = v.id and b.status = 'logged' and b.archived_at is null)
    then
      insert into public.sector_breakdowns(manager_id, manager_name, shift, sectors, db_number,
                                           fault_type, notes, status, vehicle_id)
      values (u, 'قاعدة الآليات', v.shift, array[v.sector_id]::smallint[], v.db_number,
              'إصلاح بيانات: فك إسناد السائق الأساسي',
              'أُنهي إسناد السائق ' || coalesce(r.driver_name, '') || ' — السبب: ' || trim(p_reason),
              'logged', v.id);
    end if;

    return r;
  end if;

  if exists(select 1 from public.garage_departures d
             where d.vehicle_id = r.vehicle_id and d.shift = r.shift
               and d.returned_at is null and d.driver_role = 'backup')
  then raise exception 'GARAGE_SHIFT_IN_FIELD'; end if;

  update public.garage_vehicle_shift_assignments
     set ends_at = now(), change_reason = trim(p_reason)
   where id = r.id
  returning * into r;

  perform u;
  return r;
end$function$;

-- ─────────────────────────────────────────────────────────────
-- ٥) القراءة: الحالة تصل إلى الواجهة
--    `garage_search_vehicles` تُعاد بنفس الأعمدة القديمة + عمود الحالة،
--    لأن تغيير ترتيب أعمدة RETURNS TABLE يتطلّب DROP قبل CREATE.
-- ─────────────────────────────────────────────────────────────
drop function if exists public.garage_search_vehicles(text, smallint, text, integer, integer, boolean, text, uuid, text, text, text, text);

create or replace function public.garage_search_vehicles(
  p_search text default null,
  p_sector_id smallint default null,
  p_shift text default null,
  p_limit integer default 48,
  p_offset integer default 0,
  p_archived boolean default false,
  p_driver_state text default null,
  p_driver uuid default null,
  p_category text default null,
  p_ownership text default null,
  p_sort text default 'created',
  p_dir text default 'desc',
  p_service_state text default null
)
returns table(
  id uuid, vehicle_name text, db_number text, plate_number text, chassis_number text,
  image_path text, vehicle_category text, ownership_type text, lessor_name text,
  rental_contract_no text, rental_start_date date, rental_end_date date, model_year smallint,
  vehicle_color text, specifications text, shift text, driver_name text, sector_id smallint,
  area_name text, parent_sector text, created_at timestamptz, updated_at timestamptz,
  archived_at timestamptz, archived_by uuid, archive_reason text, total_count bigint,
  driver_employee_id uuid, driver_employee_number text, driver_has_biometric boolean,
  active_driver_count integer, extra_driver_names text, shift_name text,
  out_of_service_at timestamptz, out_of_service_reason text
)
language plpgsql
stable
security definer
set search_path to 'public', 'app'
as $function$
declare
  q text := trim(coalesce(p_search, ''));
  garage_parent text := app.current_garage_parent_sector();
begin
  if p_sort is null or p_sort not in ('created','db','sector','category','drivers','shift','updated') then
    raise exception 'GARAGE_SORT_INVALID';
  end if;
  if p_dir is null or lower(p_dir) not in ('asc','desc') then
    raise exception 'GARAGE_SORT_DIR_INVALID';
  end if;
  if auth.uid() is null or not app.has_role(array['central_garage_officer','ops_room','ops_room_manager','super_admin']) then
    raise exception 'GARAGE_FORBIDDEN';
  end if;
  if app.has_role(array['central_garage_officer']) and not app.has_role(array['ops_room','super_admin']) and garage_parent is null then
    raise exception 'GARAGE_PROFILE_NOT_CONFIGURED';
  end if;
  if p_shift is not null and not app.shift_code_valid(p_shift) then raise exception 'GARAGE_SHIFT_INVALID'; end if;
  if p_limit < 1 or p_limit > 100 or p_offset < 0 then raise exception 'GARAGE_PAGINATION_INVALID'; end if;
  if p_driver_state is not null and p_driver_state not in ('none','single','multi') then
    raise exception 'GARAGE_DRIVER_STATE_INVALID';
  end if;
  if p_ownership is not null and p_ownership not in ('owned','rented') then
    raise exception 'GARAGE_OWNERSHIP_INVALID';
  end if;
  if p_service_state is not null and p_service_state not in ('inservice','outofservice') then
    raise exception 'GARAGE_SERVICE_STATE_INVALID';
  end if;

  return query
  with counts as (
    select a.vehicle_id,
           count(*)::integer as n,
           (array_agg(a.driver_name order by a.starts_at desc))[2:] as rest_names
      from public.garage_driver_assignments a
     where a.ends_at is null
     group by a.vehicle_id
  )
  select v.id, v.vehicle_name, v.db_number, v.plate_number, v.chassis_number,
         v.image_path, v.vehicle_category, v.ownership_type, v.lessor_name,
         v.rental_contract_no, v.rental_start_date, v.rental_end_date, v.model_year,
         v.vehicle_color, v.specifications, v.shift, v.driver_name, v.sector_id,
         s.name, v.garage_parent_sector, v.created_at, v.updated_at,
         v.archived_at, v.archived_by, v.archive_reason, count(*) over(),
         v.driver_employee_id, e.employee_number, (e.biometric_pin is not null),
         coalesce(c.n, 0),
         case when coalesce(c.n, 0) > 1 then array_to_string(c.rest_names, ' · ') else null end,
         sh.name,
         v.out_of_service_at, v.out_of_service_reason
    from public.garage_vehicles v
    join public.sectors s on s.id = v.sector_id
    left join public.employees e on e.id = v.driver_employee_id
    left join public.hr_shifts sh on sh.code = v.shift
    left join counts c on c.vehicle_id = v.id
   where (case when p_archived then v.archived_at is not null else v.archived_at is null end)
     and (garage_parent is null or app.has_role(array['ops_room','super_admin']) or v.garage_parent_sector = garage_parent)
     and (p_sector_id is null or v.sector_id = p_sector_id)
     and (p_shift is null or v.shift = p_shift)
     and (p_category is null or v.vehicle_category = p_category)
     and (p_ownership is null or v.ownership_type = p_ownership)
     and (p_service_state is null
          or (p_service_state = 'inservice'   and v.out_of_service_at is null)
          or (p_service_state = 'outofservice' and v.out_of_service_at is not null))
     and (p_driver_state is null
          or (p_driver_state = 'none'   and coalesce(c.n, 0) = 0)
          or (p_driver_state = 'single' and coalesce(c.n, 0) = 1)
          or (p_driver_state = 'multi'  and coalesce(c.n, 0) > 1))
     and (p_driver is null or exists (
           select 1 from public.garage_driver_assignments a2
            where a2.vehicle_id = v.id and a2.ends_at is null and a2.driver_employee_id = p_driver))
     and (q = '' or v.db_number ilike '%'||q||'%' or v.vehicle_name ilike '%'||q||'%'
          or v.driver_name ilike '%'||q||'%' or v.plate_number ilike '%'||q||'%'
          or v.chassis_number ilike '%'||q||'%' or v.lessor_name ilike '%'||q||'%'
          or e.employee_number ilike '%'||q||'%')
   order by
     case when p_sort = 'created' then
       case when p_dir = 'asc' then case when p_archived then v.archived_at else v.created_at end end
     end asc nulls last,
     case when p_sort = 'created' then
       case when p_dir = 'desc' then case when p_archived then v.archived_at else v.created_at end end
     end desc nulls last,
     case when p_sort = 'updated' then case when p_dir = 'asc' then v.updated_at end end asc nulls last,
     case when p_sort = 'updated' then case when p_dir = 'desc' then v.updated_at end end desc nulls last,
     case when p_sort = 'db' then case when p_dir = 'asc' then lpad(regexp_replace(v.db_number, '\D', '', 'g'), 12, '0') end end asc nulls last,
     case when p_sort = 'db' then case when p_dir = 'desc' then lpad(regexp_replace(v.db_number, '\D', '', 'g'), 12, '0') end end desc nulls last,
     case when p_sort = 'sector' then case when p_dir = 'asc' then s.name end end asc nulls last,
     case when p_sort = 'sector' then case when p_dir = 'desc' then s.name end end desc nulls last,
     case when p_sort = 'category' then case when p_dir = 'asc' then v.vehicle_category end end asc nulls last,
     case when p_sort = 'category' then case when p_dir = 'desc' then v.vehicle_category end end desc nulls last,
     case when p_sort = 'shift' then case when p_dir = 'asc' then coalesce(sh.name, v.shift) end end asc nulls last,
     case when p_sort = 'shift' then case when p_dir = 'desc' then coalesce(sh.name, v.shift) end end desc nulls last,
     case when p_sort = 'drivers' then case when p_dir = 'asc' then coalesce(c.n, 0) end end asc nulls last,
     case when p_sort = 'drivers' then case when p_dir = 'desc' then coalesce(c.n, 0) end end desc nulls last,
     v.db_number
   limit p_limit offset p_offset;
end $function$;

revoke all on function public.garage_search_vehicles(text, smallint, text, integer, integer, boolean, text, uuid, text, text, text, text, text) from public;
grant execute on function public.garage_search_vehicles(text, smallint, text, integer, integer, boolean, text, uuid, text, text, text, text, text) to authenticated, service_role;
grant execute on function public.garage_set_out_of_service(uuid, text) to authenticated, service_role;
grant execute on function public.garage_return_to_service(uuid, text) to authenticated, service_role;

-- ─────────────────────────────────────────────────────────────
-- ٦) تتبع الإدارة الحالية (نفس الأسلوب المتبع في بقية الترحيلات)
-- ─────────────────────────────────────────────────────────────
comment on function public.garage_set_out_of_service(uuid, text) is
  '00418: إعلان آلية خارج الخدمة — تُنهى إسناداتها ويُفرَّغ سائقها فوراً (ليست أرشفة).';
comment on function public.garage_return_to_service(uuid, text) is
  '00418: إعادة آلية إلى الخدمة بعد إصلاحها.';
comment on function public.garage_end_vehicle_shift_assignment(uuid, text) is
  '00252/00418: إنهاء إسناد. الاحتياطي: سبب ≥3. الأساسي: سبب ≥10، لا انطلاقية مفتوحة، ويُفرَّغ رأس الآلية.';
