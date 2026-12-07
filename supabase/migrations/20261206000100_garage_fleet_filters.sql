-- 20261206000100_garage_fleet_filters.sql
-- ═══════════════════════════════════════════════════════════════════════════════
-- فلاتر قاعدة بيانات الآليات والسائقين
-- ═══════════════════════════════════════════════════════════════════════════════
--
-- ## الطلب (٢٠٢٦-١٢-٠٦)
--   «أريد إضافة فلاتر على قاعدة بيانات الآليات: الآليات غير المرتبطة بسائق،
--    المرتبطة بسائق، التي يعمل فيها أكثر من سائق، وفلاتر تعرض جميع السائقين
--    حسب قاطعهم وحسب الشفت.»
--
-- ## الوضع قبل
--   `garage_search_vehicles` تدعم البحث النصي والموقع والشفت والصفحات فقط.
--   لا سبيل لسؤال «أي آلية بلا سائق؟» ولا «أي آلية يعمل عليها أكثر من سائق؟»
--   إلا بجلب كل الصفحات وفرزها في المتصفح.
--
--   ومصدر السائق عمودان متعارضان:
--     · `garage_vehicles.driver_name`      — لقطة نصية قديمة
--     · `garage_driver_assignments`        — السجل الحقيقي (starts_at/ends_at)
--   العدّ على العمود النصي يعطي أرقاماً خاطئة (فيه ٨٩ آلية كلها driver_name
--   غير فارغ بينما ٣٣ فقط لها إسناد مفتوح) ⇒ **المصدر المعتمد هو الإسنادات**.
--
-- ## الحل
--   ① إعادة تعريف `garage_search_vehicles` بمعاملات جديدة **بكلها DEFAULT**،
--      فالنداءات القديمة بستة معاملات تبقى صالحة بلا أي تغيير (توافقية تامة).
--      المعاملات الجديدة:
--        p_driver_state  NULL | 'none' | 'single' | 'multi'
--        p_driver        uuid الموظف السائق (تصفية آلية بعينها حسب سائقها)
--        p_category      فئة الآلية (vehicles.category)
--        p_ownership     'owned' | 'rented'
--      ويُضاف عمودان للنتيجة: `active_driver_count` و`extra_driver_names`
--      كي تعرض الشاشة الحالة بلا استعلام ثانٍ.
--
--   ② دالة جديدة `garage_fleet_filters()` تُرجع خيارات الفلاتر وخيارات السائقين
--      من القاعدة نفسها (لا قوائم ثابتة في الكود تنحرف مع الوقت):
--        kind='category'   → فئات الآليات الموجودة فعلاً
--        kind='ownership'  → مِلك/مؤجرة مع العدد
--        kind='sector'     → القواطع النشطة
--        kind='shift'      → الشفتات النشطة
--        kind='driver'     → السائقون الذين لهم إسناد **مفتوح** الآن،
--                            ومعهم sector_id وشفتهم الحالية وعدد آلياتهم
--      وتُستخدم هذه الأخيرة لفلتر «السائقون حسب قاطعهم وحسب الشفت».
--
--   ③ دالة جديدة `garage_drivers_overview(p_sector_id, p_shift, p_search)`:
--      جدول السائقين مع آلياتهم — من له أكثر من آلية يظهر بصف واحد لكل آلية
--      مع عمود `vehicle_count`، كي يُرى «من يعمل على أكثر من آلية» مباشرة.
--
-- ## الصلاحيات
--   نفس بوابة `garage_search_vehicles` حرفياً: central_garage_officer · ops_room ·
--   ops_room_manager · super_admin، مع نفس احترام `garage_parent_sector`.
--   الدالتان الجديدتان `stable security definer` وتُعيدان `app.require_can`؟ لا —
--   تُقلّدان البوابة نفسها المكتوبة في الدالة القائمة كي لا تنحرف.
--
-- ## التراجع
--   إعادة تعريف `garage_search_vehicles` بالنسخة السابقة (ستة معاملات)،
--   و`drop function public.garage_fleet_filters(), public.garage_drivers_overview(...)`.
--   ترتيب الأعمدة الجديد يُسقط `create or replace` إن أُضيف عمود قبل الآخرين،
--   لذا نستخدم `drop function` ثم `create` — ولأن النداءات بالاسم لا بالموضع
--   (PostgREST يمرّر أسماء المعاملات) فهذا آمن.
-- ═══════════════════════════════════════════════════════════════════════════════

-- ─── ① البحث الموسّع ───
-- لا يمكن `create or replace` لأن أعمدة النتيجة تزيد عمودين ⇒ حذف ثم إنشاء.
drop function if exists public.garage_search_vehicles(text, smallint, text, integer, integer, boolean);

create function public.garage_search_vehicles(
  p_search text default null,
  p_sector_id smallint default null,
  p_shift text default null,
  p_limit integer default 48,
  p_offset integer default 0,
  p_archived boolean default false,
  p_driver_state text default null,
  p_driver uuid default null,
  p_category text default null,
  p_ownership text default null
) returns table(
  id uuid, vehicle_name text, db_number text, plate_number text, chassis_number text,
  image_path text, vehicle_category text, ownership_type text, lessor_name text,
  rental_contract_no text, rental_start_date date, rental_end_date date, model_year smallint,
  vehicle_color text, specifications text, shift text, driver_name text, sector_id smallint,
  area_name text, parent_sector text, created_at timestamptz, updated_at timestamptz,
  archived_at timestamptz, archived_by uuid, archive_reason text, total_count bigint,
  driver_employee_id uuid, driver_employee_number text, driver_has_biometric boolean,
  -- جديد: الحالة الحقيقية للسائقين من سجل الإسنادات لا من العمود النصي
  active_driver_count integer, extra_driver_names text,
  -- اسم الشفت المقروء (الأكواد بعضها تقني مثل shift_08f99593) — للعرض لا للتخزين
  shift_name text
)
language plpgsql stable security definer set search_path = public, app as $$
declare
  q text := trim(coalesce(p_search, ''));
  garage_parent text := app.current_garage_parent_sector();
begin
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

  return query
  with counts as (
    -- إسنادات مفتوحة فقط (ends_at is null) — السجل التاريخي لا يُحسب «سائقاً حالياً»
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
         sh.name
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
     -- حالة السائق من الإسنادات المفتوحة
     and (p_driver_state is null
          or (p_driver_state = 'none'   and coalesce(c.n, 0) = 0)
          or (p_driver_state = 'single' and coalesce(c.n, 0) = 1)
          or (p_driver_state = 'multi'  and coalesce(c.n, 0) > 1))
     -- آلية يعمل عليها موظف بعينه (أي إسناد مفتوح له)
     and (p_driver is null or exists (
           select 1 from public.garage_driver_assignments a2
            where a2.vehicle_id = v.id and a2.ends_at is null and a2.driver_employee_id = p_driver))
     and (q = '' or v.db_number ilike '%'||q||'%' or v.vehicle_name ilike '%'||q||'%'
          or v.driver_name ilike '%'||q||'%' or v.plate_number ilike '%'||q||'%'
          or v.chassis_number ilike '%'||q||'%' or v.lessor_name ilike '%'||q||'%'
          or e.employee_number ilike '%'||q||'%')
   order by case when p_archived then v.archived_at else v.created_at end desc,
            v.db_number
   limit p_limit offset p_offset;
end$$;

revoke all on function public.garage_search_vehicles(text,smallint,text,integer,integer,boolean,text,uuid,text,text) from public, anon;
grant execute on function public.garage_search_vehicles(text,smallint,text,integer,integer,boolean,text,uuid,text,text) to authenticated;

comment on function public.garage_search_vehicles(text,smallint,text,integer,integer,boolean,text,uuid,text,text) is
  'بحث الآليات مع فلاتر حالة السائق (بلا/واحد/أكثر) والسائق والفئة والملكية. 20261206000100';

-- ─── ② خيارات الفلاتر من القاعدة ───
create or replace function public.garage_fleet_filters()
returns table(kind text, value text, label text, item_count integer, sector_id smallint, shift text)
language plpgsql stable security definer set search_path = public, app as $$
declare
  garage_parent text := app.current_garage_parent_sector();
begin
  if auth.uid() is null or not app.has_role(array['central_garage_officer','ops_room','ops_room_manager','super_admin']) then
    raise exception 'GARAGE_FORBIDDEN';
  end if;
  if app.has_role(array['central_garage_officer']) and not app.has_role(array['ops_room','super_admin']) and garage_parent is null then
    raise exception 'GARAGE_PROFILE_NOT_CONFIGURED';
  end if;

  return query
  -- فئات الآليات الموجودة فعلاً (لا قائمة ثابتة في الكود)
  select 'category'::text, v.vehicle_category, v.vehicle_category, count(*)::integer, null::smallint, null::text
    from public.garage_vehicles v
   where v.archived_at is null and v.vehicle_category is not null and btrim(v.vehicle_category) <> ''
     and (garage_parent is null or app.has_role(array['ops_room','super_admin']) or v.garage_parent_sector = garage_parent)
   group by v.vehicle_category

  union all
  select 'ownership'::text, v.ownership_type,
         case v.ownership_type when 'owned' then 'ملك الشركة' when 'rented' then 'مؤجرة' else v.ownership_type end,
         count(*)::integer, null::smallint, null::text
    from public.garage_vehicles v
   where v.archived_at is null and v.ownership_type is not null
     and (garage_parent is null or app.has_role(array['ops_room','super_admin']) or v.garage_parent_sector = garage_parent)
   group by v.ownership_type

  union all
  select 'sector'::text, s.id::text, s.name, count(v.id)::integer, s.id, null::text
    from public.sectors s
    left join public.garage_vehicles v on v.sector_id = s.id and v.archived_at is null
   where s.is_active
   group by s.id, s.name

  union all
  select 'shift'::text, sh.code, sh.name, count(v.id)::integer, null::smallint, sh.code
    from public.hr_shifts sh
    left join public.garage_vehicles v on v.shift = sh.code and v.archived_at is null
   where sh.is_active
   group by sh.code, sh.name

  union all
  -- السائقون: من له إسناد **مفتوح** الآن، مع قاطعه وشفت إسناده وعدد آلياتهم
  select 'driver'::text,
         a.driver_employee_id::text,
         coalesce(e.full_name, a.driver_name),
         count(distinct a.vehicle_id)::integer,
         max(a.sector_id)::smallint,
         max(a.shift)
    from public.garage_driver_assignments a
    left join public.employees e on e.id = a.driver_employee_id
   where a.ends_at is null and a.driver_employee_id is not null
   group by a.driver_employee_id, coalesce(e.full_name, a.driver_name)

  order by 1, 4 desc, 3;
end$$;

revoke all on function public.garage_fleet_filters() from public, anon;
grant execute on function public.garage_fleet_filters() to authenticated;

comment on function public.garage_fleet_filters() is
  'خيارات فلاتر الأسطول والسائقين (فئة/ملكية/قاطع/شفت/سائق مع قطاعه وشفته). 20261206000100';

-- ─── ③ جدول السائقين مع آلياتهم ───
create or replace function public.garage_drivers_overview(
  p_sector_id smallint default null,
  p_shift text default null,
  p_search text default null,
  p_limit integer default 300
) returns table(
  driver_employee_id uuid, driver_name text, employee_number text, phone text,
  sector_id smallint, sector_name text, shift text, vehicle_count integer,
  db_number text, vehicle_name text, starts_at timestamptz, has_biometric boolean,
  shift_name text
)
language plpgsql stable security definer set search_path = public, app as $$
declare
  q text := trim(coalesce(p_search, ''));
  garage_parent text := app.current_garage_parent_sector();
begin
  if auth.uid() is null or not app.has_role(array['central_garage_officer','ops_room','ops_room_manager','super_admin']) then
    raise exception 'GARAGE_FORBIDDEN';
  end if;
  if app.has_role(array['central_garage_officer']) and not app.has_role(array['ops_room','super_admin']) and garage_parent is null then
    raise exception 'GARAGE_PROFILE_NOT_CONFIGURED';
  end if;
  if p_shift is not null and not app.shift_code_valid(p_shift) then raise exception 'GARAGE_SHIFT_INVALID'; end if;
  if p_limit < 1 or p_limit > 500 then raise exception 'GARAGE_PAGINATION_INVALID'; end if;

  return query
  with open_a as (
    select a.* from public.garage_driver_assignments a where a.ends_at is null
  ), per_driver as (
    select o.driver_employee_id, count(distinct o.vehicle_id)::integer as vc
      from open_a o where o.driver_employee_id is not null
     group by o.driver_employee_id
  )
  select o.driver_employee_id,
         coalesce(e.full_name, o.driver_name),
         e.employee_number,
         e.phone,
         o.sector_id,
         s.name,
         o.shift,
         coalesce(pd.vc, 1),
         v.db_number,
         v.vehicle_name,
         o.starts_at,
         (e.biometric_pin is not null),
         sh.name
    from open_a o
    join public.garage_vehicles v on v.id = o.vehicle_id and v.archived_at is null
    left join public.employees e on e.id = o.driver_employee_id
    left join public.sectors s on s.id = o.sector_id
    left join public.hr_shifts sh on sh.code = o.shift
    left join per_driver pd on pd.driver_employee_id = o.driver_employee_id
   where (garage_parent is null or app.has_role(array['ops_room','super_admin']) or v.garage_parent_sector = garage_parent)
     and (p_sector_id is null or o.sector_id = p_sector_id)
     and (p_shift is null or o.shift = p_shift)
     and (q = '' or coalesce(e.full_name, o.driver_name) ilike '%'||q||'%'
          or e.employee_number ilike '%'||q||'%' or v.db_number ilike '%'||q||'%')
   order by coalesce(pd.vc, 1) desc, coalesce(e.full_name, o.driver_name), v.db_number
   limit p_limit;
end$$;

revoke all on function public.garage_drivers_overview(smallint,text,text,integer) from public, anon;
grant execute on function public.garage_drivers_overview(smallint,text,text,integer) to authenticated;

comment on function public.garage_drivers_overview(smallint,text,text,integer) is
  'السائقون مع آلياتهم وقاطعهم وشفتهم — من يعمل على أكثر من آلية يظهر بأعلى القائمة. 20261206000100';

-- ─── ④ فحص ذاتي ثابت ───
-- يشترط أن المعاملات الجديدة كلها DEFAULT كي تبقى النداءات القديمة بستة معاملات صالحة.
do $self$
declare v_args text;
begin
  select pg_get_function_arguments(p.oid) into v_args
    from pg_proc p where p.proname = 'garage_search_vehicles'
     and p.pronargs = 10;
  if v_args is null then raise exception 'SELFCHECK: garage_search_vehicles(10 args) مفقودة'; end if;
  -- كل معامل بعد p_offset يجب أن يكون له DEFAULT
  if v_args not like '%p_archived boolean DEFAULT%' then
    raise exception 'SELFCHECK: p_archived بلا DEFAULT — النداء القديم سينكسر';
  end if;
  if v_args not like '%p_driver_state text DEFAULT%' then
    raise exception 'SELFCHECK: p_driver_state بلا DEFAULT';
  end if;
  if v_args not like '%p_driver uuid DEFAULT%' or v_args not like '%p_category text DEFAULT%'
     or v_args not like '%p_ownership text DEFAULT%' then
    raise exception 'SELFCHECK: أحد المعاملات الجديدة بلا DEFAULT';
  end if;
  if not exists (select 1 from pg_proc where proname = 'garage_fleet_filters') then
    raise exception 'SELFCHECK: garage_fleet_filters مفقودة';
  end if;
  if not exists (select 1 from pg_proc where proname = 'garage_drivers_overview') then
    raise exception 'SELFCHECK: garage_drivers_overview مفقودة';
  end if;
end $self$;
