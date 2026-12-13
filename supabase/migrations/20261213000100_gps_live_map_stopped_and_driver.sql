-- 00419: الخريطة الحية — مدة توقف لحظية + سائق حقيقي + حالة الإشارة
--
-- الطلب: عند الضغط على آلية في الخريطة تظهر «متوقفة منذ ٣٠ دقيقة»، واسم سائقها
-- إن كان مرتبطاً فعلاً. **بلا أي تخزين جديد**: تُحسب الحالة في لحظة القراءة من
-- `gps_device_position_history` (الذي يُحتفَظ به ٣٦ ساعة — وهو كافٍ تماماً لهذا).
--
-- ما كان معطلاً قبل هذا الترحيل (مقيس على الإنتاج):
--   • gps_lvn_live_map تقرأ coalesce(dep.driver_name, d.driver_name)
--     و`gps_devices.driver_name` = "-" لـ٢٣٧ جهاز من ٢٣٧ ⇒ لا سائق يظهر أبداً،
--     بينما `garage_vehicles.driver_name` يحمل الاسم الحقيقي.
--   • لا عمود زمني يسمح بمعرفة «متى بدأ التوقف».
--
-- القواعد:
--   ١) stopped_since = آخر لحظة كانت فيها السرعة > 0 (من السجل).
--      تُعرض فقط إن كانت الإشارة حديثة (≤ ١٠ دقائق) — جهاز مطفأ لا يُقال عنه
--      «متوقف»: يظهر بدلاً منه «آخر إشارة قبل N».
--   ٢) driver_name من الانطلاقية أولاً، ثم من قاعدة الآليات إن كان مرتبطاً
--      بموظف فعلاً، ثم من المزوّد إن كان نصاً حقيقياً. النصوص البديلة
--      ('-', 'غير مسنَد') لا تُعرض أبداً — driver_name يرجع null.
--   ٣) driver_linked = هل يوجد ربط موظف حقيقي؟ الواجهة تعرض «غير مرتبط بسائق»
--      بصدق بدل ادّعاء وجود سائق.
--   ٤) الأعمدة القديمة تبقى بترتيبها نفسه (إضافة في الذيل فقط) حتى لا تنكسر
--      أي قراءة قائمة — الترحيل الإضافي لا يغيّر الأعمدة الـ20 السابقة.
--
-- لماذا DROP لا CREATE OR REPLACE: قياس على الإنتاج أعطى
--   ERROR 42P13: cannot change return type of existing function
-- لأن إضافة عمودين إلى RETURNS TABLE تغيّر نوع الصف المُعاد. وقبل الحذف
-- تحققنا بـpg_depend أن **لا** view/function/trigger يعتمد على الدالة (٠ صفوف)،
-- فالحذف آمن وليس تخريباً.

drop function if exists public.gps_lvn_live_map();

create function public.gps_lvn_live_map()
returns table(
  device_id uuid,
  device_name text,
  external_id text,
  latitude double precision,
  longitude double precision,
  speed double precision,
  course double precision,
  address text,
  fix_time timestamptz,
  online_status text,
  engine_status text,
  operational_status text,
  garage_vehicle_id uuid,
  vehicle_name text,
  db_number text,
  driver_name text,
  departure_id uuid,
  trip_stage text,
  assigned_zone_count bigint,
  inside_assigned_zone boolean,
  -- 00419 (جديد، في الذيل حصراً):
  stopped_since timestamptz,
  driver_linked boolean
)
language plpgsql
stable
security definer
set search_path to 'public', 'app'
as $function$
begin
  if auth.uid() is null or not app.has_role(array['ops_room','it_admin','super_admin']) then
    raise exception 'GPS_FORBIDDEN';
  end if;

  return query
  select
    d.id,
    d.name,
    d.external_id,
    p.latitude,
    p.longitude,
    p.speed,
    p.course,
    p.address,
    p.fix_time,
    d.online_status,
    d.engine_status,
    case
      when coalesce(p.speed, 0) > 0 then 'moving'
      when d.engine_status = 'on' then 'idle'
      when d.engine_status = 'off' then 'parked'
      else 'unknown'
    end,
    b.garage_vehicle_id,
    v.vehicle_name,
    v.db_number,
    -- 00419: السائق الحقيقي فقط — لا نصوص بديلة
    coalesce(
      case when dep.id is not null then nullif(btrim(dep.driver_name), '') end,
      case when v.driver_employee_id is not null then nullif(btrim(v.driver_name), '') end,
      case
        when nullif(btrim(d.driver_name), '') is not null
         and btrim(d.driver_name) not in ('-', '—', '--', 'غير مسنَد', 'غير مسند')
        then btrim(d.driver_name)
      end
    ),
    dep.id,
    case
      when dep.id is null then 'none'
      when dep.site_departed_at is not null then 'returning_to_garage'
      when dep.arrived_at is not null then 'at_work'
      else 'to_work'
    end,
    (select count(*) from public.gps_vehicle_geofences vg
      where vg.garage_vehicle_id = b.garage_vehicle_id),
    exists (
      select 1 from public.gps_vehicle_geofences vg
      join public.gps_geofences g on g.id = vg.geofence_id and g.is_active
      where vg.garage_vehicle_id = b.garage_vehicle_id
        and app.gps_point_in_polygon(p.latitude, p.longitude, g.polygon)
    ),
    -- 00419: آخر لحظة تحركت فيها الآلية (اختياري — الواجهة تحسب المدة وتعرضها)
    (
      select max(h.fix_time)
      from public.gps_device_position_history h
      where h.device_id = d.id
        and coalesce(h.speed, 0) > 0
    ),
    -- 00419: هل هناك ربط موظف حقيقي (لا نص بديل)؟
    (v.driver_employee_id is not null or dep.driver_employee_id is not null)
  from public.gps_devices d
  join public.gps_device_positions p on p.device_id = d.id
  left join public.gps_vehicle_bindings b on b.device_id = d.id
  left join public.garage_vehicles v on v.id = b.garage_vehicle_id
  left join lateral (
    select x.* from public.garage_departures x
    where x.vehicle_id = b.garage_vehicle_id and x.returned_at is null
    order by x.departed_at desc limit 1
  ) dep on true
  where d.is_active
    and p.latitude is not null
    and p.longitude is not null
  order by (dep.id is not null) desc, p.fix_time desc;
end $function$;

-- لا تُترك الدالة مفتوحة بعد الإسقاط/الإعادة
revoke all on function public.gps_lvn_live_map() from public;
grant execute on function public.gps_lvn_live_map() to authenticated, service_role;

comment on function public.gps_lvn_live_map() is
  '00419: الخريطة الحية — لقطة حالية + آخر لحظة حركة (stopped_since) + السائق الحقيقي فقط. لا تخزين إضافي.';
