-- 20261227000100 · إظهار تصنيف الآلية في تقرير الأزقة المعتمدة
-- نعيد إنشاء RPC لأن PostgreSQL لا يسمح بتغيير أعمدة RETURNS TABLE عبر CREATE OR REPLACE.
-- تبقى صلاحية القراءة المستقلة كما هي، ويُقرأ الاسم الحالي من جدول فئات الآليات الحيّ.
drop function if exists public.baghdad_amanah_approved_alley_report(uuid, date, date, text);

create function public.baghdad_amanah_approved_alley_report(
  p_zone uuid, p_from date, p_to date, p_mahalla text default null
)
returns table (
  placeday date, zone_code text, zone_name text,
  db_number text, vehicle_name text, driver_name text,
  vehicle_category text, vehicle_category_label text,
  mahalla_code text, mahalla_number text, mahalla_name text,
  alley_names text, alley_numbers text,
  alleys_count integer, visits_count integer, total_dwell_seconds integer,
  first_entered_at timestamptz, last_exited_at timestamptz
)
language plpgsql stable security definer set search_path = public, app as $$
begin
  perform app.baghdad_amanah_require_reader();
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 31 then
    raise exception 'BAGHDAD_AMANAH_RANGE_INVALID';
  end if;
  return query
    select v.placeday, z.code, z.name,
           g.db_number, g.vehicle_name,
           coalesce(nullif(btrim(e.full_name), ''), nullif(btrim(g.driver_name), '')),
           g.vehicle_category, vc.label,
           m.code, m.osm_number, m.name,
           string_agg(distinct a.name, ' · ' order by a.name),
           string_agg(distinct app.map_alley_short(a.name), ','
                      order by app.map_alley_short(a.name)),
           count(distinct a.id)::int, count(*)::int,
           coalesce(sum(v.dwell_seconds), 0)::int,
           min(v.entered_at), max(v.exited_at)
      from public.map_visits v
      join public.map_alleys a
        on v.place_kind = 'alley' and a.id = v.place_id and a.zone_id = v.zone_id
       and a.status <> 'archived' and not a.out_of_scope
      join public.map_zones z on z.id = v.zone_id
      left join public.map_mahallas m on m.id = a.mahalla_id
      left join public.garage_vehicles g on g.id = v.vehicle_id
      left join public.vehicle_categories vc on vc.code = g.vehicle_category
      left join public.employees e on e.id = g.driver_employee_id
     where v.zone_id = p_zone and v.placeday between p_from and p_to
       and v.status = 'confirmed'
       and (p_mahalla is null or m.code = p_mahalla or m.osm_number = p_mahalla)
     group by v.placeday, z.code, z.name,
              g.id, g.db_number, g.vehicle_name, g.vehicle_category, vc.label,
              coalesce(nullif(btrim(e.full_name), ''), nullif(btrim(g.driver_name), '')),
              m.id, m.code, m.osm_number, m.name
     order by v.placeday, g.db_number nulls last, m.osm_number nulls last, m.code nulls last;
end;
$$;

revoke all on function public.baghdad_amanah_approved_alley_report(uuid, date, date, text) from public, anon;
grant execute on function public.baghdad_amanah_approved_alley_report(uuid, date, date, text) to authenticated;
notify pgrst, 'reload schema';
