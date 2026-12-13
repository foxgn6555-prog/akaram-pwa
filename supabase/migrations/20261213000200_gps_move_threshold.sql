-- 00420: عتبة الحركة الحقيقية — إصلاح «متوقفة منذ 37» مقابل 01:01:08 عند LVN
--
-- البلاغ: الآلية DB-110 متوقفة منذ أكثر من ساعة. مزوّد LVN يعرض مدة التوقف
-- 01:01:08، ونحن نعرض «37 دقيقة». الفرق 24 دقيقة بالضبط.
--
-- القياس على الإنتاج (لا تخمين):
--   • آخر صف بسرعة > 0:        17:13:37
--   • آخر صف بسرعة >= 3:       16:49:04   ← الفرق 24.5 دقيقة
--   • النبضة المسبِّبة: عيّنتان فقط (17:12:37 و 17:13:37) مدة 60 ثانية
--     بأقصى سرعة **1.0 كم/س**. هذه ليست حركة مركبة — هذا اهتزاز GPS لآلية واقفة.
--   • 7.1% من صفوف السرعة الموجبة (3746 من 52639) هي <= 2 كم/س، أي ضجيج
--     في نطاق الوقوف لا سير.
--
-- الجذر: كنا نعتبر أي `speed > 0` حركة. فيرمي اهتزاز GPS واحد «مدة التوقف»
-- إلى الصفر ويعيد عدّها من جديد — فيظهر التوقف أقصر مما هو دائماً.
--
-- الإصلاح: عتبة واحدة (3 كم/س) تُطبَّق في مكانين متسقين:
--   (١) حساب `stopped_since`  — «آخر لحظة تحركت فعلاً»
--   (٢) `operational_status`  — «متحركة» تعني حركة لا اهتزاز
-- بدون هذا التوافق تظهر آلية «متحركة 1 كم/س» وهي متوقفة منذ ساعة في نفس النافذة.
--
-- الأثر المقيس: 9 أجهزة فقط من 237 يتغير حسابها (6 منها >= 30 دقيقة فرقاً).
-- العتبة 3 و5 أعطت نفس النتيجة لهذه الآلية؛ اخترنا 3 لأنها فقط تُسقط الضجيج
-- الواضح ولا تُخفي سيراً بطيئاً حقيقياً (زحام/مناورة).
--
-- لا تخزين: الحساب لحظة القراءة كما كان. لا جدول ولا عمود جديد.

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
  -- 00419: عمودان في الذيل حصراً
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
    -- 00420: «متحركة» = حركة حقيقية (>= 3 كم/س) لا نبضة اهتزاز
    case
      when coalesce(p.speed, 0) >= 3 then 'moving'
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
    -- 00420: آخر لحظة حركة **حقيقية** (>= 3 كم/س) — يتجاهل اهتزاز الوقوف
    (
      select max(h.fix_time)
      from public.gps_device_position_history h
      where h.device_id = d.id
        and coalesce(h.speed, 0) >= 3
    ),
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

revoke all on function public.gps_lvn_live_map() from public;
grant execute on function public.gps_lvn_live_map() to authenticated, service_role;

comment on function public.gps_lvn_live_map() is
  '00420: عتبة حركة 3 كم/س (تجاهل اهتزاز GPS) في stopped_since والحالة التشغيلية. لحظي بلا تخزين.';
