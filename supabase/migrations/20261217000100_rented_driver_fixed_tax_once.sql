-- 20261217000100 — ضريبة السائق الخارجي: الثابت مرة واحدة على مجموع آلياته
--
-- النطاق:
--   • السائق الخارجي (station_external_drivers) فقط؛ لا ربط بـ HR ولا كشف الموظفين.
--   • النسبة المئوية تبقى لكل آلية وبنفس وعائها/تقريبها الحالي.
--   • الثابت: تُوحَّد القيم المتطابقة الظاهرة في أسطر تسوية السائق وتُخصم مرة واحدة شهرياً،
--     حتى في شهر بلا حضور إذا كان له راتب مضبوط؛ كما كان الثابت القديم يُحسب على سطر الراتب.
--     تُوزّع محاسبياً على الأسطر، ويُحفظ كامل مبلغ الضريبة حتى إن تجاوز مجموع الأساسي (والصافي صفر).
--   • إذا اختلفت قيم ثابتة موجبة في أسطر السائق، لا يُطبّق ثابت صامتاً، ويُمنع اعتماد/صرف الشهر
--     إلى أن يوحّد المعاون الإعدادات أو يلغي الزائد.
--   • تُجمَّد نتيجة الشهر عند الصرف؛ وتُحفظ قراءة ما قبل هذا الترحيل للأشهر المدفوعة سابقاً.

begin;

-- لقطة كشف الرواتب بيانات مالية حساسة؛ تحفظ في مخطط private غير المكشوف للـ API،
-- لا في rented_attendance_months التي تقرؤها غرفة العمليات عبر RLS، ولا في app المخصص للدوال.
create schema if not exists private;
comment on schema private is 'جداول داخلية حساسة غير مكشوفة عبر PostgREST؛ الوصول إليها من دوال SECURITY DEFINER فقط.';
revoke all on schema private from public, anon, authenticated, service_role;

create table if not exists private.rented_attendance_settlement_snapshots (
  month date primary key
    references public.rented_attendance_months(month) on delete cascade deferrable initially deferred,
  snapshot jsonb not null,
  created_at timestamptz not null default clock_timestamp()
);
comment on table private.rented_attendance_settlement_snapshots is
  '20261217000100: لقطة خاصة لصفوف ومجاميع تسوية السائقين الخارجيين عند الدفع؛ لا تُكشف عبر API، وتُقرأ من rented_payroll_sheet المقيّد بالدور.';
alter table private.rented_attendance_settlement_snapshots enable row level security;
revoke all on table private.rented_attendance_settlement_snapshots from public, anon, authenticated, service_role;

-- تُنشأ قبل تغيير دالة التسوية حتى تُلتقط الأشهر المدفوعة القديمة وفق الحساب القديم.
create or replace function app.rented_build_settlement_snapshot(p_month date, p_source text)
returns jsonb
language sql volatile security definer set search_path = public, app as $$
  with rows_for_month as materialized (
    select * from app.rented_settlement_rows(date_trunc('month', p_month)::date)
  ),
  summary as (
    select coalesce(jsonb_agg(to_jsonb(r) order by r.db_number nulls last, r.vehicle_id), '[]'::jsonb) as rows,
           coalesce(sum(r.base_amount), 0) as base,
           coalesce(sum(r.absence_deduction), 0) as absence,
           coalesce(sum(r.tax_amount), 0) as tax,
           coalesce(sum(r.net_amount), 0) as net,
           count(distinct r.driver_external_id) as drivers,
           count(*) filter (where r.has_salary) as rows_with_salary
      from rows_for_month r
  )
  select jsonb_build_object(
    'version', 1,
    'source', p_source,
    'captured_at', clock_timestamp(),
    'captured_by', auth.uid(),
    'rows', s.rows,
    'totals', jsonb_build_object(
      'base', s.base,
      'absence', s.absence,
      'tax', s.tax,
      'net', s.net,
      'drivers', s.drivers,
      'rows_with_salary', s.rows_with_salary
    )
  )
    from summary s
$$;
revoke all on function app.rented_build_settlement_snapshot(date, text) from public, anon, authenticated, service_role;

-- Backfill before replacing app.rented_settlement_rows: preserve the last available legacy
-- calculation for already-paid months instead of silently re-pricing them under the new rule.
insert into private.rented_attendance_settlement_snapshots (month, snapshot)
select m.month, app.rented_build_settlement_snapshot(m.month, 'legacy_pre_feature')
  from public.rented_attendance_months m
 where m.status = 'finance_paid'
on conflict (month) do nothing;

-- كشف سطر لكل (سائق خارجي، آلية). النسبة لا تتغير؛ الثابت يُوحَّد على مستوى السائق/الشهر.
drop function if exists app.rented_settlement_rows(date);

create function app.rented_settlement_rows(p_month date)
returns table (
  driver_external_id uuid, driver_name text, contractor_name text,
  vehicle_id uuid, db_number text, vehicle_name text, garage_parent_sector text,
  present_days int, absent_days int, days_in_month int,
  salary_mode text, monthly_amount numeric, daily_amount numeric, daily_value numeric,
  base_amount numeric, absence_deduction numeric, tax_mode text, tax_value numeric, tax_amount numeric,
  net_amount numeric, tons_discharged numeric, monthly_target_tons numeric, tons_per_trip numeric,
  trips_required int, has_salary boolean, tax_set boolean,
  shipments_counted numeric, shifts_counted numeric,
  shipment_price numeric, shift_price numeric,
  shipment_amount numeric, shift_amount numeric, piece_amount numeric,
  daily_rate numeric, day_rate_from date, present_days_for_day_rate int,
  fixed_tax_conflict boolean, fixed_tax_values numeric[]
)
language sql stable security definer set search_path = public, app as $$
  with m as (
    select date_trunc('month', p_month)::date as first_day,
           (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date as last_day,
           extract(day from (date_trunc('month', p_month) + interval '1 month' - interval '1 day'))::int as dim
  ),
  att as (
    select a.driver_external_id, a.vehicle_id,
           count(*) filter (where a.status = 'present')::int as present_days,
           count(*) filter (where a.status = 'absent')::int  as absent_days,
           coalesce(sum(a.tons_discharged), 0) as tons,
           coalesce(sum(coalesce(a.shipments_counted, a.trips_count)), 0) as shipments,
           coalesce(sum(coalesce(a.shifts_counted,
                                 case when a.departures_count > 0 then 1 else 0 end)), 0) as shifts
      from public.rented_attendance_days a, m
     where a.day between m.first_day and m.last_day
     group by a.driver_external_id, a.vehicle_id
  ),
  rate as (
    select r.* from public.rented_shipment_rates r, m
     where r.effective_from <= m.first_day
     order by r.effective_from desc
     limit 1
  ),
  keys as (
    select a.driver_external_id, a.vehicle_id from att a
    union
    select s.driver_external_id, s.vehicle_id from public.rented_driver_salaries s, m where s.month = m.first_day
  ),
  pr as (
    select k.driver_external_id, k.vehicle_id,
           coalesce(o.shipment_price,       r.shipment_price)       as shipment_price,
           coalesce(o.extra_shipment_price, r.extra_shipment_price) as extra_shipment_price,
           coalesce(o.free_shipments,       r.free_shipments)       as free_shipments,
           coalesce(o.shipment_minimum,     r.shipment_minimum)     as shipment_minimum,
           coalesce(o.shift_price,          r.shift_price)          as shift_price,
           coalesce(o.extra_shift_price,    r.extra_shift_price)    as extra_shift_price,
           coalesce(o.free_shifts,          r.free_shifts)          as free_shifts,
           coalesce(o.shift_minimum,        r.shift_minimum)        as shift_minimum
      from keys k
      cross join rate r
      left join public.rented_vehicle_rate_overrides o on o.vehicle_id = k.vehicle_id
  ),
  calc as (
    select k.driver_external_id, k.vehicle_id, m.dim,
           pr.shipment_price, pr.extra_shipment_price, pr.free_shipments, pr.shipment_minimum,
           pr.shift_price, pr.extra_shift_price, pr.free_shifts, pr.shift_minimum,
           coalesce(att.present_days, 0) as p_days,
           coalesce(att.absent_days, 0)  as a_days,
           coalesce(att.tons, 0)         as tons,
           coalesce(att.shipments, 0)    as shipments,
           coalesce(att.shifts, 0)       as shifts,
           s.salary_mode, s.monthly_amount, s.daily_amount,
           case when coalesce(s.shipment_amount, 0) > 0 then s.shipment_amount else pr.shipment_price end as eff_shipment_price,
           case when coalesce(s.shift_amount, 0)    > 0 then s.shift_amount    else pr.shift_price    end as eff_shift_price,
           app.rented_daily_rate(k.vehicle_id, m.first_day) as dr_daily,
           case
             when app.rented_daily_rate(k.vehicle_id, m.first_day) is not null
               then app.rented_calc_day_rate(coalesce(att.present_days, 0),
                     app.rented_daily_rate(k.vehicle_id, m.first_day), pr.shift_minimum)
             else case s.salary_mode
               when 'monthly'      then round(coalesce(s.monthly_amount, 0) * coalesce(att.present_days, 0) / m.dim, 2)
               when 'daily'        then round(coalesce(s.daily_amount, 0) * coalesce(att.present_days, 0), 2)
               when 'per_shipment' then app.rented_calc_piece_pay(
                     coalesce(att.shipments, 0),
                     case when coalesce(s.shipment_amount, 0) > 0 then s.shipment_amount else pr.shipment_price end,
                     pr.extra_shipment_price, pr.free_shipments, pr.shipment_minimum)
               when 'per_shift'    then app.rented_calc_piece_pay(
                     coalesce(att.shifts, 0),
                     case when coalesce(s.shift_amount, 0) > 0 then s.shift_amount else pr.shift_price end,
                     pr.extra_shift_price, pr.free_shifts, pr.shift_minimum)
               else 0 end
           end as base_amt
      from keys k
      cross join m
      join pr on pr.driver_external_id = k.driver_external_id and pr.vehicle_id = k.vehicle_id
      left join att on att.driver_external_id = k.driver_external_id and att.vehicle_id = k.vehicle_id
      left join public.rented_driver_salaries s
             on s.driver_external_id = k.driver_external_id and s.vehicle_id = k.vehicle_id and s.month = m.first_day
  ),
  tax_inputs as (
    select c.*,
           t.mode as configured_tax_mode,
           t.fixed_amount as configured_fixed_amount,
           t.pct as configured_pct,
           case when t.mode = 'percent'
                then round(coalesce(c.base_amt, 0) * t.pct / 100, 2)
                else 0 end as percent_tax_amount
      from calc c
      left join public.rented_vehicle_taxes t on t.vehicle_id = c.vehicle_id
  ),
  driver_tax as (
    select t.driver_external_id,
           coalesce(
             array_agg(distinct t.configured_fixed_amount order by t.configured_fixed_amount)
               filter (where t.configured_tax_mode = 'fixed'
                         and t.configured_fixed_amount > 0),
             '{}'::numeric[]
           ) as fixed_tax_values
      from tax_inputs t
     group by t.driver_external_id
  ),
  driver_tax_calc as (
    select d.driver_external_id,
           d.fixed_tax_values,
           cardinality(d.fixed_tax_values) > 1 as fixed_tax_conflict,
           case when cardinality(d.fixed_tax_values) = 1 then d.fixed_tax_values[1]
                else 0 end as effective_fixed_tax
      from driver_tax d
  ),
  ranked_tax as (
    select t.*,
           d.fixed_tax_values,
           d.fixed_tax_conflict,
           d.effective_fixed_tax,
           greatest(coalesce(t.base_amt, 0) - t.percent_tax_amount, 0) as after_percent_amount,
           row_number() over (partition by t.driver_external_id order by t.vehicle_id) as tax_row_number,
           count(*) over (partition by t.driver_external_id) as tax_row_count,
           coalesce(
             sum(greatest(coalesce(t.base_amt, 0) - t.percent_tax_amount, 0))
               over (partition by t.driver_external_id order by t.vehicle_id
                     rows between unbounded preceding and 1 preceding),
             0
           ) as prior_after_percent_amount
      from tax_inputs t
      join driver_tax_calc d using (driver_external_id)
  ),
  settled as (
    select r.*,
           case when r.fixed_tax_conflict then 0
                -- Use remaining earnings first, then retain any excess on the final row. This
                -- preserves the full monthly fixed tax amount even when it exceeds the total base.
                when r.tax_row_number = r.tax_row_count
                  then greatest(r.effective_fixed_tax - r.prior_after_percent_amount, 0)
                else greatest(least(r.effective_fixed_tax - r.prior_after_percent_amount,
                                    r.after_percent_amount), 0)
            end as allocated_fixed_tax
      from ranked_tax r
  )
  select c.driver_external_id,
         ed.full_name,
         ed.contractor_name,
         c.vehicle_id,
         v.db_number,
         v.vehicle_name,
         v.garage_parent_sector,
         c.p_days,
         c.a_days,
         c.dim,
         c.salary_mode,
         c.monthly_amount,
         c.daily_amount,
         case when c.dr_daily is not null then c.dr_daily
              when c.salary_mode = 'monthly' then round(c.monthly_amount / c.dim, 2)
              when c.salary_mode = 'daily'   then c.daily_amount
              else 0 end as daily_value,
         coalesce(c.base_amt, 0) as base_amount,
         case when c.salary_mode = 'monthly' and c.dr_daily is null
              then greatest(round(c.monthly_amount - (c.monthly_amount * c.p_days / c.dim), 2), 0)
              else 0 end as absence_deduction,
         c.configured_tax_mode,
         coalesce(c.configured_fixed_amount, c.configured_pct),
         coalesce(c.percent_tax_amount, 0) + coalesce(c.allocated_fixed_tax, 0) as tax_amount,
         case when c.salary_mode is null and c.dr_daily is null then 0
              else greatest(coalesce(c.base_amt, 0)
                            - coalesce(c.percent_tax_amount, 0)
                            - coalesce(c.allocated_fixed_tax, 0), 0) end as net_amount,
         c.tons,
         coalesce(ds.monthly_target_tons, 0),
         ds.tons_per_trip,
         case when ds.tons_per_trip is null or ds.tons_per_trip = 0 then null
              else ceil(coalesce(ds.monthly_target_tons, 0) / ds.tons_per_trip)::int end as trips_required,
         (c.salary_mode is not null or c.dr_daily is not null) as has_salary,
         c.configured_tax_mode is not null as tax_set,
         c.shipments,
         c.shifts,
         c.eff_shipment_price,
         c.eff_shift_price,
         case when c.salary_mode = 'per_shipment' then c.eff_shipment_price else 0 end as shipment_amount,
         case when c.salary_mode = 'per_shift'    then c.eff_shift_price    else 0 end as shift_amount,
         case when c.dr_daily is not null then 0
              when c.salary_mode = 'per_shipment' then app.rented_calc_piece_pay(c.shipments, c.eff_shipment_price, c.extra_shipment_price, c.free_shipments, c.shipment_minimum)
              when c.salary_mode = 'per_shift'    then app.rented_calc_piece_pay(c.shifts,    c.eff_shift_price,    c.extra_shift_price,    c.free_shifts,    c.shift_minimum)
              else 0 end as piece_amount,
         c.dr_daily,
         (select max(d.effective_from) from public.rented_vehicle_daily_rates d
           where d.vehicle_id = c.vehicle_id
             and d.effective_from <= (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date),
         case when c.dr_daily is not null then c.p_days else 0 end,
         c.fixed_tax_conflict,
         c.fixed_tax_values
    from settled c
    join public.station_external_drivers ed on ed.id = c.driver_external_id
    join public.garage_vehicles v           on v.id  = c.vehicle_id
    left join public.rented_vehicle_discharge_settings ds on ds.vehicle_id = c.vehicle_id
$$;
revoke all on function app.rented_settlement_rows(date) from public, anon;
grant execute on function app.rented_settlement_rows(date) to authenticated, service_role;

comment on function app.rented_settlement_rows(date) is
  '20261217000100: كشف المستحقات لكل سائق خارجي × آلية. النسبة تبقى لكل آلية؛ المبلغ الثابت يُخصم مرة واحدة من مجموع سطور السائق للشهر، وتظهر تعارضاته صراحةً.';

-- منع اعتماد/صرف آمن عند وجود أكثر من قيمة ثابتة موجبة للسائق في آلياته العاملة.
-- كما تُحفظ لقطة الصرف في الجدول الخاص داخل معاملة الدفع (تُلغى اللقطة إذا فشل التدقيق/العملية).
create or replace function app.rented_month_status_guard()
returns trigger
language plpgsql security definer set search_path = public, app as $$
declare
  v_status_changed boolean;
  v_conflicts jsonb;
begin
  if tg_op = 'INSERT' then
    v_status_changed := true;
  else
    v_status_changed := old.status is distinct from new.status;
  end if;

  if v_status_changed and new.status in ('deputy_approved', 'finance_paid') then
    select coalesce(
             jsonb_agg(jsonb_build_object(
               'driver_external_id', c.driver_external_id,
               'driver_name', c.driver_name,
               'fixed_tax_values', c.fixed_tax_values
             ) order by c.driver_name, c.driver_external_id),
             '[]'::jsonb
           )
      into v_conflicts
      from (
        select distinct r.driver_external_id, r.driver_name, r.fixed_tax_values
          from app.rented_settlement_rows(new.month) r
         where r.fixed_tax_conflict
      ) c;
    if jsonb_array_length(v_conflicts) > 0 then
      raise exception 'RENTED_TAX_FIXED_CONFLICT' using detail = v_conflicts::text;
    end if;
  end if;

  if v_status_changed and new.status = 'finance_paid' then
    insert into private.rented_attendance_settlement_snapshots (month, snapshot)
    values (new.month, app.rented_build_settlement_snapshot(new.month, 'finance_paid'))
    on conflict (month) do nothing;
  end if;

  return new;
end
$$;
revoke all on function app.rented_month_status_guard() from public, anon, authenticated, service_role;

drop trigger if exists rented_month_status_guard on public.rented_attendance_months;
create trigger rented_month_status_guard
  before insert or update on public.rented_attendance_months
  for each row execute function app.rented_month_status_guard();

-- كشف المالية: للشهر المدفوع تُعرض اللقطة، لا إعادة احتساب حيّة من إعدادات قابلة للتغيير.
create or replace function public.rented_payroll_sheet(p_month date default null)
returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare
  v_m date := date_trunc('month', coalesce(p_month, (now() at time zone 'Asia/Baghdad')::date))::date;
  v_rows jsonb;
  v_tot jsonb;
  v_month jsonb;
  v_snapshot jsonb;
begin
  if not app.has_role(array['finance_officer', 'deputy_director', 'executive_director', 'super_admin']) then
    raise exception 'RENTED_SALARY_FORBIDDEN';
  end if;

  select to_jsonb(x) into v_month
    from public.rented_attendance_months x
   where x.month = v_m;

  if v_month->>'status' = 'finance_paid' then
    select s.snapshot into v_snapshot
      from private.rented_attendance_settlement_snapshots s
     where s.month = v_m;
    if jsonb_typeof(v_snapshot) is distinct from 'object'
       or jsonb_typeof(v_snapshot->'rows') is distinct from 'array'
       or jsonb_typeof(v_snapshot->'totals') is distinct from 'object' then
      raise exception 'RENTED_SETTLEMENT_SNAPSHOT_MISSING';
    end if;
    v_rows := v_snapshot->'rows';
    v_tot := v_snapshot->'totals';
  end if;

  if v_rows is null or v_tot is null then
    select coalesce(jsonb_agg(to_jsonb(r) order by r.db_number nulls last, r.vehicle_id), '[]'::jsonb)
      into v_rows
      from app.rented_settlement_rows(v_m) r;

    select jsonb_build_object(
             'base',     coalesce(sum(base_amount), 0),
             'absence',  coalesce(sum(absence_deduction), 0),
             'tax',      coalesce(sum(tax_amount), 0),
             'net',      coalesce(sum(net_amount), 0),
             'drivers',  count(distinct driver_external_id),
             'rows_with_salary', count(*) filter (where has_salary)
           )
      into v_tot
      from app.rented_settlement_rows(v_m);
  end if;

  return jsonb_build_object(
    'month', to_char(v_m, 'YYYY-MM'),
    'status', coalesce(v_month->>'status', 'draft'),
    'month_row', v_month,
    'totals', v_tot,
    'rows', v_rows,
    'fixed_tax_policy', 'driver_monthly_once'
  );
end
$$;
revoke all on function public.rented_payroll_sheet(date) from public, anon;
grant execute on function public.rented_payroll_sheet(date) to authenticated, service_role;

-- 20261203000841 listed these 16 functions and bindings, but the earlier wrapper migration ran
-- before they were created. Install the standard guard for any missing wrapper and reassert the
-- service_role grants that were present on the RPCs. Existing wrappers are left untouched.
do $install_rented_guards$
declare
  v_fn text;
  r record;
  v_bad text;
begin
  foreach v_fn in array app.guarded_write_functions() loop
    if left(v_fn, 7) = 'rented_' then
      perform app.wrap_write_guard(v_fn);
      for r in
        select p.proname, pg_get_function_identity_arguments(p.oid) as args
          from pg_proc p
          join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public'
           and p.proname = v_fn
           and p.prokind = 'f'
      loop
        execute format('grant execute on function public.%I(%s) to service_role', r.proname, r.args);
      end loop;
    end if;
  end loop;

  select string_agg(a.fn, ', ' order by a.fn)
    into v_bad
    from app.write_guard_audit() a
   where left(a.fn, 7) = 'rented_'
     and not a.guarded;
  if v_bad is not null then
    raise exception 'RENTED_WRITE_GUARD_FAILED: %', v_bad;
  end if;
end
$install_rented_guards$;

commit;
