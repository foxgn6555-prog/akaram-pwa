-- 20261203000820 — واجهات الكتابة: أسعار الشحنات · راتب بأربعة أوضاع · تعديل شحنات محميّ
--
-- كل رقم قابل للتعديل (مطلب المستخدم): السعر، المجاني، الإضافة، الأرضية، تجاوز الآلية،
-- وعدد الشحنات المحتسبة ليوم بعينه بسبب موثّق. والتعديل اليدوي لا يُطمس بالمزامنة.

begin;

-- ═══ ① حفظ السعر العام (بوابة المالية) ═══════════════════════════════════════════
create or replace function public.rented_rates_save(
  p_effective_from       date,
  p_shipment_price       numeric,
  p_extra_shipment_price numeric default null,
  p_free_shipments       int     default 0,
  p_shipment_minimum     numeric default 0,
  p_shift_price          numeric default 0,
  p_extra_shift_price    numeric default null,
  p_free_shifts          int     default 0,
  p_shift_minimum        numeric default 0,
  p_note                 text    default null
) returns void
language plpgsql volatile security definer set search_path = public, app as $$
declare v_before jsonb; v_from date := date_trunc('month', p_effective_from)::date;
begin
  if not app.has_role(array['finance_officer', 'super_admin']) then raise exception 'RENTED_RATES_FORBIDDEN'; end if;
  if p_effective_from is null then raise exception 'RENTED_RATES_DATE_REQUIRED'; end if;
  if coalesce(p_shipment_price, -1) < 0 or coalesce(p_shift_price, -1) < 0 then
    raise exception 'RENTED_RATES_AMOUNT_INVALID';
  end if;
  if p_extra_shipment_price is not null and p_extra_shipment_price < 0 then raise exception 'RENTED_RATES_AMOUNT_INVALID'; end if;
  if p_extra_shift_price is not null and p_extra_shift_price < 0 then raise exception 'RENTED_RATES_AMOUNT_INVALID'; end if;

  select to_jsonb(x) into v_before from public.rented_shipment_rates x where x.effective_from = v_from;

  insert into public.rented_shipment_rates
         (effective_from, shipment_price, extra_shipment_price, free_shipments, shipment_minimum,
          shift_price, extra_shift_price, free_shifts, shift_minimum, note, set_by)
  values (v_from, round(p_shipment_price, 2), p_extra_shipment_price, coalesce(p_free_shipments, 0),
          round(coalesce(p_shipment_minimum, 0), 2), round(coalesce(p_shift_price, 0), 2),
          p_extra_shift_price, coalesce(p_free_shifts, 0), round(coalesce(p_shift_minimum, 0), 2),
          nullif(trim(coalesce(p_note, '')), ''), auth.uid())
  on conflict (effective_from) do update
     set shipment_price       = excluded.shipment_price,
         extra_shipment_price = excluded.extra_shipment_price,
         free_shipments       = excluded.free_shipments,
         shipment_minimum     = excluded.shipment_minimum,
         shift_price          = excluded.shift_price,
         extra_shift_price    = excluded.extra_shift_price,
         free_shifts          = excluded.free_shifts,
         shift_minimum        = excluded.shift_minimum,
         note                 = excluded.note,
         set_by               = auth.uid(),
         updated_at           = now();

  insert into public.rented_attendance_audit (entity, entity_id, action, before, after, reason, actor)
  values ('rates', to_char(v_from, 'YYYY-MM'), 'save_rates', v_before,
          jsonb_build_object('shipment_price', p_shipment_price, 'shift_price', p_shift_price,
                             'free_shipments', p_free_shipments, 'shipment_minimum', p_shipment_minimum),
          nullif(trim(coalesce(p_note, '')), ''), auth.uid());
end$$;

-- ═══ ② تجاوز سعري لآلية واحدة ══════════════════════════════════════════════════
create or replace function public.rented_vehicle_rate_save(
  p_vehicle_id           uuid,
  p_shipment_price       numeric default null,
  p_extra_shipment_price numeric default null,
  p_free_shipments       int     default null,
  p_shipment_minimum     numeric default null,
  p_shift_price          numeric default null,
  p_extra_shift_price    numeric default null,
  p_free_shifts          int     default null,
  p_shift_minimum        numeric default null,
  p_note                 text    default null
) returns void
language plpgsql volatile security definer set search_path = public, app as $$
declare v_before jsonb;
begin
  if not app.has_role(array['finance_officer', 'super_admin']) then raise exception 'RENTED_RATES_FORBIDDEN'; end if;
  if not exists (select 1 from public.garage_vehicles
                  where id = p_vehicle_id and ownership_type = 'rented' and archived_at is null) then
    raise exception 'RENTED_VEHICLE_NOT_FOUND';
  end if;

  select to_jsonb(x) into v_before from public.rented_vehicle_rate_overrides x where x.vehicle_id = p_vehicle_id;

  insert into public.rented_vehicle_rate_overrides
         (vehicle_id, shipment_price, extra_shipment_price, free_shipments, shipment_minimum,
          shift_price, extra_shift_price, free_shifts, shift_minimum, note, set_by)
  values (p_vehicle_id, p_shipment_price, p_extra_shipment_price, p_free_shipments, p_shipment_minimum,
          p_shift_price, p_extra_shift_price, p_free_shifts, p_shift_minimum,
          nullif(trim(coalesce(p_note, '')), ''), auth.uid())
  on conflict (vehicle_id) do update
     set shipment_price       = excluded.shipment_price,
         extra_shipment_price = excluded.extra_shipment_price,
         free_shipments       = excluded.free_shipments,
         shipment_minimum     = excluded.shipment_minimum,
         shift_price          = excluded.shift_price,
         extra_shift_price    = excluded.extra_shift_price,
         free_shifts          = excluded.free_shifts,
         shift_minimum        = excluded.shift_minimum,
         note                 = excluded.note,
         set_by               = auth.uid(),
         updated_at           = now();

  insert into public.rented_attendance_audit (entity, entity_id, action, before, after, reason, actor)
  values ('vehicle_rate', p_vehicle_id::text, 'save_override', v_before,
          jsonb_build_object('shipment_price', p_shipment_price, 'shift_price', p_shift_price),
          nullif(trim(coalesce(p_note, '')), ''), auth.uid());
end$$;

create or replace function public.rented_vehicle_rate_clear(p_vehicle_id uuid, p_reason text)
returns void
language plpgsql volatile security definer set search_path = public, app as $$
declare v_before jsonb;
begin
  if not app.has_role(array['finance_officer', 'super_admin']) then raise exception 'RENTED_RATES_FORBIDDEN'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'RENTED_RATES_REASON_REQUIRED'; end if;
  select to_jsonb(x) into v_before from public.rented_vehicle_rate_overrides x where x.vehicle_id = p_vehicle_id;
  delete from public.rented_vehicle_rate_overrides where vehicle_id = p_vehicle_id;
  insert into public.rented_attendance_audit (entity, entity_id, action, before, after, reason, actor)
  values ('vehicle_rate', p_vehicle_id::text, 'clear_override', v_before, null, trim(p_reason), auth.uid());
end$$;

create or replace function public.rented_rates_list()
returns table (
  effective_from date, shipment_price numeric, extra_shipment_price numeric,
  free_shipments int, shipment_minimum numeric,
  shift_price numeric, extra_shift_price numeric, free_shifts int, shift_minimum numeric,
  note text, set_at timestamptz
)
language plpgsql stable security definer set search_path = public, app as $$
begin
  if not app.has_role(array['finance_officer','deputy_director','executive_director','super_admin']) then
    raise exception 'RENTED_RATES_FORBIDDEN';
  end if;
  return query
    select r.effective_from, r.shipment_price, r.extra_shipment_price, r.free_shipments, r.shipment_minimum,
           r.shift_price, r.extra_shift_price, r.free_shifts, r.shift_minimum, r.note, r.updated_at
      from public.rented_shipment_rates r
     order by r.effective_from desc;
end$$;

create or replace function public.rented_vehicle_rates_list()
returns table (
  vehicle_id uuid, db_number text, vehicle_name text, vehicle_category text,
  shipment_price numeric, extra_shipment_price numeric, free_shipments int, shipment_minimum numeric,
  shift_price numeric, extra_shift_price numeric, free_shifts int, shift_minimum numeric,
  note text, is_overridden boolean
)
language plpgsql stable security definer set search_path = public, app as $$
begin
  if not app.has_role(array['finance_officer','deputy_director','executive_director','super_admin']) then
    raise exception 'RENTED_RATES_FORBIDDEN';
  end if;
  return query
    select v.id, v.db_number, v.vehicle_name, v.vehicle_category,
           o.shipment_price, o.extra_shipment_price, o.free_shipments, o.shipment_minimum,
           o.shift_price, o.extra_shift_price, o.free_shifts, o.shift_minimum,
           o.note, (o.vehicle_id is not null)
      from public.garage_vehicles v
      left join public.rented_vehicle_rate_overrides o on o.vehicle_id = v.id
     where v.ownership_type = 'rented' and v.archived_at is null
     order by v.db_number;
end$$;

-- ═══ ③ راتب السائق بأربعة أوضاع ════════════════════════════════════════════════
create or replace function public.rented_salary_save(
  p_driver_external_id uuid, p_vehicle_id uuid, p_month date,
  p_salary_mode text, p_amount numeric, p_note text default null
) returns void
language plpgsql volatile security definer set search_path = public, app as $$
declare v_before jsonb; v_m date := date_trunc('month', p_month)::date; v_status text;
begin
  if not app.has_role(array['finance_officer', 'super_admin']) then raise exception 'RENTED_SALARY_FORBIDDEN'; end if;
  if p_salary_mode not in ('monthly', 'daily', 'per_shipment', 'per_shift') then
    raise exception 'RENTED_SALARY_MODE_INVALID';
  end if;
  -- الشهري/اليومي يحتاجان رقماً موجباً؛ أما بالوحدة فالصفر يعني «سعر المالية العام»
  if p_amount is null or p_amount < 0 then raise exception 'RENTED_SALARY_AMOUNT_INVALID'; end if;
  if p_salary_mode in ('monthly', 'daily') and p_amount <= 0 then raise exception 'RENTED_SALARY_AMOUNT_INVALID'; end if;
  if not exists (select 1 from public.garage_vehicles
                  where id = p_vehicle_id and ownership_type = 'rented' and archived_at is null) then
    raise exception 'RENTED_VEHICLE_NOT_FOUND';
  end if;
  if not exists (select 1 from public.station_external_drivers where id = p_driver_external_id) then
    raise exception 'RENTED_DRIVER_NOT_FOUND';
  end if;

  select status into v_status from public.rented_attendance_months where month = v_m;
  if v_status = 'finance_paid' then raise exception 'RENTED_MONTH_LOCKED'; end if;

  select to_jsonb(x) into v_before from public.rented_driver_salaries x
   where x.driver_external_id = p_driver_external_id and x.vehicle_id = p_vehicle_id and x.month = v_m;

  insert into public.rented_driver_salaries
         (driver_external_id, vehicle_id, month, salary_mode,
          monthly_amount, daily_amount, shipment_amount, shift_amount, note, set_by)
  values (p_driver_external_id, p_vehicle_id, v_m, p_salary_mode,
          case when p_salary_mode = 'monthly'      then p_amount else 0 end,
          case when p_salary_mode = 'daily'        then p_amount else 0 end,
          case when p_salary_mode = 'per_shipment' then p_amount else 0 end,
          case when p_salary_mode = 'per_shift'    then p_amount else 0 end,
          p_note, auth.uid())
  on conflict (driver_external_id, vehicle_id, month) do update
     set salary_mode    = excluded.salary_mode,
         monthly_amount = excluded.monthly_amount,
         daily_amount   = excluded.daily_amount,
         shipment_amount = excluded.shipment_amount,
         shift_amount   = excluded.shift_amount,
         note           = excluded.note,
         set_by         = auth.uid(),
         updated_at     = now();

  insert into public.rented_attendance_audit (entity, entity_id, action, before, after, reason, actor)
  values ('salary', p_driver_external_id || ':' || p_vehicle_id || ':' || to_char(v_m, 'YYYY-MM'), 'save', v_before,
          jsonb_build_object('salary_mode', p_salary_mode, 'amount', p_amount), p_note, auth.uid());
end$$;

-- ═══ ④ تعديل عدد الشحنات/الورديات ليوم بعينه (محميّ من الطمس) ══════════════════
create or replace function public.rented_day_units_set(
  p_driver_external_id uuid, p_vehicle_id uuid, p_day date,
  p_shipments numeric, p_shifts numeric, p_reason text
) returns void
language plpgsql volatile security definer set search_path = public, app as $$
declare v_before jsonb;
begin
  if not app.has_role(array['finance_officer', 'ops_room', 'super_admin']) then
    raise exception 'RENTED_ATT_FORBIDDEN';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'RENTED_ATT_REASON_REQUIRED'; end if;
  if coalesce(p_shipments, 0) < 0 or coalesce(p_shifts, 0) < 0 then
    raise exception 'RENTED_UNITS_INVALID';
  end if;

  select to_jsonb(x) into v_before from public.rented_attendance_days x
   where x.driver_external_id = p_driver_external_id and x.vehicle_id = p_vehicle_id and x.day = p_day;

  insert into public.rented_attendance_days
         (driver_external_id, vehicle_id, day, shipments_counted, shifts_counted,
          shipment_manual_override, shipment_manual_reason, shipment_manual_by, shipment_manual_at,
          source, manual_reason, manual_by, manual_at)
  values (p_driver_external_id, p_vehicle_id, p_day, coalesce(p_shipments, 0), coalesce(p_shifts, 0),
          true, trim(p_reason), auth.uid(), now(),
          'manual', trim(p_reason), auth.uid(), now())
  on conflict (driver_external_id, vehicle_id, day) do update
     set shipments_counted        = excluded.shipments_counted,
         shifts_counted           = excluded.shifts_counted,
         shipment_manual_override = true,
         shipment_manual_reason   = excluded.shipment_manual_reason,
         shipment_manual_by       = auth.uid(),
         shipment_manual_at       = now(),
         updated_at               = now();

  insert into public.rented_attendance_audit (entity, entity_id, action, before, after, reason, actor)
  values ('day_units', p_driver_external_id || ':' || p_vehicle_id || ':' || p_day, 'set_units', v_before,
          jsonb_build_object('shipments', p_shipments, 'shifts', p_shifts), trim(p_reason), auth.uid());
end$$;

-- رفع الحماية اليدوية (يعود الحساب آلياً من المحطة)
create or replace function public.rented_day_units_release(
  p_driver_external_id uuid, p_vehicle_id uuid, p_day date, p_reason text
) returns void
language plpgsql volatile security definer set search_path = public, app as $$
begin
  if not app.has_role(array['finance_officer', 'ops_room', 'super_admin']) then
    raise exception 'RENTED_ATT_FORBIDDEN';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'RENTED_ATT_REASON_REQUIRED'; end if;
  update public.rented_attendance_days
     set shipment_manual_override = false,
         shipment_manual_reason   = trim(p_reason),
         shipment_manual_by       = auth.uid(),
         shipment_manual_at       = now(),
         updated_at               = now()
   where driver_external_id = p_driver_external_id and vehicle_id = p_vehicle_id and day = p_day;
  perform app.rented_attendance_sync_station(p_day);
  insert into public.rented_attendance_audit (entity, entity_id, action, before, after, reason, actor)
  values ('day_units', p_driver_external_id || ':' || p_vehicle_id || ':' || p_day, 'release', null, null, trim(p_reason), auth.uid());
end$$;

-- مزامنة نطاق: تعيد بناء أرقام الشحنات من المحطة (لليوم الحالي وما قبله)
create or replace function public.rented_sync_station_range(p_from date, p_to date)
returns int
language plpgsql volatile security definer set search_path = public, app as $$
declare v_n int := 0; d date; v_cap date := least(coalesce(p_to, current_date), (now() at time zone 'Asia/Baghdad')::date);
begin
  if not app.has_role(array['ops_room','finance_officer','super_admin']) then raise exception 'RENTED_ATT_FORBIDDEN'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'RENTED_ATT_RANGE_INVALID'; end if;
  if p_to - p_from > 92 then raise exception 'RENTED_ATT_RANGE_TOO_LONG'; end if;
  for d in select generate_series(p_from, v_cap, interval '1 day')::date loop
    v_n := v_n + app.rented_attendance_sync_station(d);
  end loop;
  return v_n;
end$$;

-- ═══ ⑤ الصلاحيات ══════════════════════════════════════════════════════════════
revoke all on function public.rented_rates_save(date, numeric, numeric, int, numeric, numeric, numeric, int, numeric, text) from public, anon;
revoke all on function public.rented_vehicle_rate_save(uuid, numeric, numeric, int, numeric, numeric, numeric, int, numeric, text) from public, anon;
revoke all on function public.rented_vehicle_rate_clear(uuid, text) from public, anon;
revoke all on function public.rented_rates_list() from public, anon;
revoke all on function public.rented_vehicle_rates_list() from public, anon;
revoke all on function public.rented_day_units_set(uuid, uuid, date, numeric, numeric, text) from public, anon;
revoke all on function public.rented_day_units_release(uuid, uuid, date, text) from public, anon;
revoke all on function public.rented_sync_station_range(date, date) from public, anon;

grant execute on function public.rented_rates_save(date, numeric, numeric, int, numeric, numeric, numeric, int, numeric, text) to authenticated, service_role;
grant execute on function public.rented_vehicle_rate_save(uuid, numeric, numeric, int, numeric, numeric, numeric, int, numeric, text) to authenticated, service_role;
grant execute on function public.rented_vehicle_rate_clear(uuid, text) to authenticated, service_role;
grant execute on function public.rented_rates_list() to authenticated, service_role;
grant execute on function public.rented_vehicle_rates_list() to authenticated, service_role;
grant execute on function public.rented_day_units_set(uuid, uuid, date, numeric, numeric, text) to authenticated, service_role;
grant execute on function public.rented_day_units_release(uuid, uuid, date, text) to authenticated, service_role;
grant execute on function public.rented_sync_station_range(date, date) to authenticated, service_role;

commit;
